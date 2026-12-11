<?php

if (!defined('ABSPATH')) {
    exit;
}

function dirschl_slideshow_rml_taxonomy() {
    foreach (array('real_media_library', 'rml-folder') as $taxonomy) {
        if (taxonomy_exists($taxonomy)) {
            return $taxonomy;
        }
    }
    return '';
}

function dirschl_slideshow_folder_image_ids($type, $folder_id) {
    if ($folder_id <= 0) {
        return array();
    }
    $query = array(
        'post_type' => 'attachment',
        'post_status' => 'inherit',
        'post_mime_type' => 'image',
        'posts_per_page' => -1,
        'no_found_rows' => true,
        'update_post_term_cache' => false,
        'orderby' => array('date' => 'ASC', 'ID' => 'ASC'),
    );

    if ($type === 'folder_id' && function_exists('wp_rml_get_by_id')) {
        $folder = wp_rml_get_by_id($folder_id, null, true, true);
        $ids = is_object($folder) && is_callable(array($folder, 'read')) ? $folder->read('ASC', 'rml') : array();
        $ids = is_array($ids) ? array_values(array_filter(array_map('absint', $ids))) : array();
        if (!$ids) {
            return array();
        }
        $query['post__in'] = $ids;
        $query['orderby'] = 'post__in';
    } else {
        $taxonomy = $type === 'happyfiles_id' ? 'happyfiles_category' : dirschl_slideshow_rml_taxonomy();
        if ($taxonomy === '' || !taxonomy_exists($taxonomy)) {
            return array();
        }
        $query['tax_query'] = array(array(
            'taxonomy' => $taxonomy,
            'field' => 'term_id',
            'terms' => array($folder_id),
            'include_children' => $type === 'happyfiles_id',
        ));
        if ($type === 'folder_id') {
            $query['orderby'] = array('menu_order' => 'ASC', 'ID' => 'ASC');
        }
    }
    // Require an explicit folder constraint so an empty result never exposes the whole media library.
    return array_map('intval', wp_list_pluck((new WP_Query($query))->posts, 'ID'));
}

function dirschl_slideshow_folder_choices() {
    $choices = array('happyfiles_id' => array(), 'folder_id' => array());
    foreach (array('happyfiles_id' => 'happyfiles_category', 'folder_id' => dirschl_slideshow_rml_taxonomy()) as $type => $taxonomy) {
        if ($taxonomy === '' || !taxonomy_exists($taxonomy)) {
            continue;
        }
        $terms = get_terms(array('taxonomy' => $taxonomy, 'hide_empty' => false));
        if (!is_wp_error($terms)) {
            $choices[$type] = wp_list_pluck($terms, 'name', 'term_id');
        }
    }
    if (function_exists('wp_rml_objects')) {
        $choices['folder_id'] = array();
        foreach ((array) wp_rml_objects() as $id => $folder) {
            if (is_object($folder) && is_callable(array($folder, 'getName'))) {
                $folder_id = is_callable(array($folder, 'getId')) ? (int) $folder->getId() : (int) $id;
                if ($folder_id > 0) {
                    $choices['folder_id'][$folder_id] = (string) $folder->getName();
                }
            }
        }
    }
    return $choices;
}

function dirschl_slideshow_render_folder($atts) {
    $folder_fields = array_filter(array_intersect_key($atts, array_flip(array('happyfiles_id', 'folder_id'))), 'strlen');
    if (count($folder_fields) !== 1 || $atts['slug'] !== '' || $atts['folder_url'] !== '' || $atts['base_url'] !== '' || $atts['access'] !== '') {
        return '';
    }
    $type = key($folder_fields);
    $value = trim($folder_fields[$type]);
    if (!ctype_digit($value) || (int) $value <= 0) {
        return '';
    }
    $images = array();
    foreach (dirschl_slideshow_folder_image_ids($type, (int) $value) as $id) {
        $attributes = $images ? array('loading' => 'lazy') : array();
        $caption = trim((string) wp_get_attachment_caption($id));
        $alt = trim(wp_strip_all_tags((string) get_post_meta($id, '_wp_attachment_image_alt', true)));
        if ($alt === '' && $caption !== '') {
            $attributes['alt'] = trim(wp_strip_all_tags($caption));
        }
        $markup = wp_get_attachment_image($id, 'large', false, $attributes);
        if ($markup !== '') {
            $images[] = array('image' => $markup, 'caption' => $caption);
        }
    }
    if (!$images) {
        return '';
    }

    wp_enqueue_style('dirschl-slideshow-folder', plugins_url('assets/media-folder.css', SLIDESHOW_PRO_PLUGIN_FILE), array(), DIRSCHL_SLIDESHOW_VERSION);
    if (count($images) > 1) {
        wp_enqueue_script('dirschl-slideshow-folder', plugins_url('assets/media-folder.js', SLIDESHOW_PRO_PLUGIN_FILE), array(), DIRSCHL_SLIDESHOW_VERSION, true);
    }
    $delay = min(60, max(2, (float) $atts['interval']));
    $autoplay = in_array(strtolower($atts['autoplay']), array('1', 'yes', 'true', 'ja'), true);
    $ratio = preg_match('/^([1-9][0-9]{0,2})\s*\/\s*([1-9][0-9]{0,2})$/D', $atts['ratio']) ? $atts['ratio'] : '16/9';
    $fit = strtolower($atts['fit']) === 'cover' ? 'cover' : 'contain';
    $transition = $atts['transition'] === 'none' ? 'none' : 'fade';

    ob_start();
    ?>
    <div class="dirschl-folder-slideshow" data-ds-delay="<?php echo esc_attr($delay * 1000); ?>" data-ds-autoplay="<?php echo $autoplay ? '1' : '0'; ?>" data-ds-transition="<?php echo esc_attr($transition); ?>" role="region" aria-label="<?php echo esc_attr($atts['title']); ?>">
        <div class="dirschl-folder-slideshow__stage" style="--ds-ratio:<?php echo esc_attr($ratio); ?>;--ds-fit:<?php echo esc_attr($fit); ?>">
            <?php foreach ($images as $index => $image) : ?>
                <figure class="dirschl-folder-slideshow__slide"<?php echo $index ? ' hidden' : ''; ?>>
                    <?php echo $image['image']; // Escaped by wp_get_attachment_image(). ?>
                    <?php if ($image['caption'] !== '') : ?>
                        <figcaption><?php echo esc_html(wp_strip_all_tags($image['caption'])); ?></figcaption>
                    <?php endif; ?>
                </figure>
            <?php endforeach; ?>
        </div>
        <?php if (count($images) > 1) : ?>
            <div class="dirschl-folder-slideshow__controls" hidden>
                <button type="button" class="dirschl-folder-slideshow__toggle" data-ds-play="<?php esc_attr_e('Play', 'dirschl-slideshow'); ?>" data-ds-pause="<?php esc_attr_e('Pause', 'dirschl-slideshow'); ?>"><?php esc_html_e('Play', 'dirschl-slideshow'); ?></button>
                <button type="button" class="dirschl-folder-slideshow__previous" aria-label="<?php esc_attr_e('Previous photo', 'dirschl-slideshow'); ?>">‹</button>
                <span class="dirschl-folder-slideshow__position"></span>
                <button type="button" class="dirschl-folder-slideshow__next" aria-label="<?php esc_attr_e('Next photo', 'dirschl-slideshow'); ?>">›</button>
            </div>
        <?php endif; ?>
    </div>
    <?php
    return (string) ob_get_clean();
}

function dirschl_slideshow_render_folders_tab() {
    $choices = dirschl_slideshow_folder_choices();
    $types = array('happyfiles_id' => 'Happy Files', 'folder_id' => 'Real Media Library');
    $selected = isset($_GET['media_folder']) && is_string($_GET['media_folder']) ? sanitize_text_field(wp_unslash($_GET['media_folder'])) : '';
    $shortcode = '';
    if (preg_match('/^(happyfiles_id|folder_id):([1-9][0-9]*)$/D', $selected, $matches)
        && isset($choices[$matches[1]][(int) $matches[2]])) {
        $shortcode = sprintf('[dirschl_slideshow %s="%d"]', $matches[1], (int) $matches[2]);
    }
    ?>
    <h2><?php esc_html_e('Slideshow from a media folder', 'dirschl-slideshow'); ?></h2>
    <p><?php esc_html_e('Choose an existing folder from Happy Files or Real Media Library. The slideshow reads the photos and captions from the media library each time the page is rendered.', 'dirschl-slideshow'); ?></p>
    <?php if (!$choices['happyfiles_id'] && !$choices['folder_id']) : ?>
        <p><?php esc_html_e('Create a media folder in Happy Files or Real Media Library to get started.', 'dirschl-slideshow'); ?></p>
    <?php else : ?>
        <form method="get" action="<?php echo esc_url(admin_url('options-general.php')); ?>">
            <input type="hidden" name="page" value="dirschl-slideshow">
            <input type="hidden" name="tab" value="folders">
            <label for="dirschl-slideshow-folder"><?php esc_html_e('Media folder', 'dirschl-slideshow'); ?></label>
            <select id="dirschl-slideshow-folder" name="media_folder" required>
                <option value=""><?php esc_html_e('Choose a folder', 'dirschl-slideshow'); ?></option>
                <?php foreach ($types as $type => $label) : ?>
                    <?php if (!$choices[$type]) { continue; } ?>
                    <optgroup label="<?php echo esc_attr($label); ?>">
                        <?php foreach ($choices[$type] as $id => $name) : ?>
                            <option value="<?php echo esc_attr($type . ':' . $id); ?>" <?php selected($selected, $type . ':' . $id); ?>><?php echo esc_html($name . ' (#' . $id . ')'); ?></option>
                        <?php endforeach; ?>
                    </optgroup>
                <?php endforeach; ?>
            </select>
            <button type="submit" class="button button-primary"><?php esc_html_e('Show shortcode', 'dirschl-slideshow'); ?></button>
        </form>
        <?php if ($shortcode !== '') : ?>
            <p><label for="dirschl-slideshow-shortcode"><?php esc_html_e('Copy this shortcode into your page.', 'dirschl-slideshow'); ?></label></p>
            <input type="text" class="large-text code" id="dirschl-slideshow-shortcode" readonly value="<?php echo esc_attr($shortcode); ?>">
        <?php endif; ?>
    <?php endif; ?>
    <p><?php esc_html_e('The default slideshow plays each photo for five seconds and fades to the next. It uses the media library on this site and works without a show host or an API connection. Folder slideshows use publicly accessible media files.', 'dirschl-slideshow'); ?></p>
    <p><?php esc_html_e('You can set interval (seconds), autoplay (yes or no), transition (fade or none), ratio (such as 16/9), or fit (contain or cover) in the shortcode.', 'dirschl-slideshow'); ?></p>
    <?php
}
