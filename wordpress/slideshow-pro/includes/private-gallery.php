<?php

if (!defined('ABSPATH')) {
    exit;
}

add_action('template_redirect', 'slideshow_pro_private_gallery_request', 0);

function slideshow_pro_private_gallery_mode($show) {
    $mode = $show['accessMode'] ?? '';
    return !empty($show['mediaGate']) && is_string($show['accessToken'] ?? null) && $show['accessToken'] !== ''
        && in_array($mode, array('token', 'token_email'), true) ? $mode : '';
}

function slideshow_pro_private_gallery_info($slug) {
    $source = slideshow_pro_read_published_show($slug);
    if (!$source || !($mode = slideshow_pro_private_gallery_mode($source[2]))) {
        return null;
    }
    return array(
        'mode' => $mode,
        'origin' => slideshow_pro_download_origin($source[1]),
        'endpoint' => add_query_arg('sp_private_gallery', $slug, home_url('/')),
        'auth' => rest_url('slideshow-pro/v1/auth/request'),
        'download' => !empty($source[2]['downloadsEnabled']),
    );
}

function slideshow_pro_get_private_gallery_token() {
    return slideshow_pro_protected_download_arg($_SERVER, 'HTTP_X_SLIDESHOW_PRO_GALLERY_TOKEN');
}

function slideshow_pro_private_gallery_request() {
    if (!isset($_GET['sp_private_gallery'])) {
        return;
    }
    nocache_headers();
    header('Cache-Control: private, no-store');
    header('Vary: X-Slideshow-Pro-View-Session, X-Slideshow-Pro-Gallery-Token', false);
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Content-Type-Options: nosniff');
    header('Cross-Origin-Resource-Policy: same-origin');
    header('Referrer-Policy: no-referrer');

    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, array('GET', 'HEAD'), true)) {
        status_header(405);
        exit;
    }
    $slug = slideshow_pro_protected_download_arg($_GET, 'sp_private_gallery');
    $source = slideshow_pro_read_published_show($slug);
    if (!$source || !($mode = slideshow_pro_private_gallery_mode($source[2]))) {
        status_header(404);
        exit;
    }
    list($dir, $base, $show) = $source;
    $authorized = $mode === 'token_email'
        ? slideshow_pro_download_view_session_is_valid(slideshow_pro_protected_download_arg($_SERVER, 'HTTP_X_SLIDESHOW_PRO_VIEW_SESSION'), $slug, $show)
        : hash_equals($show['accessToken'], slideshow_pro_get_private_gallery_token());
    if (!$authorized) {
        status_header(401);
        exit;
    }

    $endpoint = add_query_arg('sp_private_gallery', $slug, home_url('/'));
    $image = slideshow_pro_protected_download_arg($_GET, 'media');
    $original = slideshow_pro_protected_download_arg($_GET, 'original');
    if ($image !== '') {
        slideshow_pro_private_gallery_send_image($dir, $show, $image, $method === 'HEAD');
    } elseif ($original !== '') {
        if (!empty($show['downloadsEnabled']) && !slideshow_pro_download_requires_email($show)) {
            $files = slideshow_pro_protected_download_files($dir, $show);
            if (isset($files[$original])) {
                slideshow_pro_stream_protected_download($files[$original], $method === 'HEAD');
            }
        }
    } else {
        $media_url = static function ($relative) use ($endpoint) {
            return add_query_arg('media', hash('sha256', $relative), $endpoint);
        };
        wp_send_json(slideshow_pro_build_gallery($slug, $source, $media_url, $endpoint));
    }
    status_header(404);
    exit;
}

function slideshow_pro_private_gallery_send_image($dir, $show, $key, $head_only) {
    if (!preg_match('/^[a-f0-9]{64}$/D', $key)) {
        return;
    }
    $paths = array($show['watermarkUrl'] ?? '');
    foreach ($show['slides'] as $slide) {
        if (is_array($slide) && ($slide['type'] ?? '') === 'IMAGE') {
            $paths[] = $slide['src'] ?? '';
            $paths[] = $slide['thumb'] ?? '';
        }
    }
    foreach ($paths as $relative) {
        if (!is_string($relative) || $relative === '' || !hash_equals($key, hash('sha256', $relative))) {
            continue;
        }
        $file = slideshow_pro_gallery_file($dir, $relative, 'media');
        $type = $file ? wp_get_image_mime($file) : false;
        if (!in_array($type, array('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'), true)) {
            return;
        }
        header('Content-Type: ' . $type);
        if (!$head_only) {
            readfile($file);
        }
        exit;
    }
}
