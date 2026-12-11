<?php

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Magic-link email verification for protected shows / downloads.
 * Sessions are opaque tokens validated via the REST API (works cross-origin
 * with show.dirschl.com when CORS is enabled).
 */

add_action('rest_api_init', 'slideshow_pro_register_auth_routes');
add_action('init', 'slideshow_pro_maybe_send_cors_headers');

function slideshow_pro_register_auth_routes() {
    register_rest_route('slideshow-pro/v1', '/auth/request', array(
        'methods' => 'POST',
        'callback' => 'slideshow_pro_rest_auth_request',
        'permission_callback' => '__return_true',
    ));

    register_rest_route('slideshow-pro/v1', '/auth/verify', array(
        'methods' => 'GET',
        'callback' => 'slideshow_pro_rest_auth_verify',
        'permission_callback' => '__return_true',
    ));

    register_rest_route('slideshow-pro/v1', '/auth/session', array(
        'methods' => 'GET',
        'callback' => 'slideshow_pro_rest_auth_session',
        'permission_callback' => '__return_true',
    ));
}

function slideshow_pro_maybe_send_cors_headers() {
    if (empty($_SERVER['REQUEST_URI']) || strpos((string) $_SERVER['REQUEST_URI'], '/wp-json/slideshow-pro/') === false) {
        return;
    }
    $origin = isset($_SERVER['HTTP_ORIGIN']) ? (string) $_SERVER['HTTP_ORIGIN'] : '';
    if ($origin === '') {
        return;
    }
    // Allow customer show hosts and local preview; avoid reflecting arbitrary origins with credentials.
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, X-Slideshow-Pro-Key');
    header('Vary: Origin');
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        status_header(204);
        exit;
    }
}

function slideshow_pro_auth_table() {
    global $wpdb;
    return $wpdb->prefix . 'slideshow_pro_auth';
}

function slideshow_pro_ensure_auth_table() {
    global $wpdb;
    $table = slideshow_pro_auth_table();
    $charset = $wpdb->get_charset_collate();
    $sql = "CREATE TABLE IF NOT EXISTS {$table} (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        token_hash CHAR(64) NOT NULL,
        show_slug VARCHAR(191) NOT NULL,
        email VARCHAR(191) NOT NULL,
        purpose VARCHAR(32) NOT NULL DEFAULT 'view',
        access_token VARCHAR(191) NULL,
        redirect_url TEXT NULL,
        expires_at DATETIME NOT NULL,
        consumed_at DATETIME NULL,
        session_token CHAR(64) NULL,
        session_expires_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY token_hash (token_hash),
        KEY session_token (session_token),
        KEY show_slug (show_slug)
    ) {$charset};";
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    dbDelta($sql);
}

function slideshow_pro_auth_hash($token) {
    return hash('sha256', (string) $token);
}

function slideshow_pro_auth_embed_page_url($page_id) {
    if (!$page_id || get_post_status($page_id) !== 'publish') {
        return '';
    }
    $url = get_permalink($page_id);
    return $url && slideshow_pro_download_origin($url) === slideshow_pro_download_origin(home_url('/')) ? $url : '';
}

function slideshow_pro_rest_auth_request(WP_REST_Request $request) {
    slideshow_pro_ensure_auth_table();

    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    $email = sanitize_email((string) $request->get_param('email'));
    $purpose = sanitize_key((string) $request->get_param('purpose'));
    if ($purpose !== 'download') {
        $purpose = 'view';
    }
    $access = sanitize_text_field((string) $request->get_param('access'));
    $redirect = esc_url_raw((string) $request->get_param('redirect'));

    if ($slug === '' || !is_email($email)) {
        return new WP_Error('slideshow_pro_bad_auth', 'slug und gültige E-Mail sind erforderlich.', array('status' => 400));
    }

    $show_dir = slideshow_pro_show_dir($slug);
    if (!is_dir($show_dir) || !file_exists(trailingslashit($show_dir) . 'index.html')) {
        return new WP_Error('slideshow_pro_missing_show', 'Show nicht gefunden.', array('status' => 404));
    }

    $show_json = trailingslashit($show_dir) . 'show.json';
    if (file_exists($show_json)) {
        $raw = file_get_contents($show_json);
        $config = is_string($raw) ? json_decode($raw, true) : null;
        if (is_array($config) && !empty($config['mediaGate']) && !empty($config['accessToken'])) {
            if (!hash_equals((string) $config['accessToken'], $access)) {
                return new WP_Error('slideshow_pro_forbidden', 'Access denied.', array('status' => 403));
            }
        }
    }

    $return_page = $request->get_param('returnPage');
    if ($purpose === 'view' && is_scalar($return_page) && ctype_digit((string) $return_page)
        && slideshow_pro_auth_embed_page_url((int) $return_page)) {
        $redirect = 'sp-embed-page:' . (int) $return_page;
    } elseif ($redirect === '') {
        $redirect = trailingslashit(slideshow_pro_shows_url()) . trailingslashit($slug);
    }

    $plain = wp_generate_password(48, false, false);
    $expires = gmdate('Y-m-d H:i:s', time() + HOUR_IN_SECONDS);

    global $wpdb;
    $wpdb->insert(
        slideshow_pro_auth_table(),
        array(
            'token_hash' => slideshow_pro_auth_hash($plain),
            'show_slug' => $slug,
            'email' => strtolower($email),
            'purpose' => $purpose,
            'access_token' => $access !== '' ? $access : null,
            'redirect_url' => $redirect,
            'expires_at' => $expires,
            'created_at' => current_time('mysql', true),
        ),
        array('%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s')
    );

    $verify = add_query_arg(
        array('token' => $plain),
        rest_url('slideshow-pro/v1/auth/verify')
    );

    $subject = sprintf('[%s] Access link for %s', wp_specialchars_decode(get_bloginfo('name'), ENT_QUOTES), $slug);
    $body = "Hello,\n\nUse this link to open the slideshow (valid for 1 hour):\n\n{$verify}\n\nIf you did not request this, you can ignore this email.\n";
    $sent = wp_mail($email, $subject, $body);

    return rest_ensure_response(array(
        'ok' => true,
        'sent' => (bool) $sent,
        'message' => $sent
            ? 'Magic link sent. Check your inbox.'
            : 'Magic link created, but the mailer could not send it. Check WordPress mail settings.',
    ));
}

function slideshow_pro_auth_view_token_is_current($row, $show = null) {
    if (($row['purpose'] ?? '') !== 'view') {
        return true;
    }
    if ($show === null) {
        $source = slideshow_pro_read_published_show((string) $row['show_slug']);
        $show = $source ? $source[2] : array();
    }
    if (!$show) {
        return true;
    }
    if (empty($show['mediaGate'])) {
        return ($show['accessMode'] ?? '') !== 'token_email';
    }
    $token = $show['accessToken'] ?? null;
    return is_string($token) && $token !== '' && is_string($row['access_token'] ?? null)
        && hash_equals($token, $row['access_token']);
}

function slideshow_pro_rest_auth_verify(WP_REST_Request $request) {
    slideshow_pro_ensure_auth_table();

    $plain = sanitize_text_field((string) $request->get_param('token'));
    if ($plain === '') {
        return new WP_Error('slideshow_pro_bad_token', 'Token fehlt.', array('status' => 400));
    }

    global $wpdb;
    $table = slideshow_pro_auth_table();
    $row = $wpdb->get_row(
        $wpdb->prepare(
            "SELECT * FROM {$table} WHERE token_hash = %s AND purpose NOT IN ('download_gate', 'download_inline') LIMIT 1",
            slideshow_pro_auth_hash($plain)
        ),
        ARRAY_A
    );

    if (!$row) {
        return new WP_Error('slideshow_pro_bad_token', 'Ungültiger Link.', array('status' => 404));
    }
    if (!empty($row['consumed_at'])) {
        return new WP_Error('slideshow_pro_used_token', 'Link wurde bereits verwendet.', array('status' => 410));
    }
    if (strtotime((string) $row['expires_at'] . ' UTC') < time() || !slideshow_pro_auth_view_token_is_current($row)) {
        return new WP_Error('slideshow_pro_expired', 'Der Zugangslink ist abgelaufen. Fordere einen neuen Link an.', array('status' => 410));
    }

    $session = wp_generate_password(64, false, false);
    $session_expires = gmdate('Y-m-d H:i:s', time() + 7 * DAY_IN_SECONDS);
    $wpdb->update(
        $table,
        array(
            'consumed_at' => current_time('mysql', true),
            'session_token' => $session,
            'session_expires_at' => $session_expires,
        ),
        array('id' => (int) $row['id']),
        array('%s', '%s', '%s'),
        array('%d')
    );

    $redirect = (string) $row['redirect_url'];
    if (preg_match('/^sp-embed-page:([0-9]+)$/D', $redirect, $match)) {
        $page = slideshow_pro_auth_embed_page_url((int) $match[1]);
        if ($page) {
            $grant = array(
                'sp_embed_slug' => (string) $row['show_slug'],
                'sp_embed_session' => $session,
                'sp_embed_access' => (string) $row['access_token'],
            );
            nocache_headers();
            header('Referrer-Policy: no-referrer');
            wp_safe_redirect(strtok($page, '#') . '#' . http_build_query($grant, '', '&', PHP_QUERY_RFC3986), 303);
            exit;
        }
        $redirect = '';
    }
    if ($redirect === '') {
        $redirect = trailingslashit(slideshow_pro_shows_url()) . trailingslashit((string) $row['show_slug']);
    }

    $args = array('session' => $session);
    if (!empty($row['access_token'])) {
        $args['access'] = (string) $row['access_token'];
    }
    $target = add_query_arg($args, $redirect);

    wp_redirect($target);
    exit;
}

function slideshow_pro_rest_auth_session(WP_REST_Request $request) {
    slideshow_pro_ensure_auth_table();

    $session = sanitize_text_field((string) $request->get_param('session'));
    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    if ($session === '') {
        return new WP_Error('slideshow_pro_bad_session', 'session fehlt.', array('status' => 400));
    }

    global $wpdb;
    $table = slideshow_pro_auth_table();
    $row = $wpdb->get_row(
        $wpdb->prepare(
            "SELECT show_slug, email, purpose, session_expires_at, session_token, access_token, consumed_at
             FROM {$table}
             WHERE session_token = %s AND purpose NOT IN ('download_gate', 'download_inline')
             LIMIT 1",
            $session
        ),
        ARRAY_A
    );

    if (!$row || !is_string($row['session_token']) || !hash_equals($row['session_token'], $session)) {
        return rest_ensure_response(array('ok' => false));
    }
    if ($slug !== '' && (string) $row['show_slug'] !== $slug) {
        return rest_ensure_response(array('ok' => false));
    }
    $source = slideshow_pro_read_published_show((string) $row['show_slug']);
    $show = $source ? $source[2] : array();
    if (empty($row['session_expires_at']) || strtotime((string) $row['session_expires_at'] . ' UTC') < time()
        || !slideshow_pro_auth_view_token_is_current($row, $show)) {
        return rest_ensure_response(array('ok' => false));
    }

    return rest_ensure_response(array(
        'ok' => true,
        'email' => (string) $row['email'],
        'slug' => (string) $row['show_slug'],
        'purpose' => (string) $row['purpose'],
        'expires_at' => (string) $row['session_expires_at'],
        'view_access_current' => $row['purpose'] === 'view' && !empty($row['consumed_at'])
            && slideshow_pro_private_gallery_mode($show) === 'token_email',
    ));
}
