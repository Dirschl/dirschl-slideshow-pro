<?php
/**
 * Plugin Name: DIRSCHL Slideshow Pro
 * Description: Empfängt Shows aus der Desktop-App und bindet sie per Shortcode ein – Hosting auf Ihrem eigenen Server bzw. Ihrer Show-Subdomain.
 * Version: 2.6.23
 * Author: DIRSCHL.com GmbH
 * Text Domain: slideshow-pro
 */

if (!defined('ABSPATH')) {
    exit;
}

define('SLIDESHOW_PRO_VERSION', '2.6.23');
define('SLIDESHOW_PRO_PLUGIN_FILE', __FILE__);
define('SLIDESHOW_PRO_PLUGIN_DIR', plugin_dir_path(__FILE__));

require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/settings.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/shortcode.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/rest-publish.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/managed-publish.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/rest-analytics.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/gallery-source.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/rest-auth.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/protected-download.php';
require_once SLIDESHOW_PRO_PLUGIN_DIR . 'includes/private-gallery.php';

register_activation_hook(__FILE__, 'slideshow_pro_activate');

function slideshow_pro_activate() {
    if (!get_option('slideshow_pro_api_key')) {
        update_option('slideshow_pro_api_key', wp_generate_password(48, false, false));
    }
    slideshow_pro_ensure_analytics_table();
    slideshow_pro_ensure_auth_table();
}
