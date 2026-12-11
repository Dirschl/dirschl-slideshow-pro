<?php
/**
 * Plugin Name: DIRSCHL Slideshow
 * Description: Play photo slideshows from Happy Files, Real Media Library, or shows published with the Slideshow Pro desktop app.
 * Version: 2.7.3
 * Author: DIRSCHL.com GmbH
 * License: GPL-3.0
 * License URI: https://www.gnu.org/licenses/gpl-3.0.html
 * Text Domain: dirschl-slideshow
 * Domain Path: /languages
 * Update URI: https://dirschl.com/wordpress/plugins/updates/dirschl-slideshow
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) {
    exit;
}

define('DIRSCHL_SLIDESHOW_VERSION', '2.7.3');
define('DIRSCHL_SLIDESHOW_LEGACY_PLUGIN', 'slideshow-pro/slideshow-pro.php');

// Load after the old plugin during activation. It can still be active while WordPress validates this file.
if (did_action('plugins_loaded')) {
    dirschl_slideshow_boot();
} else {
    add_action('plugins_loaded', 'dirschl_slideshow_boot', 0);
}
register_activation_hook(__FILE__, 'dirschl_slideshow_activate');

function dirschl_slideshow_boot() {
    if (defined('SLIDESHOW_PRO_VERSION')) {
        return;
    }

    // Existing integrations use these identifiers. The WordPress plugin now has its own distribution name.
    define('SLIDESHOW_PRO_VERSION', DIRSCHL_SLIDESHOW_VERSION);
    define('SLIDESHOW_PRO_PLUGIN_FILE', __FILE__);
    define('SLIDESHOW_PRO_PLUGIN_DIR', plugin_dir_path(__FILE__));

    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/settings.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/media-folders.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/shortcode.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/rest-publish.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/managed-publish.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/rest-analytics.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/gallery-source.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/rest-auth.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/protected-download.php';
    require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/private-gallery.php';

    add_action('init', static function () {
        load_plugin_textdomain('dirschl-slideshow', false, dirname(plugin_basename(__FILE__)) . '/languages');
    });
}

function dirschl_slideshow_activate($network_wide = false) {
    // Network activation must replace the old network entry. A site activation only touches that site.
    if (!$network_wide && is_plugin_active_for_network(DIRSCHL_SLIDESHOW_LEGACY_PLUGIN)) {
        wp_die(esc_html__('Activate DIRSCHL Slideshow in Network Admin to replace the network-active legacy plugin.', 'dirschl-slideshow'));
    }

    if (!get_option('slideshow_pro_api_key')) {
        update_option('slideshow_pro_api_key', wp_generate_password(48, false, false));
    }
    slideshow_pro_ensure_analytics_table();
    slideshow_pro_ensure_auth_table();
    deactivate_plugins(DIRSCHL_SLIDESHOW_LEGACY_PLUGIN, true, (bool) $network_wide);
}
