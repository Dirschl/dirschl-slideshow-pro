<?php

if (!defined('ABSPATH')) {
    exit;
}

add_action('rest_api_init', 'slideshow_pro_register_rest_routes');

function slideshow_pro_register_rest_routes() {
    register_rest_route('slideshow-pro/v1', '/publish', array(
        'methods' => 'POST',
        'callback' => 'slideshow_pro_rest_publish',
        'permission_callback' => 'slideshow_pro_rest_permission',
    ));

    register_rest_route('slideshow-pro/v1', '/sync', array(
        'methods' => 'POST',
        'callback' => 'slideshow_pro_rest_sync',
        'permission_callback' => 'slideshow_pro_rest_permission',
    ));

    register_rest_route('slideshow-pro/v1', '/manifest', array(
        'methods' => 'GET',
        'callback' => 'slideshow_pro_rest_manifest',
        'permission_callback' => 'slideshow_pro_rest_permission',
    ));

    register_rest_route('slideshow-pro/v1', '/shows', array(
        'methods' => 'GET',
        'callback' => 'slideshow_pro_rest_list_shows',
        'permission_callback' => 'slideshow_pro_rest_permission',
    ));

    // Meta-only: files already live on the show host; WP only stores registry + shortcode.
    register_rest_route('slideshow-pro/v1', '/register', array(
        'methods' => 'POST',
        'callback' => 'slideshow_pro_rest_register',
        'permission_callback' => 'slideshow_pro_rest_permission',
    ));
}

function slideshow_pro_rest_register(WP_REST_Request $request) {
    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    $title = sanitize_text_field((string) $request->get_param('title'));
    if ($slug === '') {
        return new WP_Error('slideshow_pro_bad_slug', 'Gültiger slug fehlt.', array('status' => 400));
    }
    if (function_exists('slideshow_pro_is_managed_slug') && slideshow_pro_is_managed_slug($slug)) {
        return new WP_Error('slideshow_pro_scoped', 'Diese Show erfordert ihre eigene Upload-Berechtigung.', array('status' => 403));
    }

    $folder_url = esc_url_raw((string) $request->get_param('folder_url'));
    if ($folder_url === '') {
        $folder_url = trailingslashit(slideshow_pro_shows_url()) . trailingslashit($slug);
    } else {
        $folder_url = trailingslashit($folder_url);
    }

    $display_title = $title !== '' ? $title : $slug;
    $shortcode_title = slideshow_pro_update_registry($slug, $display_title, $folder_url);
    $shortcode = sprintf(
        '[slideshow_pro slug="%s" hero="yes" title="%s"]',
        $slug,
        esc_attr($shortcode_title)
    );

    return rest_ensure_response(array(
        'ok' => true,
        'slug' => $slug,
        'title' => $shortcode_title,
        'folder_url' => $folder_url,
        'shortcode' => $shortcode,
        'mode' => 'register',
    ));
}

function slideshow_pro_rest_permission(WP_REST_Request $request) {
    $expected = (string) get_option('slideshow_pro_api_key', '');
    if ($expected === '') {
        return new WP_Error('slideshow_pro_no_key', 'API-Schlüssel ist nicht konfiguriert.', array('status' => 403));
    }

    $provided = (string) $request->get_header('X-Slideshow-Pro-Key');
    if (!hash_equals($expected, $provided)) {
        return new WP_Error('slideshow_pro_forbidden', 'Ungültiger API-Schlüssel.', array('status' => 401));
    }

    return true;
}

function slideshow_pro_rest_list_shows() {
    return rest_ensure_response(array(
        'shows' => slideshow_pro_list_published_shows(),
    ));
}

function slideshow_pro_sanitize_slug($value) {
    $slug = sanitize_title((string) $value);
    if ($slug === '' || $slug === '.' || $slug === '..' || strpos($slug, '/') !== false) {
        return '';
    }
    return $slug;
}

function slideshow_pro_sanitize_relative_path($value) {
    $path = str_replace('\\', '/', (string) $value);
    $path = ltrim($path, '/');
    if ($path === '' || strpos($path, '..') !== false || strpos($path, "\0") !== false) {
        return '';
    }
    if (!preg_match('#^[A-Za-z0-9._/-]+$#', $path)) {
        return '';
    }
    return $path;
}

function slideshow_pro_delete_directory($dir) {
    if (!is_dir($dir)) {
        return true;
    }
    $items = scandir($dir);
    if ($items === false) {
        return false;
    }
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . DIRECTORY_SEPARATOR . $item;
        if (is_dir($path)) {
            if (!slideshow_pro_delete_directory($path)) {
                return false;
            }
        } elseif (!unlink($path)) {
            return false;
        }
    }
    return rmdir($dir);
}

function slideshow_pro_move_tree($source, $destination) {
    if (!wp_mkdir_p($destination)) {
        return false;
    }

    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($source, RecursiveDirectoryIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );

    foreach ($iterator as $item) {
        $target = $destination . DIRECTORY_SEPARATOR . $iterator->getSubPathName();
        if ($item->isDir()) {
            if (!wp_mkdir_p($target)) {
                return false;
            }
        } else {
            $parent = dirname($target);
            if (!is_dir($parent) && !wp_mkdir_p($parent)) {
                return false;
            }
            if (!rename($item->getPathname(), $target) && !copy($item->getPathname(), $target)) {
                return false;
            }
        }
    }

    return true;
}

function slideshow_pro_copy_tree_into($source, $destination) {
    if (!wp_mkdir_p($destination)) {
        return false;
    }

    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($source, RecursiveDirectoryIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );

    foreach ($iterator as $item) {
        $relative = $iterator->getSubPathName();
        if (str_replace(DIRECTORY_SEPARATOR, '/', $relative) === 'download/.htaccess') {
            continue;
        }
        $target = $destination . DIRECTORY_SEPARATOR . $relative;
        if ($item->isDir()) {
            if (!wp_mkdir_p($target)) {
                return false;
            }
            continue;
        }
        $parent = dirname($target);
        if (!is_dir($parent) && !wp_mkdir_p($parent)) {
            return false;
        }
        if (!copy($item->getPathname(), $target)) {
            return false;
        }
    }

    return true;
}

function slideshow_pro_show_dir($slug) {
    return trailingslashit(slideshow_pro_shows_dir()) . $slug;
}

function slideshow_pro_read_manifest($slug) {
    $path = trailingslashit(slideshow_pro_show_dir($slug)) . 'manifest.json';
    if (!is_file($path)) {
        return null;
    }
    $raw = file_get_contents($path);
    if ($raw === false || $raw === '') {
        return null;
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : null;
}

function slideshow_pro_update_registry($slug, $title, $folder_url) {
    $shortcode_title = $title !== '' ? $title : $slug;
    $registry = get_option('slideshow_pro_published_shows', array());
    if (!is_array($registry)) {
        $registry = array();
    }
    $registry[$slug] = array(
        'slug' => $slug,
        'title' => $shortcode_title,
        'folder_url' => $folder_url,
        'updated_at' => gmdate('c'),
    );
    update_option('slideshow_pro_published_shows', $registry, false);
    do_action('slideshow_pro_gallery_published', $slug);
    return $shortcode_title;
}

function slideshow_pro_response_for_show($slug, $title) {
    $folder_url = trailingslashit(slideshow_pro_shows_url()) . trailingslashit($slug);
    $shortcode_title = slideshow_pro_update_registry($slug, $title, $folder_url);
    $shortcode = sprintf(
        '[slideshow_pro slug="%s" hero="yes" title="%s"]',
        $slug,
        esc_attr($shortcode_title)
    );

    return array(
        'ok' => true,
        'slug' => $slug,
        'title' => $shortcode_title,
        'folder_url' => $folder_url,
        'shortcode' => $shortcode,
    );
}

function slideshow_pro_extract_uploaded_zip(WP_REST_Request $request) {
    $files = $request->get_file_params();
    if (empty($files['file']) || empty($files['file']['tmp_name'])) {
        return new WP_Error('slideshow_pro_no_file', 'ZIP-Datei fehlt.', array('status' => 400));
    }

    $file = $files['file'];
    if (!empty($file['error'])) {
        return new WP_Error('slideshow_pro_upload_error', 'Upload fehlgeschlagen.', array('status' => 400));
    }

    $name = isset($file['name']) ? (string) $file['name'] : '';
    if (!preg_match('/\.zip$/i', $name)) {
        return new WP_Error('slideshow_pro_not_zip', 'Nur ZIP-Dateien sind erlaubt.', array('status' => 400));
    }

    if (!function_exists('unzip_file')) {
        require_once ABSPATH . 'wp-admin/includes/file.php';
    }

    WP_Filesystem();

    $uploads = wp_upload_dir();
    if (!empty($uploads['error'])) {
        return new WP_Error('slideshow_pro_uploads', $uploads['error'], array('status' => 500));
    }

    $temp_base = realpath(sys_get_temp_dir());
    $public_roots = array_filter(array_map('realpath', array(
        ABSPATH, $uploads['basedir'], $_SERVER['DOCUMENT_ROOT'] ?? ABSPATH
    )));
    if (!$temp_base) {
        return new WP_Error('slideshow_pro_temp', 'Privates temporäres Verzeichnis fehlt.', array('status' => 500));
    }
    foreach ($public_roots as $public_root) {
        if (strpos(trailingslashit($temp_base), trailingslashit($public_root)) === 0) {
            return new WP_Error('slideshow_pro_temp', 'PHP-Temp-Verzeichnis muss außerhalb des Webroots liegen.', array('status' => 500));
        }
    }

    $temp_root = trailingslashit($temp_base) . 'slideshow-pro-' . bin2hex(random_bytes(16));
    if (!mkdir($temp_root, 0700)) {
        return new WP_Error('slideshow_pro_temp', 'Temporärer Ordner konnte nicht erstellt werden.', array('status' => 500));
    }

    $zip_path = trailingslashit($temp_root) . 'upload.zip';
    if (!move_uploaded_file($file['tmp_name'], $zip_path) && !rename($file['tmp_name'], $zip_path) && !copy($file['tmp_name'], $zip_path)) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_move', 'ZIP konnte nicht gespeichert werden.', array('status' => 500));
    }

    $extract_to = trailingslashit($temp_root) . 'extract';
    wp_mkdir_p($extract_to);
    $unzipped = unzip_file($zip_path, $extract_to);
    if (is_wp_error($unzipped)) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_unzip', $unzipped->get_error_message(), array('status' => 500));
    }

    return array(
        'temp_root' => $temp_root,
        'extract_to' => $extract_to,
    );
}

function slideshow_pro_find_bundle_root($extract_to) {
    if (file_exists(trailingslashit($extract_to) . 'index.html') || file_exists(trailingslashit($extract_to) . 'manifest.json')) {
        return $extract_to;
    }

    $entries = scandir($extract_to);
    if (!$entries) {
        return '';
    }

    // Full ZIP sometimes wraps the show in a single folder that contains index.html.
    $bundle_candidates = array();
    foreach ($entries as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $candidate = trailingslashit($extract_to) . $entry;
        if (is_dir($candidate) && (
            file_exists(trailingslashit($candidate) . 'index.html') ||
            file_exists(trailingslashit($candidate) . 'manifest.json')
        )) {
            $bundle_candidates[] = $candidate;
        }
    }
    if (count($bundle_candidates) === 1) {
        return $bundle_candidates[0];
    }

    // Delta ZIP already uses relative paths (media/…, download/…).
    // Do NOT descend into media/ or download/ — that would flatten files into the show root.
    return $extract_to;
}

function slideshow_pro_rest_manifest(WP_REST_Request $request) {
    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    if ($slug === '') {
        return new WP_Error('slideshow_pro_bad_slug', 'Gültiger slug fehlt.', array('status' => 400));
    }

    $target_dir = slideshow_pro_show_dir($slug);
    if (!is_dir($target_dir)) {
        return rest_ensure_response(array(
            'exists' => false,
            'slug' => $slug,
            'manifest' => null,
        ));
    }

    $manifest = slideshow_pro_read_manifest($slug);
    return rest_ensure_response(array(
        'exists' => true,
        'slug' => $slug,
        'manifest' => $manifest,
        'folder_url' => trailingslashit(slideshow_pro_shows_url()) . trailingslashit($slug),
    ));
}

function slideshow_pro_write_download_rules($dir, $rules) {
    if (!wp_mkdir_p($dir)) {
        return false;
    }
    $staged = tempnam($dir, '.sp-access-');
    if ($staged === false) {
        return false;
    }
    $ok = file_put_contents($staged, $rules) === strlen($rules)
        && chmod($staged, 0644) && rename($staged, $dir . '/.htaccess');
    if (!$ok) {
        @unlink($staged);
    }
    return $ok;
}

function slideshow_pro_validate_static_bundle($source, $target = null) {
    $incoming_path = $source . '/show.json';
    $show = (is_file($incoming_path) || !$target)
        ? slideshow_pro_gallery_read_json(realpath($source) ?: $source, 'show.json')
        : slideshow_pro_gallery_read_json(realpath($target) ?: $target, 'show.json');
    if (!is_array($show) || ($show['accessMode'] ?? '') !== 'public' ||
        ($show['publicEnabled'] ?? null) !== true || !empty($show['mediaGate']) ||
        !empty($show['accessToken']) || slideshow_pro_download_requires_email($show)) {
        return new WP_Error('slideshow_pro_private_upload_disabled', 'Statischer Upload ist nur für öffentliche Shows möglich.', array('status' => 409));
    }

    $original_dir = $source . '/download';
    if (empty($show['downloadsEnabled']) && is_dir($original_dir)) {
        $items = array_diff(scandir($original_dir) ?: array(), array('.', '..', '.htaccess'));
        if ($items) {
            return new WP_Error('slideshow_pro_downloads_disabled', 'Original-Downloads sind deaktiviert.', array('status' => 409));
        }
    }
    return true;
}

function slideshow_pro_prepare_download_rules($source, $target = null) {
    $incoming = slideshow_pro_gallery_read_json(realpath($source) ?: $source, 'show.json');
    $show = $incoming;
    if (!$show && $target) {
        $show = slideshow_pro_gallery_read_json(realpath($target) ?: $target, 'show.json');
    }
    if ($show && slideshow_pro_download_requires_email($show)) {
        $rules = "Options -Indexes\nRequire all denied\n";
        $dirs = $target ? array($source, $target) : array($source);
        foreach ($dirs as $dir) {
            if (!slideshow_pro_write_download_rules($dir . '/download', $rules)) {
                return new WP_Error('slideshow_pro_download_guard', 'Die Originale konnten nicht geschützt werden.', array('status' => 500));
            }
        }
        return true;
    }
    return $show && empty($show['downloadsEnabled']);
}

function slideshow_pro_rest_sync(WP_REST_Request $request) {
    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    $title = sanitize_text_field((string) $request->get_param('title'));
    if ($slug === '') {
        return new WP_Error('slideshow_pro_bad_slug', 'Gültiger slug fehlt.', array('status' => 400));
    }
    if ($slug === '_sp' || get_option('slideshow_pro_managed_active')) {
        return new WP_Error('slideshow_pro_scoped', 'Für diese Installation erfolgt der Dateiupload über den gekoppelten Show-Host.', array('status' => 403));
    }

    $manifest_raw = (string) $request->get_param('manifest');
    $manifest = json_decode($manifest_raw, true);
    if (!is_array($manifest) || empty($manifest['files']) || !is_array($manifest['files'])) {
        return new WP_Error('slideshow_pro_bad_manifest', 'Gültiges Manifest fehlt.', array('status' => 400));
    }

    $delete_raw = (string) $request->get_param('delete');
    $delete_paths = json_decode($delete_raw !== '' ? $delete_raw : '[]', true);
    if (!is_array($delete_paths)) {
        $delete_paths = array();
    }

    $extracted = slideshow_pro_extract_uploaded_zip($request);
    if (is_wp_error($extracted)) {
        return $extracted;
    }

    $temp_root = $extracted['temp_root'];
    $source_dir = slideshow_pro_find_bundle_root($extracted['extract_to']);
    if ($source_dir === '') {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_bundle', 'ZIP enthält keine Dateien.', array('status' => 400));
    }

    $target_root = slideshow_pro_shows_dir();
    if (!wp_mkdir_p($target_root)) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_target', 'Zielordner konnte nicht erstellt werden.', array('status' => 500));
    }

    $target_dir = slideshow_pro_show_dir($slug);
    $allowed = slideshow_pro_validate_static_bundle($source_dir, $target_dir);
    if (is_wp_error($allowed)) {
        slideshow_pro_delete_directory($temp_root);
        return $allowed;
    }
    if (!is_dir($target_dir) && !wp_mkdir_p($target_dir)) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_target', 'Show-Ordner konnte nicht erstellt werden.', array('status' => 500));
    }

    $preserve_download_rules = slideshow_pro_prepare_download_rules($source_dir, $target_dir);
    if (is_wp_error($preserve_download_rules)) {
        slideshow_pro_delete_directory($temp_root);
        return $preserve_download_rules;
    }

    $deleted = 0;
    foreach ($delete_paths as $relative) {
        $safe = slideshow_pro_sanitize_relative_path($relative);
        if ($safe === '' || ($preserve_download_rules && $safe === 'download/.htaccess')) {
            continue;
        }
        $absolute = trailingslashit($target_dir) . str_replace('/', DIRECTORY_SEPARATOR, $safe);
        $real_target = realpath($target_dir);
        $real_parent = realpath(dirname($absolute));
        if ($real_target === false || $real_parent === false || strpos($real_parent, $real_target) !== 0) {
            continue;
        }
        if (is_file($absolute) && unlink($absolute)) {
            $deleted++;
        }
    }

    if (!slideshow_pro_copy_tree_into($source_dir, $target_dir)) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_sync_copy', 'Geänderte Dateien konnten nicht geschrieben werden.', array('status' => 500));
    }

    $download_rules = $source_dir . '/download/.htaccess';
    if (is_file($download_rules)) {
        $rules = file_get_contents($download_rules);
        if (!is_string($rules) || !slideshow_pro_write_download_rules($target_dir . '/download', $rules)) {
            slideshow_pro_delete_directory($temp_root);
            return new WP_Error('slideshow_pro_download_guard', 'Download-Regeln konnten nicht geschrieben werden.', array('status' => 500));
        }
    }

    $manifest_path = trailingslashit($target_dir) . 'manifest.json';
    $written = file_put_contents($manifest_path, wp_json_encode($manifest));
    if ($written === false) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_manifest_write', 'Manifest konnte nicht gespeichert werden.', array('status' => 500));
    }

    slideshow_pro_delete_directory($temp_root);

    $response = slideshow_pro_response_for_show($slug, $title);
    $response['mode'] = 'sync';
    $response['deleted'] = $deleted;
    $response['uploaded'] = is_array($manifest['files']) ? count($manifest['files']) : 0;

    return rest_ensure_response($response);
}

function slideshow_pro_rest_publish(WP_REST_Request $request) {
    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    $title = sanitize_text_field((string) $request->get_param('title'));
    if ($slug === '') {
        return new WP_Error('slideshow_pro_bad_slug', 'Gültiger slug fehlt.', array('status' => 400));
    }
    if ($slug === '_sp' || get_option('slideshow_pro_managed_active')) {
        return new WP_Error('slideshow_pro_scoped', 'Für diese Installation erfolgt der Dateiupload über den gekoppelten Show-Host.', array('status' => 403));
    }

    $extracted = slideshow_pro_extract_uploaded_zip($request);
    if (is_wp_error($extracted)) {
        return $extracted;
    }

    $temp_root = $extracted['temp_root'];
    $source_dir = slideshow_pro_find_bundle_root($extracted['extract_to']);
    if ($source_dir === '' || !file_exists(trailingslashit($source_dir) . 'index.html')) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_bundle', 'ZIP enthält keinen gültigen Show-Ordner (index.html fehlt).', array('status' => 400));
    }

    $allowed = slideshow_pro_validate_static_bundle($source_dir);
    if (is_wp_error($allowed)) {
        slideshow_pro_delete_directory($temp_root);
        return $allowed;
    }

    $target_root = slideshow_pro_shows_dir();
    if (!wp_mkdir_p($target_root)) {
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_target', 'Zielordner konnte nicht erstellt werden.', array('status' => 500));
    }

    $protected = slideshow_pro_prepare_download_rules($source_dir);
    if (is_wp_error($protected)) {
        slideshow_pro_delete_directory($temp_root);
        return $protected;
    }

    $target_dir = slideshow_pro_show_dir($slug);
    $staging_dir = trailingslashit($target_root) . $slug . '-staging-' . wp_generate_password(6, false, false);

    if (!slideshow_pro_move_tree($source_dir, $staging_dir)) {
        slideshow_pro_delete_directory($staging_dir);
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_stage', 'Show konnte nicht vorbereitet werden.', array('status' => 500));
    }

    if (is_dir($target_dir) && !slideshow_pro_delete_directory($target_dir)) {
        slideshow_pro_delete_directory($staging_dir);
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_replace', 'Alte Show konnte nicht ersetzt werden.', array('status' => 500));
    }

    if (!rename($staging_dir, $target_dir)) {
        slideshow_pro_delete_directory($staging_dir);
        slideshow_pro_delete_directory($temp_root);
        return new WP_Error('slideshow_pro_rename', 'Show konnte nicht aktiviert werden.', array('status' => 500));
    }

    slideshow_pro_delete_directory($temp_root);

    $response = slideshow_pro_response_for_show($slug, $title);
    $response['mode'] = 'full';
    return rest_ensure_response($response);
}
