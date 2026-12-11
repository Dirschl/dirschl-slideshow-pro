<?php

if (!defined('ABSPATH')) {
    exit;
}

add_action('rest_api_init', 'slideshow_pro_register_gallery_download');

/**
 * Resolve an exported path inside the expected show directory.
 */
function slideshow_pro_gallery_file($dir, $relative, $prefix) {
    if (!is_string($relative)
        || !preg_match('#^' . $prefix . '/[A-Za-z0-9._-]+$#D', $relative)
        || substr($relative, -2) === '/.'
        || substr($relative, -3) === '/..') {
        return false;
    }

    $path = realpath($dir . '/' . $relative);
    if (!$path || strpos($path, $dir . '/' . $prefix . '/') !== 0 || !is_file($path)) {
        return false;
    }

    return $path;
}

function slideshow_pro_gallery_read_json($dir, $file) {
    $path = realpath($dir . '/' . $file);
    if (!$path || dirname($path) !== $dir || !is_file($path)) {
        return null;
    }

    $raw = @file_get_contents($path, false, null, 0, 8 * 1024 * 1024 + 1);
    if ($raw === false || strlen($raw) > 8 * 1024 * 1024) {
        return null;
    }

    $data = json_decode($raw, true);
    return is_array($data) ? $data : null;
}

/**
 * Read a show from the configured, WordPress-readable show directory.
 */
function slideshow_pro_read_published_show($slug) {
    if (!is_string($slug) || !preg_match('/^[a-z0-9][a-z0-9-]{0,190}$/D', $slug)) {
        return null;
    }

    $root = realpath(slideshow_pro_shows_dir());
    $dir = $root ? realpath($root . '/' . $slug) : false;
    if (!$dir || dirname($dir) !== $root || basename($dir) !== $slug) {
        return null;
    }

    $show = slideshow_pro_gallery_read_json($dir, 'show.json');
    if (!$show || ($show['slug'] ?? null) !== $slug
        || empty($show['slides']) || !is_array($show['slides'])) {
        return null;
    }

    $base = esc_url_raw(trailingslashit(slideshow_pro_shows_url()) . rawurlencode($slug) . '/');
    $url = wp_parse_url($base);
    if (empty($url['host']) || !in_array($url['scheme'] ?? '', array('http', 'https'), true)
        || isset($url['user']) || isset($url['query']) || isset($url['fragment'])) {
        return null;
    }

    return array($dir, $base, $show);
}

function slideshow_pro_show_is_public($show) {
    return ($show['publicEnabled'] ?? null) === true && ($show['accessMode'] ?? 'public') === 'public'
        && empty($show['mediaGate']) && empty($show['accessToken']);
}

function slideshow_pro_gallery_open($slug) {
    $source = slideshow_pro_read_published_show($slug);
    return $source && slideshow_pro_show_is_public($source[2]) ? $source : null;
}

function slideshow_pro_gallery_original($dir, $show, $slide) {
    $relative = $slide['original'] ?? '';
    return ($show['downloadsEnabled'] ?? null) === true
        && !slideshow_pro_download_requires_email($show)
        && slideshow_pro_gallery_file($dir, $relative, 'download') ? $relative : '';
}

/**
 * Public image metadata for WordPress consumers, cached only within this request.
 */
function slideshow_pro_public_gallery($slug) {
    static $galleries = array();

    if (!is_string($slug)) {
        return null;
    }
    if (array_key_exists($slug, $galleries)) {
        return $galleries[$slug];
    }

    $source = slideshow_pro_gallery_open($slug);
    if (!$source) {
        return $galleries[$slug] = null;
    }
    return $galleries[$slug] = slideshow_pro_build_gallery($slug, $source);
}

function slideshow_pro_build_gallery($slug, $source, $image_url = null, $private_endpoint = '') {
    list($dir, $base, $show) = $source;
    $image_url = $image_url ?: static function ($relative) use ($base) { return $base . $relative; };
    $private_originals = $private_endpoint !== '' && !slideshow_pro_download_requires_email($show)
        && !empty($show['downloadsEnabled']) ? slideshow_pro_protected_download_files($dir, $show) : array();

    $manifest = slideshow_pro_gallery_read_json($dir, 'gallery.json');
    $dimensions = array();
    if (($manifest['version'] ?? null) === 1 && ($manifest['slug'] ?? null) === $slug
        && is_array($manifest['images'] ?? null)) {
        foreach ($manifest['images'] as $entry) {
            if (is_array($entry) && is_string($entry['src'] ?? null)
                && is_int($entry['width'] ?? null) && is_int($entry['height'] ?? null)
                && $entry['width'] > 0 && $entry['height'] > 0) {
                $dimensions[$entry['src']] = array($entry['width'], $entry['height']);
            }
        }
    }

    $verified_download = slideshow_pro_download_requires_email($show)
        && slideshow_pro_protected_download_directory($dir);
    $images = array();
    foreach ($show['slides'] as $slide) {
        if (!is_array($slide) || ($slide['type'] ?? null) !== 'IMAGE') {
            continue;
        }
        $relative = $slide['src'] ?? '';
        $path = slideshow_pro_gallery_file($dir, $relative, 'media');
        if (!$path) {
            continue;
        }
        $size = $dimensions[$relative] ?? wp_getimagesize($path);
        if (empty($size[0]) || empty($size[1])) {
            continue;
        }

        $preview = slideshow_pro_gallery_file($dir, $slide['thumb'] ?? '', 'media')
            ? $slide['thumb'] : $relative;
        $original = slideshow_pro_gallery_original($dir, $show, $slide);
        $caption = sanitize_text_field(is_string($slide['subtitle'] ?? null) ? $slide['subtitle'] : '');
        $alt = sanitize_text_field(is_string($slide['alt'] ?? null) ? $slide['alt'] : '');
        $key = substr(hash('sha256', $relative), 0, 24);
        $download = '';
        $original_entry = null;
        if ($private_endpoint !== '' && isset($private_originals[basename($relative)])) {
            $file = $private_originals[basename($relative)];
            $original_entry = array(
                'url' => add_query_arg('original', basename($relative), $private_endpoint),
                'name' => $file['name'],
                'size' => $file['size'],
            );
        } elseif ($original !== '' && $private_endpoint === '') {
            $download = add_query_arg(array('slug' => $slug, 'image' => $key), rest_url('slideshow-pro/v1/gallery/download'));
        } elseif ($verified_download && slideshow_pro_gallery_file($dir, $slide['original'] ?? '', 'download')) {
            $download = slideshow_pro_protected_download_url($slug, basename($relative));
        }

        $images[] = array(
            'key' => $key,
            'src' => $image_url($relative),
            'thumb' => $image_url($preview),
            'width' => (int) $size[0],
            'height' => (int) $size[1],
            'caption' => $caption,
            'alt' => $alt !== '' ? $alt : $caption,
            'download' => $download,
        );
        if ($private_endpoint !== '') {
            $images[count($images) - 1]['download_key'] = $download !== '' ? basename($relative) : '';
            $images[count($images) - 1]['original'] = $original_entry;
        }
    }

    $watermark = array();
    $watermark_path = slideshow_pro_gallery_file($dir, $show['watermarkUrl'] ?? '', 'media');
    if ($watermark_path) {
        $size = wp_getimagesize($watermark_path);
        $watermark = array(
            'src' => $image_url($show['watermarkUrl']),
            'x' => min(1, max(0, (float) ($show['watermarkX'] ?? 0.85))),
            'y' => min(1, max(0, (float) ($show['watermarkY'] ?? 0.85))),
            'scale' => min(1, max(0.01, (float) ($show['watermarkScale'] ?? 0.18))),
            'ratio' => !empty($size[0]) && !empty($size[1]) ? (int) $size[0] . ' / ' . (int) $size[1] : '1',
        );
    }

    return array(
        'images' => $images,
        'watermark' => $watermark,
        'indexable' => $private_endpoint === '' && !empty($show['seoIndex']),
    );
}

function slideshow_pro_register_gallery_download() {
    register_rest_route('slideshow-pro/v1', '/gallery/download', array(
        'methods' => 'GET',
        'permission_callback' => '__return_true',
        'callback' => 'slideshow_pro_gallery_download',
    ));
}

function slideshow_pro_gallery_download(WP_REST_Request $request) {
    $slug = $request->get_param('slug');
    $key = $request->get_param('image');
    if (is_string($key) && preg_match('/^[a-f0-9]{24}$/D', $key)) {
        $source = slideshow_pro_gallery_open($slug);
        if ($source) {
            list($dir, $base, $show) = $source;
            foreach ($show['slides'] as $slide) {
                if (!is_array($slide) || ($slide['type'] ?? null) !== 'IMAGE'
                    || !is_string($slide['src'] ?? null)
                    || substr(hash('sha256', $slide['src']), 0, 24) !== $key
                    || !slideshow_pro_gallery_file($dir, $slide['src'], 'media')) {
                    continue;
                }

                $original = slideshow_pro_gallery_original($dir, $show, $slide);
                if ($original !== '') {
                    return new WP_REST_Response(null, 302, array(
                        'Location' => $base . $original,
                        'Cache-Control' => 'no-store',
                    ));
                }
            }
        }
    }

    return new WP_REST_Response(null, 404, array('Cache-Control' => 'no-store'));
}
