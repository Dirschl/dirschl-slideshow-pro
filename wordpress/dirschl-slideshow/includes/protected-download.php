<?php

if (!defined('ABSPATH')) {
    exit;
}

add_action('template_redirect', 'slideshow_pro_handle_protected_download', 0);

function slideshow_pro_download_requires_email($show) {
    return !empty($show['downloadsEnabled']) && (
        !empty($show['downloadEmailVerification']) || ($show['accessMode'] ?? '') === 'token_email'
    );
}

function slideshow_pro_protected_download_url($slug, $key = '') {
    $args = array('sp_download' => $slug);
    if ($key !== '') {
        $args['image'] = $key;
    }
    return add_query_arg($args, home_url('/'));
}

function slideshow_pro_protected_download_cookie($slug) {
    return 'sp_verified_' . substr(hash('sha256', $slug), 0, 20);
}

function slideshow_pro_download_access_fingerprint($show) {
    if (slideshow_pro_show_is_public($show)) {
        return '';
    }
    if (empty($show['accessToken']) || !is_string($show['accessToken'])) {
        return null;
    }
    return slideshow_pro_auth_hash($show['accessToken']);
}

function slideshow_pro_protected_download_files($dir, $show) {
    $files = array();
    foreach ($show['slides'] as $slide) {
        if (!is_array($slide) || !in_array($slide['type'] ?? '', array('IMAGE', 'VIDEO'), true)
            || !slideshow_pro_gallery_file($dir, $slide['src'] ?? '', 'media')) {
            continue;
        }
        $path = slideshow_pro_gallery_file($dir, $slide['original'] ?? '', 'download');
        if (!$path || !is_readable($path)) {
            continue;
        }
        $key = basename($slide['src']);
        $name = $slide['originalName'] ?? '';
        $name = is_string($name) ? preg_replace('/[\x00-\x1f\x7f\/\\\\]/u', '_', $name) : '';
        $size = @filesize($path);
        if ($size > 0) {
            $files[$key] = array('path' => $path, 'name' => $name ?: basename($path), 'size' => $size);
        }
    }
    return $files;
}

function slideshow_pro_protected_download_arg($args, $key) {
    return isset($args[$key]) && is_string($args[$key]) ? wp_unslash($args[$key]) : '';
}

function slideshow_pro_protected_download_directory($dir) {
    $guard = slideshow_pro_gallery_file($dir, 'download/.htaccess', 'download');
    return $guard && preg_match('/^\s*Require all denied\s*$/m', (string) @file_get_contents($guard));
}

function slideshow_pro_download_origin($url) {
    $parts = wp_parse_url($url);
    if (empty($parts['host']) || !in_array($parts['scheme'] ?? '', array('https', 'http'), true)) {
        return '';
    }
    return $parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : '');
}

function slideshow_pro_inline_download_headers($show_url) {
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== '') {
        $allowed = array(slideshow_pro_download_origin(home_url('/')), slideshow_pro_download_origin($show_url));
        if (!in_array($origin, $allowed, true)) {
            status_header(403);
            exit;
        }
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Access-Control-Allow-Credentials: true');
        header('Access-Control-Expose-Headers: Content-Range, Content-Disposition, X-Slideshow-File-Size');
        header('Vary: Origin', false);
    }
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        header('Access-Control-Allow-Methods: GET, HEAD, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, Range, X-Slideshow-Pro-View-Session');
        status_header(204);
        exit;
    }
}

function slideshow_pro_download_view_session_is_valid($session, $slug, $show) {
    if (($show['accessMode'] ?? '') !== 'token_email' || !preg_match('/^[A-Za-z0-9]{64}$/D', $session)
        || !is_string($show['accessToken'] ?? null) || $show['accessToken'] === '') {
        return false;
    }

    global $wpdb;
    $table = slideshow_pro_auth_table();
    $row = $wpdb->get_row($wpdb->prepare(
        "SELECT session_token, access_token FROM {$table}
         WHERE session_token = %s AND show_slug = %s AND purpose = 'view'
           AND consumed_at IS NOT NULL AND session_expires_at > %s LIMIT 1",
        $session, $slug, current_time('mysql', true)
    ), ARRAY_A);
    return $row && hash_equals($row['session_token'], $session)
        && hash_equals($show['accessToken'], (string) $row['access_token']);
}

function slideshow_pro_inline_download_payload($slug, $files) {
    $payload = array('slug' => $slug, 'files' => array());
    foreach ($files as $key => $file) {
        $payload['files'][] = array('key' => $key, 'name' => $file['name'], 'size' => $file['size'],
            'url' => add_query_arg('sp_inline', '1', slideshow_pro_protected_file_url($slug, $key)));
    }
    return $payload;
}

function slideshow_pro_download_response($message, $status, $inline, $data = array()) {
    if ($inline) {
        wp_send_json(array('message' => $message) + $data, $status);
    }
    slideshow_pro_download_screen($message, '', $status);
}

function slideshow_pro_handle_protected_download() {
    if (!isset($_GET['sp_download'])) {
        return;
    }

    nocache_headers();
    header('Referrer-Policy: no-referrer');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');

    $slug = slideshow_pro_protected_download_arg($_GET, 'sp_download');
    $key = slideshow_pro_protected_download_arg($_GET, 'image');
    $source = slideshow_pro_read_published_show($slug);
    if (!$source || !slideshow_pro_download_requires_email($source[2])) {
        slideshow_pro_download_screen(__('Download nicht verfügbar.', 'slideshow-pro'), '', 404);
    }
    list($dir, $show_url, $show) = $source;
    $inline = slideshow_pro_protected_download_arg($_GET, 'sp_inline') === '1';
    if ($inline) {
        slideshow_pro_inline_download_headers($show_url);
    }
    if (!slideshow_pro_protected_download_directory($dir)) {
        slideshow_pro_download_screen(__('Der geschützte Download ist noch nicht verfügbar.', 'slideshow-pro'), '', 503);
    }
    $files = slideshow_pro_protected_download_files($dir, $show);
    $fingerprint = slideshow_pro_download_access_fingerprint($show);
    if (!$files || ($key !== '' && !isset($files[$key])) || $fingerprint === null) {
        slideshow_pro_download_screen(__('Download nicht verfügbar.', 'slideshow-pro'), '', 404);
    }

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, array('GET', 'HEAD', 'POST'), true)) {
        header('Allow: GET, HEAD, POST');
        status_header(405);
        exit;
    }

    $file_request = $key !== '' && (slideshow_pro_protected_download_arg($_GET, 'sp_file') === '1' || $method === 'HEAD');
    if ($file_request && $method === 'POST') {
        header('Allow: GET, HEAD');
        status_header(405);
        exit;
    }
    $token = slideshow_pro_protected_download_arg($_GET, 'confirm');
    if (!$inline && !$file_request && $token !== '') {
        slideshow_pro_confirm_protected_download($slug, $key, $fingerprint, $token, $method);
    }

    global $wpdb;
    $table = slideshow_pro_auth_table();
    $cookie = slideshow_pro_protected_download_cookie($slug);
    $session = slideshow_pro_protected_download_arg($_COOKIE, $cookie);
    $view_session = $inline ? slideshow_pro_protected_download_arg($_SERVER, 'HTTP_X_SLIDESHOW_PRO_VIEW_SESSION') : '';
    $view_authorized = $view_session !== '' && slideshow_pro_download_view_session_is_valid($view_session, $slug, $show);
    if ($view_session !== '' && !$view_authorized) {
        slideshow_pro_download_response(__('Die E-Mail-Freigabe der Slideshow ist abgelaufen. Lade die Slideshow neu.', 'slideshow-pro'), 401, $inline);
    }
    if ($view_authorized || (preg_match('/^[a-zA-Z0-9]{64}$/D', $session) && $wpdb->get_var($wpdb->prepare(
        "SELECT id FROM {$table}
         WHERE session_token = %s AND show_slug = %s AND purpose IN ('download_gate', 'download_inline')
           AND consumed_at IS NOT NULL AND session_expires_at > %s AND access_token = %s LIMIT 1",
        slideshow_pro_auth_hash($session), $slug, current_time('mysql', true), $fingerprint
    )))) {
        if ($file_request) {
            slideshow_pro_stream_protected_download($files[$key], $method === 'HEAD');
        }
        if ($inline) {
            wp_send_json(slideshow_pro_inline_download_payload($slug, $files));
        }
        if ($key !== '') {
            slideshow_pro_protected_single_screen($slug, $key, $files[$key]);
        }
        slideshow_pro_protected_folder_screen($slug, $files);
    }
    if ($file_request || $method === 'HEAD') {
        status_header(403);
        exit;
    }

    $access = slideshow_pro_protected_download_arg($_GET, 'access');
    if ($inline && $access === '' && ($show['accessMode'] ?? '') === 'token') {
        $access = slideshow_pro_get_private_gallery_token();
    }
    if ($fingerprint !== '' && !hash_equals($fingerprint, slideshow_pro_auth_hash($access))) {
        slideshow_pro_download_response(__('Für diesen Download benötigst du den Freigabelink der Show.', 'slideshow-pro'), 403, $inline);
    }
    $action = slideshow_pro_protected_download_url($slug, $key);
    if ($fingerprint !== '') {
        $action = add_query_arg('access', $access, $action);
    }
    $nonce_action = $inline ? 'sp_inline_download_' . $slug : 'sp_request_download_' . $slug . '|' . $key;
    if ($inline && $method !== 'POST') {
        wp_send_json(array('nonce' => wp_create_nonce($nonce_action)), 401);
    }
    if ($method === 'POST') {
        if (!wp_verify_nonce(slideshow_pro_protected_download_arg($_POST, '_wpnonce'), $nonce_action)) {
            slideshow_pro_download_response(__('Die Anfrage ist abgelaufen. Öffne den Download erneut.', 'slideshow-pro'), 403, $inline);
        }
        if ($inline && slideshow_pro_protected_download_arg($_POST, 'action') === 'verify') {
            $code = trim(slideshow_pro_protected_download_arg($_POST, 'code'));
            $row = preg_match('/^[a-zA-Z0-9]{12}$/D', $code)
                ? slideshow_pro_find_download_token($slug, '', $fingerprint, $code, 'download_inline') : null;
            if (!$row || !slideshow_pro_activate_download_session($slug, $row)) {
                wp_send_json(array('message' => __('Der Code ist ungültig oder abgelaufen.', 'slideshow-pro')), 410);
            }
            wp_send_json(slideshow_pro_inline_download_payload($slug, $files));
        }
        $email = strtolower(trim(slideshow_pro_protected_download_arg($_POST, 'email')));
        if (strlen($email) > 191 || !is_email($email)) {
            slideshow_pro_download_response(__('Bitte gib eine gültige E-Mail-Adresse ein.', 'slideshow-pro'), 400, $inline);
        }
        slideshow_pro_request_protected_download($slug, $inline ? '' : $key, $fingerprint, $email, $inline);
    }

    $form = '<form method="post" action="' . esc_url($action) . '">'
        . wp_nonce_field($nonce_action, '_wpnonce', false, false)
        . '<label for="sp-email">' . esc_html__('E-Mail-Adresse', 'slideshow-pro') . '</label>'
        . '<input type="email" name="email" id="sp-email" autocomplete="email" maxlength="191" required>'
        . '<button type="submit">' . esc_html__('Bestätigungslink senden', 'slideshow-pro') . '</button></form>';
    slideshow_pro_download_screen(__('E-Mail für den Download bestätigen', 'slideshow-pro'), $form);
}

function slideshow_pro_request_protected_download($slug, $key, $fingerprint, $email, $inline) {
    global $wpdb;
    $address = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $rate_key = 'sp_download_rate_' . substr(wp_hash($address), 0, 32);
    $sent_recently = (int) get_transient($rate_key);
    if ($sent_recently >= 8) {
        slideshow_pro_download_response(__('Zu viele Anfragen. Bitte versuche es später erneut.', 'slideshow-pro'), 429, $inline);
    }
    set_transient($rate_key, $sent_recently + 1, 15 * MINUTE_IN_SECONDS);

    $table = slideshow_pro_auth_table();
    $purpose = $inline ? 'download_inline' : 'download_gate';
    $requested = $wpdb->get_var($wpdb->prepare(
        "SELECT id FROM {$table}
         WHERE show_slug = %s AND email = %s AND purpose = %s AND created_at >= %s LIMIT 1",
        $slug, $email, $purpose, gmdate('Y-m-d H:i:s', time() - MINUTE_IN_SECONDS)
    ));

    if (!$requested) {
        $token = wp_generate_password($inline ? 12 : 48, false, false);
        $created = $wpdb->insert($table, array(
            'token_hash' => slideshow_pro_auth_hash($token),
            'show_slug' => $slug,
            'email' => $email,
            'purpose' => $purpose,
            'access_token' => $fingerprint,
            'redirect_url' => $key,
            'expires_at' => gmdate('Y-m-d H:i:s', time() + HOUR_IN_SECONDS),
            'created_at' => current_time('mysql', true),
        ));
        if (!$created) {
            slideshow_pro_download_response(__('Die Bestätigung konnte nicht erstellt werden.', 'slideshow-pro'), 503, $inline);
        }
        $id = (int) $wpdb->insert_id;
        $subject = sprintf(__('Download bestätigen · %s', 'slideshow-pro'), wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES));
        if ($inline) {
            $body = sprintf(
                __("Gib diesen Code direkt in der Slideshow ein. Er ist eine Stunde gültig.\n\n%s\n\nWenn du den Download nicht angefordert hast, kannst du diese Nachricht ignorieren.", 'slideshow-pro'),
                $token
            );
        } else {
            $url = add_query_arg('confirm', $token, slideshow_pro_protected_download_url($slug, $key));
            $body = sprintf(
                __("Öffne diesen Link, um deinen Download freizugeben. Der Link ist eine Stunde gültig.\n\n%s\n\nWenn du den Download nicht angefordert hast, kannst du diese Nachricht ignorieren.", 'slideshow-pro'),
                $url
            );
        }
        if (!wp_mail($email, $subject, $body)) {
            $wpdb->delete($table, array('id' => $id));
            slideshow_pro_download_response(__('Die E-Mail konnte nicht gesendet werden. Bitte versuche es später erneut.', 'slideshow-pro'), 503, $inline);
        }
    }

    $message = $inline ? __('Wir haben den Code per E-Mail gesendet.', 'slideshow-pro')
        : __('Der Bestätigungslink wurde gesendet. Schau bitte in dein Postfach.', 'slideshow-pro');
    slideshow_pro_download_response($message, 200, $inline);
}

function slideshow_pro_find_download_token($slug, $key, $fingerprint, $token, $purpose) {
    global $wpdb;
    $table = slideshow_pro_auth_table();
    $row = $wpdb->get_row($wpdb->prepare(
        "SELECT id, consumed_at, expires_at FROM {$table}
         WHERE token_hash = %s AND show_slug = %s AND purpose = %s
           AND access_token = %s AND redirect_url = %s LIMIT 1",
        slideshow_pro_auth_hash($token), $slug, $purpose, $fingerprint, $key
    ), ARRAY_A);
    return $row && $row['consumed_at'] === null && $row['expires_at'] > current_time('mysql', true) ? $row : null;
}

function slideshow_pro_activate_download_session($slug, $row) {
    global $wpdb;
    $session = wp_generate_password(64, false, false);
    $expires = time() + DAY_IN_SECONDS;
    $updated = $wpdb->update(slideshow_pro_auth_table(), array(
        'consumed_at' => current_time('mysql', true),
        'session_token' => slideshow_pro_auth_hash($session),
        'session_expires_at' => gmdate('Y-m-d H:i:s', $expires),
    ), array('id' => (int) $row['id'], 'consumed_at' => null));
    return $updated === 1 && setcookie(slideshow_pro_protected_download_cookie($slug), $session, array(
        'expires' => $expires,
        'path' => wp_parse_url(home_url('/'), PHP_URL_PATH) ?: '/',
        'secure' => is_ssl(),
        'httponly' => true,
        'samesite' => 'Lax',
    ));
}

function slideshow_pro_confirm_protected_download($slug, $key, $fingerprint, $token, $method) {
    if (!preg_match('/^[a-zA-Z0-9]{48}$/D', $token)) {
        slideshow_pro_download_screen(__('Dieser Bestätigungslink ist ungültig.', 'slideshow-pro'), '', 404);
    }
    $row = slideshow_pro_find_download_token($slug, $key, $fingerprint, $token, 'download_gate');
    if (!$row) {
        slideshow_pro_download_screen(__('Dieser Bestätigungslink ist abgelaufen oder wurde bereits benutzt.', 'slideshow-pro'), '', 410);
    }

    $nonce_action = 'sp_confirm_download_' . slideshow_pro_auth_hash($token);
    if ($method !== 'POST') {
        $action = add_query_arg('confirm', $token, slideshow_pro_protected_download_url($slug, $key));
        $form = '<form method="post" action="' . esc_url($action) . '">'
            . wp_nonce_field($nonce_action, '_wpnonce', false, false)
            . '<button type="submit">' . esc_html__('Download freigeben', 'slideshow-pro') . '</button></form>';
        slideshow_pro_download_screen(__('E-Mail-Bestätigung abschließen', 'slideshow-pro'), $form);
    }
    if (!wp_verify_nonce(slideshow_pro_protected_download_arg($_POST, '_wpnonce'), $nonce_action)) {
        slideshow_pro_download_screen(__('Die Anfrage ist abgelaufen. Öffne den Bestätigungslink erneut.', 'slideshow-pro'), '', 403);
    }
    if (!slideshow_pro_activate_download_session($slug, $row)) {
        slideshow_pro_download_screen(__('Dieser Bestätigungslink ist abgelaufen oder wurde bereits benutzt.', 'slideshow-pro'), '', 410);
    }
    wp_safe_redirect(slideshow_pro_protected_download_url($slug, $key), 303, 'Slideshow Pro');
    exit;
}

function slideshow_pro_protected_file_url($slug, $key) {
    return add_query_arg('sp_file', '1', slideshow_pro_protected_download_url($slug, $key));
}

function slideshow_pro_protected_single_screen($slug, $key, $file) {
    $body = '<p>' . esc_html($file['name']) . '</p>'
        . '<p>' . esc_html__('Dein Download startet automatisch.', 'slideshow-pro') . '</p>'
        . '<p><a id="sp-download-file" href="' . esc_url(slideshow_pro_protected_file_url($slug, $key)) . '" download>'
        . esc_html__('Download erneut starten', 'slideshow-pro') . '</a></p>';
    slideshow_pro_download_screen(__('Original herunterladen', 'slideshow-pro'), $body, 200, 'single');
}

function slideshow_pro_protected_folder_screen($slug, $files) {
    $payload = array('slug' => $slug, 'files' => array());
    $links = '<ul>';
    foreach ($files as $key => $file) {
        $url = slideshow_pro_protected_file_url($slug, $key);
        $payload['files'][] = array('url' => $url, 'name' => $file['name'], 'size' => $file['size']);
        $links .= '<li><a href="' . esc_url($url) . '" download>' . esc_html($file['name']) . '</a></li>';
    }

    $body = '<p>' . esc_html(sprintf(_n('%s Original verfügbar', '%s Originale verfügbar', count($files), 'slideshow-pro'),
        number_format_i18n(count($files)))) . '</p>'
        . '<button type="button" id="sp-download-folder" hidden>' . esc_html__('Ordner auswählen und herunterladen', 'slideshow-pro') . '</button>'
        . '<div id="sp-download-progress" role="status" aria-live="polite"></div>'
        . '<details id="sp-download-fallback"><summary>' . esc_html__('Originale einzeln herunterladen', 'slideshow-pro') . '</summary>'
        . '<p>' . esc_html__('Für den fortsetzbaren Ordnerdownload verwende Chrome oder Edge.', 'slideshow-pro') . '</p>'
        . $links . '</ul></details>'
        . '<script type="application/json" id="sp-download-data">'
        . wp_json_encode($payload, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) . '</script>';

    slideshow_pro_download_screen(__('Alle Originale herunterladen', 'slideshow-pro'), $body, 200, 'folder');
}

function slideshow_pro_stream_protected_download($file, $head_only) {
    $handle = @fopen($file['path'], 'rb');
    if (!$handle) {
        slideshow_pro_download_screen(__('Download nicht verfügbar.', 'slideshow-pro'), '', 404);
    }
    $stats = fstat($handle);
    if (!$stats || $stats['size'] <= 0) {
        fclose($handle);
        slideshow_pro_download_screen(__('Download nicht verfügbar.', 'slideshow-pro'), '', 404);
    }
    $size = $stats['size'];
    $start = 0;
    $end = $size - 1;
    $range = $_SERVER['HTTP_RANGE'] ?? '';
    if (!$head_only && $range !== '') {
        $matches = array();
        $valid = preg_match('/^bytes=(\d*)-(\d*)$/D', $range, $matches)
            && ($matches[1] !== '' || $matches[2] !== '');
        if ($valid && $matches[1] === '') {
            $suffix = (int) $matches[2];
            $valid = $suffix > 0;
            $start = max(0, $size - $suffix);
        } elseif ($valid) {
            $start = (int) $matches[1];
            if ($matches[2] !== '') {
                $end = min($end, (int) $matches[2]);
            }
        }
        if (!$valid || $start >= $size || $start > $end) {
            fclose($handle);
            status_header(416);
            header('Accept-Ranges: bytes');
            header('Content-Range: bytes */' . $size);
            header('Content-Length: 0');
            exit;
        }
        if (fseek($handle, $start) !== 0) {
            fclose($handle);
            slideshow_pro_download_screen(__('Download nicht verfügbar.', 'slideshow-pro'), '', 503);
        }
        status_header(206);
        header("Content-Range: bytes $start-$end/$size");
    }

    while (ob_get_level() > 0 && @ob_end_clean()) {
        // Send the original without buffered theme output.
    }
    $length = $end - $start + 1;
    $fallback = preg_replace('/[^a-zA-Z0-9._ -]/', '_', remove_accents($file['name']));
    header('Content-Type: application/octet-stream');
    header('Cache-Control: private, no-store, no-transform');
    header('X-Slideshow-File-Size: ' . $size);
    header('Content-Length: ' . $length);
    header('Accept-Ranges: bytes');
    header("Content-Disposition: attachment; filename=\"$fallback\"; filename*=UTF-8''" . rawurlencode($file['name']));
    if (!$head_only) {
        $output = fopen('php://output', 'wb');
        stream_copy_to_stream($handle, $output, $length);
        fclose($output);
    }
    fclose($handle);
    exit;
}

function slideshow_pro_download_screen($title, $body = '', $status = 200, $mode = '') {
    status_header($status);
    header('Content-Type: text/html; charset=UTF-8');
    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'HEAD') {
        exit;
    }
    ?><!doctype html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?php echo esc_html($title); ?></title>
<style>
:root{color-scheme:light dark}body{font:1rem/1.5 system-ui,sans-serif;margin:0;padding:24px}
main{max-width:36rem;margin:10vh auto}h1{font-size:clamp(1.5rem,5vw,2.25rem)}
form{display:grid;gap:.75rem;max-width:24rem}input,button{font:inherit;padding:.55rem .75rem}
button{justify-self:start;cursor:pointer}li{margin-block:.5rem}a{overflow-wrap:anywhere}
#sp-download-progress:not(:empty){margin-block:1rem}
</style>
</head>
<body><main><h1><?php echo esc_html($title); ?></h1><?php echo $body; // Escaped page content is generated above. ?></main>
<?php if ($mode === 'folder') { ?>
<script src="<?php echo esc_url(add_query_arg('ver', SLIDESHOW_PRO_VERSION, plugins_url('assets/folder-download.js', SLIDESHOW_PRO_PLUGIN_FILE))); ?>"></script>
<?php } ?>
<?php if ($mode !== '') { ?>
<script src="<?php echo esc_url(add_query_arg('ver', SLIDESHOW_PRO_VERSION, plugins_url('assets/protected-download-page.js', SLIDESHOW_PRO_PLUGIN_FILE))); ?>"></script>
<?php } ?>
</body>
</html><?php
    exit;
}
