<?php
/**
 * Deprecated single-file plugin.
 *
 * Install instead the folder plugin:
 * wordpress/slideshow-pro/
 *
 * Plugin Name: Slideshow Pro Embed Shortcode (Legacy)
 * Description: Veraltet – bitte das Plugin-Verzeichnis „slideshow-pro“ installieren.
 * Version: 1.9.0
 */

if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_notices', function () {
    if (!current_user_can('activate_plugins')) {
        return;
    }
    echo '<div class="notice notice-warning"><p><strong>Slideshow Pro:</strong> Bitte das Plugin-Verzeichnis <code>slideshow-pro</code> installieren und dieses Legacy-Plugin deaktivieren. Die Publish-API steckt nur im neuen Plugin.</p></div>';
});

if (!function_exists('slideshow_pro_shows_dir')) {
    function slideshow_pro_shows_dir() {
        $uploads = wp_upload_dir();
        return trailingslashit($uploads['basedir']) . 'slideshow-pro';
    }
}

if (!function_exists('slideshow_pro_shows_url')) {
    function slideshow_pro_shows_url() {
        $uploads = wp_upload_dir();
        return trailingslashit($uploads['baseurl']) . 'slideshow-pro';
    }
}

if (!shortcode_exists('slideshow_pro')) {
    require_once __DIR__ . '/slideshow-pro/includes/shortcode.php';
}
