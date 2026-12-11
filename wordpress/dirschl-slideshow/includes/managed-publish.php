<?php

if (!defined('ABSPATH')) {
    exit;
}

add_action('rest_api_init', 'slideshow_pro_register_managed_routes');

function slideshow_pro_register_managed_routes() {
    foreach (array('pair', 'grant', 'register', 'magic', 'verify') as $action) {
        register_rest_route('slideshow-pro/v1', '/managed/' . $action, array(
            'methods' => $action === 'verify' ? 'GET' : 'POST',
            'callback' => 'slideshow_pro_managed_' . $action,
            'permission_callback' => '__return_true',
        ));
    }
}

function slideshow_pro_managed_error($message, $status) {
    return new WP_Error('slideshow_pro_managed', $message, array('status' => $status));
}

function slideshow_pro_managed_response($data) {
    $response = rest_ensure_response($data);
    $response->header('Cache-Control', 'private, no-store');
    return $response;
}

function slideshow_pro_managed_url($value) {
    if (!is_string($value) || filter_var($value, FILTER_VALIDATE_URL) === false) {
        return '';
    }
    $url = wp_parse_url($value);
    return ($url['scheme'] ?? '') === 'https' && isset($url['host'])
        && !isset($url['user']) && !isset($url['pass'])
        && !isset($url['query']) && !isset($url['fragment'])
        && preg_match('#\A(?:/[a-zA-Z0-9._-]+)*/?\z#D', $url['path'] ?? '')
        ? rtrim($value, '/') : '';
}

function slideshow_pro_managed_keys() {
    $keys = get_option('slideshow_pro_managed_keys');
    if (!is_array($keys)) {
        if (!function_exists('sodium_crypto_sign_keypair')) {
            return null;
        }
        $pair = sodium_crypto_sign_keypair();
        add_option('slideshow_pro_managed_keys', array(
            'public' => bin2hex(sodium_crypto_sign_publickey($pair)),
            'secret' => bin2hex(sodium_crypto_sign_secretkey($pair)),
        ), '', false);
        $keys = get_option('slideshow_pro_managed_keys');
    }
    return is_array($keys) ? $keys : null;
}

function slideshow_pro_managed_sign($claims) {
    $keys = slideshow_pro_managed_keys();
    if (!$keys) {
        return false;
    }
    $payload = rtrim(strtr(base64_encode(wp_json_encode($claims)), '+/', '-_'), '=');
    return $payload . '.' . bin2hex(sodium_crypto_sign_detached($payload, hex2bin($keys['secret'])));
}

function slideshow_pro_managed_decode($grant) {
    $keys = slideshow_pro_managed_keys();
    if (!$keys || !is_string($grant) || strlen($grant) > 4096
        || !preg_match('/\A([A-Za-z0-9_-]+)\.([a-f0-9]{128})\z/D', $grant, $parts)
        || !sodium_crypto_sign_verify_detached(hex2bin($parts[2]), $parts[1], hex2bin($keys['public']))) {
        return null;
    }
    $claims = json_decode(base64_decode(strtr($parts[1], '-_', '+/'), true), true);
    return is_array($claims) ? $claims : null;
}

function slideshow_pro_managed_pair(WP_REST_Request $request) {
    if (!is_ssl() || !slideshow_pro_managed_url(home_url('/'))) {
        return slideshow_pro_managed_error('Die Kopplung benötigt HTTPS.', 403);
    }
    $device = (string) $request->get_header('X-Slideshow-Pro-Device');
    $host = slideshow_pro_managed_url($request->get_param('host'));
    if (!preg_match('/\A[a-f0-9]{64}\z/D', $device) || !$host) {
        return slideshow_pro_managed_error('Ungültige Kopplungsdaten.', 400);
    }
    $hash = hash('sha256', $device);
    $registered = get_option('slideshow_pro_managed_publisher');

    // The existing installation key enrolls one publisher once. It cannot re-enroll it.
    if (!is_array($registered)) {
        $permission = slideshow_pro_rest_permission($request);
        if ($permission !== true) {
            return $permission;
        }
        add_option('slideshow_pro_managed_publisher', array('hash' => $hash, 'host' => $host), '', false);
        $registered = get_option('slideshow_pro_managed_publisher');
    }
    if (!is_array($registered) || !hash_equals($registered['hash'], $hash) || $registered['host'] !== $host) {
        return slideshow_pro_managed_error('Diese WordPress-Installation ist bereits mit einem anderen Herausgeber oder Show-Host gekoppelt.', 403);
    }
    $keys = slideshow_pro_managed_keys();
    if (!$keys) {
        return slideshow_pro_managed_error('WordPress benötigt PHP-Sodium.', 503);
    }
    return slideshow_pro_managed_response(array(
        'issuer' => slideshow_pro_managed_url(home_url('/')),
        'publicKey' => $keys['public'],
        'protocol' => 'managed-shows-v1',
    ));
}

function slideshow_pro_managed_claim_name($slug) {
    return 'slideshow_pro_claim_' . hash('sha256', $slug);
}

function slideshow_pro_is_managed_slug($slug) {
    return is_array(get_option(slideshow_pro_managed_claim_name($slug)));
}

function slideshow_pro_managed_publisher(WP_REST_Request $request) {
    $publisher = get_option('slideshow_pro_managed_publisher');
    $device = (string) $request->get_header('X-Slideshow-Pro-Device');
    $host = slideshow_pro_managed_url($request->get_param('host'));
    return is_ssl() && is_array($publisher) && $publisher['host'] === $host
        && preg_match('/\A[a-f0-9]{64}\z/D', $device)
        && hash_equals($publisher['hash'], hash('sha256', $device)) ? $publisher : null;
}

function slideshow_pro_managed_claim(WP_REST_Request $request, $publisher, $create = false) {
    $id = $request->get_param('showId');
    $slug = $request->get_param('slug');
    if (!is_string($id) || !preg_match('/\A[a-zA-Z0-9_-]{1,128}\z/D', $id)
        || !is_string($slug) || !preg_match('/\A[a-z0-9][a-z0-9-]{0,127}\z/D', $slug)) {
        return slideshow_pro_managed_error('Ungültige Show-ID oder ungültiger Slug.', 400);
    }
    $option = slideshow_pro_managed_claim_name($slug);
    $record = get_option($option);
    $identity = 'slideshow_pro_show_id_' . hash('sha256', $id);
    $bound_slug = get_option($identity);
    if ($bound_slug !== false && $bound_slug !== $slug) {
        return slideshow_pro_managed_error('Diese Show ist bereits unter ' . $bound_slug . ' veröffentlicht.', 409);
    }
    if (!$record && $create) {
        add_option($identity, $slug, '', false);
        if (get_option($identity) !== $slug) {
            return slideshow_pro_managed_error('Die Show ist bereits einem anderen Slug zugeordnet.', 409);
        }
        add_option($option, array('id' => $id, 'slug' => $slug, 'host' => $publisher['host'], 'owner' => $publisher['hash']), '', false);
        $record = get_option($option);
    }
    if (!is_array($record) || $record['id'] !== $id || $record['host'] !== $publisher['host']
        || !hash_equals($record['owner'], $publisher['hash'])) {
        return slideshow_pro_managed_error('Dieser Slug gehört einer anderen Show.', 409);
    }
    return $record;
}

function slideshow_pro_managed_grant(WP_REST_Request $request) {
    $publisher = slideshow_pro_managed_publisher($request);
    if (!$publisher) {
        return slideshow_pro_managed_error('Die App ist für private und öffentliche Show-Uploads noch nicht gekoppelt.', 403);
    }
    $mode = $request->get_param('mode');
    $operation = $request->get_param('operation');
    $code = $request->get_param('code');
    if (!in_array($operation, array('publish', 'visibility', 'revoke'), true)
        || !in_array($mode, array('public', 'token', 'token_email', 'revoked'), true)
        || ($operation === 'revoke') !== ($mode === 'revoked')) {
        return slideshow_pro_managed_error('Ungültige Veröffentlichungsaktion.', 400);
    }
    if (in_array($mode, array('token', 'token_email'), true)
        && (!is_string($code) || !preg_match('/\A[a-zA-Z0-9_-]{32,64}\z/D', $code))) {
        return slideshow_pro_managed_error('Erzeuge in der App einen Zugriffscode für diese Show.', 400);
    }
    $listed = get_option('slideshow_pro_published_shows', array());
    $slug = $request->get_param('slug');
    $adopt = $operation === 'visibility' && is_string($slug)
        && ($listed[$slug]['folder_url'] ?? '') === $publisher['host'] . '/' . rawurlencode($slug) . '/';
    $claim = slideshow_pro_managed_claim($request, $publisher, $operation === 'publish' || $adopt);
    if (is_wp_error($claim)) {
        return $claim;
    }
    // WordPress runs on MySQL/MariaDB. The counter serializes grants per show.
    global $wpdb;
    $serial_option = 'slideshow_pro_serial_' . hash('sha256', $claim['id']);
    add_option($serial_option, '0', '', false);
    $incremented = $wpdb->query($wpdb->prepare(
        "UPDATE {$wpdb->options} SET option_value = LAST_INSERT_ID(CAST(option_value AS UNSIGNED) + 1) WHERE option_name = %s",
        $serial_option
    ));
    $serial = $incremented === 1 ? (int) $wpdb->get_var('SELECT LAST_INSERT_ID()') : 0;
    if (!$serial) {
        return slideshow_pro_managed_error('Die Show-Berechtigung konnte nicht versioniert werden.', 503);
    }
    $context = array(
        'iss' => slideshow_pro_managed_url(home_url('/')),
        'aud' => $claim['host'],
        'show' => $claim['id'],
        'slug' => $claim['slug'],
    );
    $grant = slideshow_pro_managed_sign($context + array(
        'scope' => $operation, 'mode' => $mode, 'serial' => $serial, 'exp' => time() + 1800,
        'code' => in_array($mode, array('token', 'token_email'), true) ? hash('sha256', $code) : null,
    ));
    $magic = null;
    if ($mode === 'token_email') {
        // This assertion is retained by the show host, never sent to a viewer.
        $magic = slideshow_pro_managed_sign($context + array('scope' => 'email-policy', 'hash' => password_hash($code, PASSWORD_DEFAULT)));
    }
    if (!$grant || ($mode === 'token_email' && !$magic)) {
        return slideshow_pro_managed_error('WordPress konnte keine Show-Berechtigung ausstellen.', 503);
    }
    if (!get_option('slideshow_pro_managed_active') && !add_option('slideshow_pro_managed_active', '1', '', false)
        && !get_option('slideshow_pro_managed_active')) {
        return slideshow_pro_managed_error('WordPress konnte den gesicherten Uploadweg nicht aktivieren.', 503);
    }
    return slideshow_pro_managed_response(array('grant' => $grant, 'emailPolicy' => $magic));
}

function slideshow_pro_managed_register(WP_REST_Request $request) {
    $publisher = slideshow_pro_managed_publisher($request);
    if (!$publisher) {
        return slideshow_pro_managed_error('Ungültige Herausgeber-Berechtigung.', 403);
    }
    $claim = slideshow_pro_managed_claim($request, $publisher);
    if (is_wp_error($claim)) {
        return $claim;
    }
    $slug = $claim['slug'];
    $folder_url = $claim['host'] . '/' . rawurlencode($slug) . '/';
    $title = sanitize_text_field((string) $request->get_param('title'));
    $title = slideshow_pro_update_registry($slug, $title ?: $slug, $folder_url);
    return slideshow_pro_managed_response(array(
        'folder_url' => $folder_url,
        'shortcode' => sprintf('[slideshow_pro slug="%s" hero="yes" title="%s"]', $slug, esc_attr($title)),
    ));
}

function slideshow_pro_managed_magic(WP_REST_Request $request) {
    $assertion = $request->get_param('policy');
    $claims = slideshow_pro_managed_decode($assertion);
    $code = $request->get_param('code');
    $email = sanitize_email((string) $request->get_param('email'));
    if (!is_ssl() || ($claims['scope'] ?? '') !== 'email-policy'
        || !is_string($code) || strlen($code) > 64 || !password_verify($code, $claims['hash'])
        || !is_email($email)) {
        return slideshow_pro_managed_error('E-Mail oder Zugriffscode ist ungültig.', 403);
    }
    $claim = get_option(slideshow_pro_managed_claim_name($claims['slug']));
    if (!is_array($claim) || $claim['id'] !== $claims['show'] || $claim['host'] !== $claims['aud']) {
        return slideshow_pro_managed_error('Die Show ist nicht verfügbar.', 404);
    }
    $limit = 'sp_email_' . hash('sha256', $claim['slug'] . ':' . $email);
    if (get_transient($limit)) {
        return slideshow_pro_managed_error('Bitte warte einen Moment bis zur nächsten E-Mail.', 429);
    }
    set_transient($limit, 1, MINUTE_IN_SECONDS);
    $token = bin2hex(random_bytes(32));
    set_transient('sp_magic_' . hash('sha256', $token), array(
        'iss' => $claims['iss'], 'aud' => $claims['aud'], 'show' => $claims['show'],
        'slug' => $claims['slug'], 'policy' => hash('sha256', $assertion),
    ), 15 * MINUTE_IN_SECONDS);
    $link = add_query_arg(array('rest_route' => '/slideshow-pro/v1/managed/verify', 'token' => $token), home_url('/'));
    $sent = wp_mail($email, 'Slideshow Pro · Zugriff bestätigen', "Öffne diesen Link innerhalb von 15 Minuten:\n\n" . $link);
    return $sent ? slideshow_pro_managed_response(array('ok' => true))
        : slideshow_pro_managed_error('WordPress konnte die Zugriffs-E-Mail nicht senden.', 502);
}

function slideshow_pro_managed_verify(WP_REST_Request $request) {
    $token = $request->get_param('token');
    if (!is_ssl() || !is_string($token) || !preg_match('/\A[a-f0-9]{64}\z/D', $token)) {
        return slideshow_pro_managed_error('Der Magic Link ist ungültig.', 403);
    }
    $key = 'sp_magic_' . hash('sha256', $token);
    $claims = get_transient($key);
    if (!is_array($claims) || !delete_transient($key)) {
        return slideshow_pro_managed_error('Der Magic Link ist abgelaufen oder wurde bereits benutzt.', 410);
    }
    $view = slideshow_pro_managed_sign($claims + array('scope' => 'view', 'exp' => time() + 60));
    if (!$view) {
        return slideshow_pro_managed_error('Zugriff konnte nicht bestätigt werden.', 503);
    }
    $response = slideshow_pro_managed_response(null);
    $response->set_status(303);
    $response->header('Location', add_query_arg('sp_confirm', $view, $claims['aud'] . '/' . rawurlencode($claims['slug']) . '/'));
    $response->header('Referrer-Policy', 'no-referrer');
    return $response;
}
