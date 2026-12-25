<?php

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Analytics foundation: events live on the customer WordPress site.
 * The desktop app reads them with the publish API key (no WP login).
 */

add_action('rest_api_init', 'slideshow_pro_register_analytics_routes');

function slideshow_pro_register_analytics_routes() {
    register_rest_route('slideshow-pro/v1', '/analytics', array(
        'methods' => 'GET',
        'callback' => 'slideshow_pro_rest_analytics_list',
        'permission_callback' => 'slideshow_pro_rest_permission',
    ));

    register_rest_route('slideshow-pro/v1', '/analytics/event', array(
        'methods' => 'POST',
        'callback' => 'slideshow_pro_rest_analytics_event',
        'permission_callback' => '__return_true',
    ));
}

function slideshow_pro_analytics_table() {
    global $wpdb;
    return $wpdb->prefix . 'slideshow_pro_events';
}

function slideshow_pro_ensure_analytics_table() {
    global $wpdb;
    $table = slideshow_pro_analytics_table();
    $charset = $wpdb->get_charset_collate();
    $sql = "CREATE TABLE IF NOT EXISTS {$table} (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        show_slug VARCHAR(191) NOT NULL,
        event_type VARCHAR(64) NOT NULL,
        email VARCHAR(191) NULL,
        detail TEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY show_slug_created (show_slug, created_at),
        KEY event_type (event_type)
    ) {$charset};";
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    dbDelta($sql);
}

function slideshow_pro_rest_analytics_event(WP_REST_Request $request) {
    if ($request->get_param('schema') === 1) {
        return slideshow_pro_store_player_event($request);
    }
    slideshow_pro_ensure_analytics_table();

    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    $event_type = sanitize_key((string) $request->get_param('event_type'));
    if ($slug === '' || $event_type === '') {
        return new WP_Error('slideshow_pro_bad_event', 'slug und event_type sind erforderlich.', array('status' => 400));
    }

    $allowed = array('show_open', 'download', 'gallery_open', 'share');
    if (!in_array($event_type, $allowed, true)) {
        return new WP_Error('slideshow_pro_bad_type', 'Ungültiger event_type.', array('status' => 400));
    }

    // Optional light gate: when the published show uses a token, require matching access.
    $access = sanitize_text_field((string) $request->get_param('access'));
    $show_json = slideshow_pro_show_dir($slug) . '/show.json';
    if (file_exists($show_json)) {
        $raw = file_get_contents($show_json);
        $config = is_string($raw) ? json_decode($raw, true) : null;
        if (is_array($config) && !empty($config['mediaGate']) && !empty($config['accessToken'])) {
            if (!hash_equals((string) $config['accessToken'], $access)) {
                return new WP_Error('slideshow_pro_forbidden', 'Access denied.', array('status' => 403));
            }
        }
    }

    $email = sanitize_email((string) $request->get_param('email'));
    if ($email && !is_email($email)) {
        $email = '';
    }
    $detail = sanitize_text_field((string) $request->get_param('detail'));

    global $wpdb;
    $wpdb->insert(
        slideshow_pro_analytics_table(),
        array(
            'show_slug' => $slug,
            'event_type' => $event_type,
            'email' => $email !== '' ? $email : null,
            'detail' => $detail !== '' ? $detail : null,
            'created_at' => current_time('mysql'),
        ),
        array('%s', '%s', '%s', '%s', '%s')
    );

    return rest_ensure_response(array(
        'ok' => true,
        'id' => (int) $wpdb->insert_id,
    ));
}

/**
 * Modern embeds send only allowlisted event types and optional aggregate values.
 */
function slideshow_pro_store_player_event(WP_REST_Request $request) {
    $payload = $request->get_json_params();
    if (!is_array($payload) || array_diff(array_keys($payload), array('schema', 'slug', 'event_type', 'value'))) {
        return new WP_Error('slideshow_pro_bad_event', 'Ungueltige Player-Daten.', array('status' => 400));
    }

    $types = array('show_open', 'gallery_open', 'playback_start', 'playback_complete', 'playback_exit',
        'viewed_images', 'viewed_videos', 'share', 'fullscreen', 'download_click', 'files_transferred');
    $type = $payload['event_type'] ?? '';
    $slug = $payload['slug'] ?? '';
    $value = $payload['value'] ?? null;
    $numeric = in_array($type, array('viewed_images', 'viewed_videos', 'files_transferred'), true);
    if (!is_string($slug) || !preg_match('/^[a-z0-9][a-z0-9-]{0,190}$/D', $slug)
        || !in_array($type, $types, true)
        || ($numeric ? !is_int($value) || $value < 1 || $value > 10000 : $value !== null)) {
        return new WP_Error('slideshow_pro_bad_event', 'Ungueltige Player-Daten.', array('status' => 400));
    }

    $site = wp_parse_url(home_url('/'));
    $origin = $site['scheme'] . '://' . $site['host'] . (isset($site['port']) ? ':' . $site['port'] : '');
    if ($request->get_header('origin') !== $origin) {
        return new WP_Error('slideshow_pro_forbidden', 'Ungültige Herkunft.', array('status' => 403));
    }
    $registry = get_option('slideshow_pro_published_shows', array());
    if (!isset($registry[$slug]) && !is_file(slideshow_pro_show_dir($slug) . '/index.html')) {
        return new WP_Error('slideshow_pro_bad_slug', 'Show nicht verfügbar.', array('status' => 404));
    }

    global $wpdb;
    $inserted = $wpdb->insert(slideshow_pro_analytics_table(), array(
        'show_slug' => $slug,
        'event_type' => $type,
        'email' => null,
        'detail' => $numeric ? (string) $value : null,
        'created_at' => current_time('mysql'),
    ), array('%s', '%s', '%s', '%s', '%s'));
    if ($inserted === false) {
        return new WP_Error('slideshow_pro_write_failed', 'Ereignis konnte nicht gespeichert werden.', array('status' => 503));
    }
    return rest_ensure_response(array('ok' => true));
}

function slideshow_pro_rest_analytics_list(WP_REST_Request $request) {
    slideshow_pro_ensure_analytics_table();

    $slug = slideshow_pro_sanitize_slug($request->get_param('slug'));
    if ($slug === '') {
        return new WP_Error('slideshow_pro_bad_slug', 'Gültiger slug fehlt.', array('status' => 400));
    }

    $limit = (int) $request->get_param('limit');
    if ($limit <= 0 || $limit > 500) {
        $limit = 100;
    }

    $payload = slideshow_pro_analytics_for_slug($slug, $limit);
    return rest_ensure_response($payload);
}

/**
 * @return array{slug:string,counts:array<string,int>,events:array<int,array<string,mixed>>,total:int,last_at:?string}
 */
function slideshow_pro_analytics_for_slug($slug, $limit = 50) {
    global $wpdb;
    $table = slideshow_pro_analytics_table();
    $slug = slideshow_pro_sanitize_slug($slug);
    $limit = max(1, min(500, (int) $limit));

    $rows = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT id, show_slug, event_type, email, detail, created_at
             FROM {$table}
             WHERE show_slug = %s
             ORDER BY created_at DESC, id DESC
             LIMIT %d",
            $slug,
            $limit
        ),
        ARRAY_A
    );

    $summary = $wpdb->get_results(
        $wpdb->prepare(
            "SELECT event_type, COUNT(*) AS total, SUM(
                 CASE WHEN event_type IN ('viewed_images', 'viewed_videos', 'files_transferred') THEN CAST(detail AS UNSIGNED)
                 ELSE 0 END
             ) AS units
             FROM {$table}
             WHERE show_slug = %s
             GROUP BY event_type",
            $slug
        ),
        ARRAY_A
    );

    $counts = array();
    $total = 0;
    if (is_array($summary)) {
        foreach ($summary as $row) {
            $n = (int) $row['total'];
            $type = (string) $row['event_type'];
            $counts[$type] = in_array($type, array('viewed_images', 'viewed_videos', 'files_transferred'), true) ? (int) $row['units'] : $n;
            $total += $n;
        }
    }

    $last_at = $wpdb->get_var(
        $wpdb->prepare(
            "SELECT MAX(created_at) FROM {$table} WHERE show_slug = %s",
            $slug
        )
    );

    return array(
        'slug' => $slug,
        'counts' => $counts,
        'events' => is_array($rows) ? $rows : array(),
        'total' => $total,
        'last_at' => $last_at ? (string) $last_at : null,
    );
}

/**
 * Aggregate analytics for all known show slugs (folder + events table).
 *
 * @return array<int,array{slug:string,counts:array<string,int>,total:int,last_at:?string}>
 */
function slideshow_pro_analytics_all_shows($event_limit_per_show = 0) {
    slideshow_pro_ensure_analytics_table();
    global $wpdb;
    $table = slideshow_pro_analytics_table();

    $slugs = array();
    foreach (slideshow_pro_list_published_shows() as $show) {
        if (!empty($show['slug'])) {
            $slugs[(string) $show['slug']] = true;
        }
    }

    $event_slugs = $wpdb->get_col("SELECT DISTINCT show_slug FROM {$table} ORDER BY show_slug ASC");
    if (is_array($event_slugs)) {
        foreach ($event_slugs as $slug) {
            $clean = slideshow_pro_sanitize_slug($slug);
            if ($clean !== '') {
                $slugs[$clean] = true;
            }
        }
    }

    $out = array();
    foreach (array_keys($slugs) as $slug) {
        $data = slideshow_pro_analytics_for_slug($slug, $event_limit_per_show > 0 ? $event_limit_per_show : 1);
        $out[] = array(
            'slug' => $slug,
            'counts' => $data['counts'],
            'total' => $data['total'],
            'last_at' => $data['last_at'],
            'events' => $event_limit_per_show > 0 ? $data['events'] : array(),
        );
    }

    usort($out, function ($a, $b) {
        $ta = $a['last_at'] ?? '';
        $tb = $b['last_at'] ?? '';
        if ($ta === $tb) {
            return strcmp((string) $a['slug'], (string) $b['slug']);
        }
        return strcmp((string) $tb, (string) $ta);
    });

    return $out;
}
