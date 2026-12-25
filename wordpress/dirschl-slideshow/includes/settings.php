<?php

if (!defined('ABSPATH')) {
    exit;
}

add_action('admin_menu', 'slideshow_pro_admin_menu');
add_action('admin_init', 'slideshow_pro_register_settings');
add_action('admin_init', 'dirschl_slideshow_redirect_legacy_settings');

function dirschl_slideshow_redirect_legacy_settings() {
    global $pagenow;
    if ($pagenow === 'options-general.php' && ($_GET['page'] ?? '') === 'slideshow-pro' && current_user_can('manage_options')) {
        wp_safe_redirect(slideshow_pro_settings_url(slideshow_pro_settings_tab()));
        exit;
    }
}

function slideshow_pro_admin_menu() {
    add_options_page(
        'Slideshow',
        'Slideshow',
        'manage_options',
        'dirschl-slideshow',
        'slideshow_pro_render_settings_page'
    );
}

function slideshow_pro_register_settings() {
    register_setting('slideshow_pro_settings', 'slideshow_pro_api_key', array(
        'type' => 'string',
        'sanitize_callback' => 'sanitize_text_field',
        'default' => '',
    ));
    register_setting('slideshow_pro_settings', 'slideshow_pro_base_url', array(
        'type' => 'string',
        'sanitize_callback' => 'esc_url_raw',
        'default' => '',
    ));
    register_setting('slideshow_pro_settings', 'slideshow_pro_shows_path', array(
        'type' => 'string',
        'sanitize_callback' => 'slideshow_pro_sanitize_shows_path',
        'default' => '',
    ));
    register_setting('slideshow_pro_settings', 'slideshow_pro_shows_public_url', array(
        'type' => 'string',
        'sanitize_callback' => 'esc_url_raw',
        'default' => '',
    ));
    register_setting('slideshow_pro_settings', 'slideshow_pro_matomo_site_id', array(
        'type' => 'string',
        'sanitize_callback' => 'slideshow_pro_sanitize_matomo_site_id',
        'default' => '',
    ));
    register_setting('slideshow_pro_settings', 'slideshow_pro_matomo_url', array(
        'type' => 'string',
        'sanitize_callback' => 'esc_url_raw',
        'default' => '',
    ));
}

function slideshow_pro_sanitize_matomo_site_id($value) {
    $value = trim((string) $value);
    if ($value === '') {
        return '';
    }
    if (preg_match('/^\d+$/', $value)) {
        return $value;
    }
    return '';
}

/**
 * Prefer explicit Slideshow Pro setting; fall back to Connect Matomo (wp-piwik) if installed.
 *
 * @return array{site_id:string,url:string,source:string}
 */
function slideshow_pro_matomo_config() {
    $site_id = trim((string) get_option('slideshow_pro_matomo_site_id', ''));
    $url = trim((string) get_option('slideshow_pro_matomo_url', ''));
    $source = 'manual';

    if ($site_id === '') {
        $from_plugin = get_option('wp-piwik-site_id', '');
        if (is_scalar($from_plugin) && trim((string) $from_plugin) !== '') {
            $site_id = trim((string) $from_plugin);
            $source = 'wp-piwik';
        }
    }
    if ($url === '') {
        $from_plugin_url = get_option('wp-piwik_global-piwik_url', '');
        if (is_scalar($from_plugin_url) && trim((string) $from_plugin_url) !== '') {
            $url = untrailingslashit(trim((string) $from_plugin_url));
            if ($source === 'manual') {
                $source = 'wp-piwik';
            }
        }
    }

    return array(
        'site_id' => $site_id,
        'url' => $url,
        'source' => $site_id !== '' || $url !== '' ? $source : '',
    );
}

function slideshow_pro_sanitize_shows_path($value) {
    $path = trim(str_replace('\\', '/', (string) $value));
    if ($path === '' || strpos($path, "\0") !== false) {
        return '';
    }
    // Absolute server paths only; no URL schemes.
    if (preg_match('#^[a-zA-Z][a-zA-Z0-9+.-]*://#', $path)) {
        return '';
    }
    return $path;
}

function slideshow_pro_shows_dir() {
    $custom = trim((string) get_option('slideshow_pro_shows_path', ''));
    if ($custom !== '') {
        return untrailingslashit($custom);
    }
    $uploads = wp_upload_dir();
    return trailingslashit($uploads['basedir']) . 'slideshow-pro';
}

function slideshow_pro_shows_url() {
    $custom = trim((string) get_option('slideshow_pro_shows_public_url', ''));
    if ($custom !== '') {
        return untrailingslashit($custom);
    }
    $base = trim((string) get_option('slideshow_pro_base_url', ''));
    if ($base !== '') {
        return untrailingslashit($base);
    }
    $uploads = wp_upload_dir();
    return trailingslashit($uploads['baseurl']) . 'slideshow-pro';
}

function slideshow_pro_list_published_shows() {
    $dir = slideshow_pro_shows_dir();
    if (!is_dir($dir)) {
        return array();
    }

    $entries = scandir($dir);
    if (!$entries) {
        return array();
    }

    $shows = array();
    foreach ($entries as $entry) {
        if ($entry === '.' || $entry === '..' || $entry === '_sp') {
            continue;
        }
        $path = trailingslashit($dir) . $entry;
        if (!is_dir($path) || !file_exists(trailingslashit($path) . 'index.html')) {
            continue;
        }
        $shows[] = array(
            'slug' => $entry,
            'folder_url' => trailingslashit(slideshow_pro_shows_url()) . trailingslashit($entry),
            'shortcode' => sprintf('[dirschl_slideshow slug="%s" hero="yes"]', esc_attr($entry)),
            'updated' => filemtime(trailingslashit($path) . 'index.html'),
        );
    }

    usort($shows, function ($a, $b) {
        return ($b['updated'] ?? 0) <=> ($a['updated'] ?? 0);
    });

    return $shows;
}

function slideshow_pro_settings_tab() {
    $tab = isset($_GET['tab']) && is_string($_GET['tab']) ? sanitize_key(wp_unslash($_GET['tab'])) : 'folders';
    $allowed = array('folders', 'install', 'settings', 'shows', 'analytics');
    if (!in_array($tab, $allowed, true)) {
        return 'folders';
    }
    return $tab;
}

function slideshow_pro_settings_url($tab) {
    return add_query_arg(
        array(
            'page' => 'dirschl-slideshow',
            'tab' => $tab,
        ),
        admin_url('options-general.php')
    );
}

function slideshow_pro_render_install_tab() {
    $install_md = SLIDESHOW_PRO_PLUGIN_DIR . 'INSTALL.md';
    $raw = is_readable($install_md) ? (string) file_get_contents($install_md) : '';
    ?>
    <div class="slideshow-pro-install" style="max-width:860px;">
        <div class="notice notice-info inline" style="margin:12px 0 18px;">
            <p><strong>Empfohlene / sichere Variante:</strong>
            Dateien (Player, Medien, Originale) gehen <em>direkt</em> auf die Show-Subdomain
            (<code>show.dirschl.com/_sp/</code>). WordPress bekommt nur Metadaten, Shortcode und Analytics —
            keine großen ZIP-Uploads über die Plugin-Domain.</p>
        </div>

        <h2>1. Warum Subdomain?</h2>
        <ul>
            <li><strong>WordPress</strong> (<code>www…</code>): Plugin, API-Key, Shortcode, Analytics, Magic-Link.</li>
            <li><strong>Show-Host</strong> (<code>show…</code>): statische Shows unter <code>/{slug}/</code> plus Upload-Agent <code>/_sp/</code>.</li>
            <li>Originale werden <strong>dateiweise</strong> geladen (mit Zähler), nicht als 600‑MB-ZIP durch PHP/WordPress.</li>
        </ul>

        <h2>2. Plugin (dieses Dashboard)</h2>
        <ol>
            <li>Tab <strong>Einstellungen</strong> öffnen.</li>
            <li><strong>API-Schlüssel</strong> kopieren (oder neu erzeugen) — derselbe Key kommt in App und Show-Host.</li>
            <li><strong>Show-Ablage</strong> = absoluter Docroot der Subdomain, z. B. <code>/www/htdocs/…/show.dirschl.com</code>.</li>
            <li><strong>Öffentliche Show-URL</strong> = <code>https://show.dirschl.com</code>.</li>
            <li>Speichern.</li>
        </ol>

        <h2>3. Show-Host auf der Subdomain</h2>
        <ol>
            <li>Ordner <code>show-host/</code> aus dem Projekt nach <code>https://show.dirschl.com/_sp/</code> legen
                (<code>index.php</code>, <code>.htaccess</code>, <code>config.sample.php</code>).</li>
            <li><code>config.sample.php</code> → <code>config.php</code> mit dem <strong>gleichen API-Key</strong>.</li>
            <li>PHP-Limits für Einzeldateien, z. B. <code>upload_max_filesize=64M</code>, <code>post_max_size=64M</code>.</li>
            <li>Test:
                <pre style="background:#f6f7f7;padding:10px;overflow:auto;">curl -s "https://show.dirschl.com/_sp/?action=ping" \
  -H "X-Slideshow-Pro-Key: DEIN_KEY"</pre>
                Erwartung: <code>"ok":true</code>, <code>"service":"slideshow-pro-show-host"</code>.
            </li>
        </ol>

        <h2>4. Desktop-App</h2>
        <ol>
            <li>Aktuelle Slideshow-Pro-App installieren.</li>
            <li>Show → Zahnrad → Website veröffentlichen:
                <ul>
                    <li>Website (WordPress API): <code>https://www.dirschl.com</code></li>
                    <li>API-Schlüssel: wie hier im Plugin</li>
                    <li>Show-URL: <code>https://show.dirschl.com</code></li>
                </ul>
            </li>
            <li>Speichern, dann <strong>Auf Website veröffentlichen</strong>.</li>
            <li>Zuerst geht die Show online, danach Originale mit Fortschritt (z. B. 12/40).</li>
        </ol>

        <h2>5. Shortcode</h2>
        <pre style="background:#f6f7f7;padding:10px;">[dirschl_slideshow slug="mein-slug" hero="yes" title="Titel"]</pre>
        <p>Live-URL: <code>https://show.dirschl.com/mein-slug/</code></p>

        <h2>6. Checkliste</h2>
        <ul>
            <li>Plugin aktiv, API-Key gesetzt</li>
            <li>Show-URL + Ablage auf Subdomain</li>
            <li><code>/_sp/</code> deployed, gleicher Key in <code>config.php</code></li>
            <li><code>ping</code> antwortet mit <code>ok</code></li>
            <li>App: WP-URL + Key + Show-URL gespeichert</li>
            <li>Publish: Show-Link öffnet, Originale zählen hoch</li>
        </ul>

        <?php if ($raw !== '') : ?>
            <hr />
            <h2>Vollständige Anleitung (Markdown)</h2>
            <details>
                <summary>INSTALL.md anzeigen</summary>
                <pre style="white-space:pre-wrap;background:#f6f7f7;padding:12px;max-height:420px;overflow:auto;"><?php echo esc_html($raw); ?></pre>
            </details>
        <?php endif; ?>
    </div>
    <?php
}

function slideshow_pro_render_settings_tab() {
    $api_key = get_option('slideshow_pro_api_key', '');
    $base_url = get_option('slideshow_pro_base_url', '');
    $shows_path = get_option('slideshow_pro_shows_path', '');
    $shows_public_url = get_option('slideshow_pro_shows_public_url', '');
    ?>
    <form method="post" action="options.php">
        <?php settings_fields('slideshow_pro_settings'); ?>
        <table class="form-table" role="presentation">
            <tr>
                <th scope="row"><label for="slideshow_pro_api_key">API-Schlüssel</label></th>
                <td>
                    <input type="text" class="large-text code" id="slideshow_pro_api_key" name="slideshow_pro_api_key" value="<?php echo esc_attr($api_key); ?>" />
                    <p class="description">Gleicher Schlüssel in der Desktop-App und in <code>show.dirschl.com/_sp/config.php</code>. Header: <code>X-Slideshow-Pro-Key</code></p>
                </td>
            </tr>
            <tr>
                <th scope="row"><label for="slideshow_pro_shows_path">Show-Ablage (Dateisystem)</label></th>
                <td>
                    <input type="text" class="large-text code" id="slideshow_pro_shows_path" name="slideshow_pro_shows_path" value="<?php echo esc_attr($shows_path); ?>" placeholder="/www/htdocs/.../show.dirschl.com" />
                    <p class="description">Absoluter Docroot der Subdomain (nicht <code>wp-content/uploads</code>). Leer = Standard unter Uploads (nur Fallback).</p>
                </td>
            </tr>
            <tr>
                <th scope="row"><label for="slideshow_pro_shows_public_url">Öffentliche Show-URL</label></th>
                <td>
                    <input type="url" class="large-text" id="slideshow_pro_shows_public_url" name="slideshow_pro_shows_public_url" value="<?php echo esc_attr($shows_public_url); ?>" placeholder="https://show.dirschl.com" />
                    <p class="description">Live-Links: <code>{URL}/{slug}/</code>. Dateien lädt die App direkt hierher (über <code>/_sp/</code>).</p>
                </td>
            </tr>
            <tr>
                <th scope="row"><label for="slideshow_pro_base_url">Fallback Live-Base-URL</label></th>
                <td>
                    <input type="url" class="large-text" id="slideshow_pro_base_url" name="slideshow_pro_base_url" value="<?php echo esc_attr($base_url); ?>" placeholder="https://show.dirschl.com" />
                    <p class="description">Optional, wenn Shortcodes ohne lokalen Ordner auf einen Embed-Server zeigen (<code>/embed/{slug}</code>).</p>
                </td>
            </tr>
            <?php
            $matomo = slideshow_pro_matomo_config();
            $matomo_site_id_option = get_option('slideshow_pro_matomo_site_id', '');
            $matomo_url_option = get_option('slideshow_pro_matomo_url', '');
            ?>
            <tr>
                <th scope="row"><label for="slideshow_pro_matomo_site_id">Matomo Site-ID</label></th>
                <td>
                    <input type="text" class="regular-text code" id="slideshow_pro_matomo_site_id" name="slideshow_pro_matomo_site_id" value="<?php echo esc_attr($matomo_site_id_option); ?>" placeholder="<?php echo esc_attr($matomo['site_id'] !== '' ? $matomo['site_id'] : 'z. B. 2'); ?>" />
                    <p class="description">
                        Optional. Leer = Wert aus Connect Matomo / wp-piwik, falls vorhanden
                        <?php if ($matomo['site_id'] !== '' && $matomo_site_id_option === '') : ?>
                            (aktuell erkannt: <code><?php echo esc_html($matomo['site_id']); ?></code>)
                        <?php endif; ?>.
                    </p>
                </td>
            </tr>
            <tr>
                <th scope="row"><label for="slideshow_pro_matomo_url">Matomo-URL</label></th>
                <td>
                    <input type="url" class="large-text" id="slideshow_pro_matomo_url" name="slideshow_pro_matomo_url" value="<?php echo esc_attr($matomo_url_option); ?>" placeholder="<?php echo esc_attr($matomo['url'] !== '' ? $matomo['url'] : 'https://matomo.example.com'); ?>" />
                    <p class="description">
                        Optional. Leer = aus Connect Matomo
                        <?php if ($matomo['url'] !== '' && $matomo_url_option === '') : ?>
                            (aktuell erkannt: <code><?php echo esc_html($matomo['url']); ?></code>)
                        <?php endif; ?>.
                    </p>
                </td>
            </tr>
        </table>
        <?php submit_button('Einstellungen speichern'); ?>
    </form>

    <form method="post" style="margin-top:1em;">
        <?php wp_nonce_field('slideshow_pro_regenerate_key'); ?>
        <button type="submit" name="slideshow_pro_regenerate_key" class="button" value="1">API-Schlüssel neu erzeugen</button>
    </form>
    <?php
}

function slideshow_pro_render_shows_tab() {
    $shows = slideshow_pro_list_published_shows();
    ?>
    <p>Ablage: <code><?php echo esc_html(slideshow_pro_shows_dir()); ?></code><br />
    Öffentlich: <code><?php echo esc_html(trailingslashit(slideshow_pro_shows_url())); ?></code></p>
    <?php if (empty($shows)) : ?>
        <p>Noch keine Show mit <code>index.html</code> in der Ablage. In der App veröffentlichen (Show-Host <code>/_sp/</code> empfohlen).</p>
    <?php else : ?>
        <table class="widefat striped">
            <thead>
                <tr>
                    <th>Slug</th>
                    <th>URL</th>
                    <th>Shortcode</th>
                    <th>Aktualisiert</th>
                </tr>
            </thead>
            <tbody>
                <?php foreach ($shows as $show) : ?>
                    <tr>
                        <td><code><?php echo esc_html($show['slug']); ?></code></td>
                        <td><a href="<?php echo esc_url($show['folder_url']); ?>" target="_blank" rel="noopener noreferrer"><?php echo esc_html($show['folder_url']); ?></a></td>
                        <td><code><?php echo esc_html($show['shortcode']); ?></code></td>
                        <td><?php echo esc_html(date_i18n(get_option('date_format') . ' ' . get_option('time_format'), $show['updated'])); ?></td>
                    </tr>
                <?php endforeach; ?>
            </tbody>
        </table>
    <?php endif; ?>
    <?php
}

function slideshow_pro_render_analytics_tab() {
    slideshow_pro_ensure_analytics_table();
    $matomo = slideshow_pro_matomo_config();
    $selected = isset($_GET['slug']) ? slideshow_pro_sanitize_slug((string) $_GET['slug']) : '';
    $rows = slideshow_pro_analytics_all_shows(0);
    $detail = null;
    if ($selected !== '') {
        $detail = slideshow_pro_analytics_for_slug($selected, 100);
    } elseif (!empty($rows)) {
        $selected = (string) $rows[0]['slug'];
        $detail = slideshow_pro_analytics_for_slug($selected, 100);
    }

    $matomo_link = '';
    if ($matomo['url'] !== '' && $matomo['site_id'] !== '') {
        $matomo_link = trailingslashit($matomo['url']) . 'index.php?module=CoreHome&action=index&idSite=' . rawurlencode($matomo['site_id']) . '&period=day&date=today';
    }
    ?>
    <div style="max-width:1100px;">
        <table class="form-table" role="presentation" style="margin-top:0;">
            <tr>
                <th scope="row">Matomo</th>
                <td>
                    <?php if ($matomo['site_id'] !== '' || $matomo['url'] !== '') : ?>
                        <p style="margin:0 0 6px;">
                            Site-ID: <code><?php echo esc_html($matomo['site_id'] !== '' ? $matomo['site_id'] : '—'); ?></code>
                            <?php if ($matomo['url'] !== '') : ?>
                                · URL: <code><?php echo esc_html($matomo['url']); ?></code>
                            <?php endif; ?>
                            <?php if ($matomo['source'] === 'wp-piwik') : ?>
                                <span class="description">(aus Connect Matomo)</span>
                            <?php endif; ?>
                        </p>
                        <?php if ($matomo_link !== '') : ?>
                            <p style="margin:0;">
                                <a class="button button-secondary" href="<?php echo esc_url($matomo_link); ?>" target="_blank" rel="noopener noreferrer">Matomo öffnen</a>
                            </p>
                        <?php endif; ?>
                    <?php else : ?>
                        <p class="description" style="margin:0;">Keine Matomo-ID hinterlegt. Unter <a href="<?php echo esc_url(slideshow_pro_settings_url('settings')); ?>"><?php esc_html_e('Settings', 'dirschl-slideshow'); ?></a> setzen oder Connect Matomo aktiv lassen.</p>
                    <?php endif; ?>
                </td>
            </tr>
        </table>

        <h2>Events je Show</h2>
        <p class="description">Statistik für eingebettete Shows nach erteilter Analytics-Einwilligung. Betrachtete Bilder, betrachtete Videos und übertragene Dateien werden als Summen ausgewiesen. Die Spalte „Gesamt“ zählt Ereignisse.</p>

        <?php if (empty($rows)) : ?>
            <p>Noch keine Analytics-Events. Show öffnen oder Downloads starten — Events kommen über <code>/wp-json/slideshow-pro/v1/analytics/event</code>.</p>
        <?php else : ?>
            <table class="widefat striped">
                <thead>
                    <tr>
                        <th>Show</th>
                        <th>Öffnungen</th>
                        <th>Downloads (Altbestand)</th>
                        <th>Galerie</th>
                        <th>Starts</th>
                        <th>Abgeschlossen</th>
                        <th>Vorzeitig verlassen</th>
                        <th>Betrachtete Bilder</th>
                        <th>Betrachtete Videos</th>
                        <th>Download-Klicks</th>
                        <th>Übertragene Dateien</th>
                        <th>Geteilt</th>
                        <th>Vollbild</th>
                        <th>Gesamt</th>
                        <th>Zuletzt</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>
                    <?php foreach ($rows as $row) :
                        $counts = is_array($row['counts']) ? $row['counts'] : array();
                        $detail_url = add_query_arg(
                            array(
                                'page' => 'dirschl-slideshow',
                                'tab' => 'analytics',
                                'slug' => $row['slug'],
                            ),
                            admin_url('options-general.php')
                        );
                        ?>
                        <tr<?php echo $selected === $row['slug'] ? ' style="background:#f0f6fc;"' : ''; ?>>
                            <td><code><?php echo esc_html($row['slug']); ?></code></td>
                            <td><?php echo esc_html((string) ($counts['show_open'] ?? 0)); ?></td>
                            <td><?php echo esc_html((string) ($counts['download'] ?? 0)); ?></td>
                            <td><?php echo esc_html((string) ($counts['gallery_open'] ?? 0)); ?></td>
                            <?php foreach (array('playback_start', 'playback_complete', 'playback_exit', 'viewed_images', 'viewed_videos', 'download_click', 'files_transferred', 'share', 'fullscreen') as $type) : ?>
                                <td><?php echo esc_html((string) ($counts[$type] ?? 0)); ?></td>
                            <?php endforeach; ?>
                            <td><strong><?php echo esc_html((string) ($row['total'] ?? 0)); ?></strong></td>
                            <td><?php
                                echo !empty($row['last_at'])
                                    ? esc_html(mysql2date(get_option('date_format') . ' ' . get_option('time_format'), (string) $row['last_at']))
                                    : '—';
                            ?></td>
                            <td><a href="<?php echo esc_url($detail_url); ?>">Details</a></td>
                        </tr>
                    <?php endforeach; ?>
                </tbody>
            </table>
        <?php endif; ?>

        <?php if ($detail && $selected !== '') : ?>
            <h2 style="margin-top:1.5em;">Details: <code><?php echo esc_html($selected); ?></code></h2>
            <?php if (empty($detail['events'])) : ?>
                <p>Keine Einzel-Events für diese Show.</p>
            <?php else : ?>
                <table class="widefat striped">
                    <thead>
                        <tr>
                            <th>Zeit</th>
                            <th>Typ</th>
                            <th>E-Mail</th>
                            <th>Detail</th>
                        </tr>
                    </thead>
                    <tbody>
                        <?php foreach ($detail['events'] as $event) : ?>
                            <tr>
                                <td><?php echo esc_html(mysql2date(get_option('date_format') . ' ' . get_option('time_format'), (string) $event['created_at'])); ?></td>
                                <td><code><?php echo esc_html((string) $event['event_type']); ?></code></td>
                                <td><?php echo esc_html($event['email'] ? (string) $event['email'] : '—'); ?></td>
                                <td><?php echo esc_html($event['detail'] ? (string) $event['detail'] : '—'); ?></td>
                            </tr>
                        <?php endforeach; ?>
                    </tbody>
                </table>
            <?php endif; ?>
        <?php endif; ?>
    </div>
    <?php
}

function slideshow_pro_render_settings_page() {
    if (!current_user_can('manage_options')) {
        return;
    }

    if (isset($_POST['slideshow_pro_regenerate_key']) && check_admin_referer('slideshow_pro_regenerate_key')) {
        update_option('slideshow_pro_api_key', wp_generate_password(48, false, false));
        echo '<div class="notice notice-success"><p>Neuer API-Schlüssel wurde erzeugt.</p></div>';
    }

    $tab = slideshow_pro_settings_tab();
    ?>
    <div class="wrap">
        <h1>Slideshow</h1>
        <nav class="nav-tab-wrapper">
            <a href="<?php echo esc_url(slideshow_pro_settings_url('folders')); ?>" class="nav-tab <?php echo $tab === 'folders' ? 'nav-tab-active' : ''; ?>"><?php esc_html_e('Media folders', 'dirschl-slideshow'); ?></a>
            <a href="<?php echo esc_url(slideshow_pro_settings_url('install')); ?>" class="nav-tab <?php echo $tab === 'install' ? 'nav-tab-active' : ''; ?>"><?php esc_html_e('Desktop setup', 'dirschl-slideshow'); ?></a>
            <a href="<?php echo esc_url(slideshow_pro_settings_url('settings')); ?>" class="nav-tab <?php echo $tab === 'settings' ? 'nav-tab-active' : ''; ?>"><?php esc_html_e('Settings', 'dirschl-slideshow'); ?></a>
            <a href="<?php echo esc_url(slideshow_pro_settings_url('shows')); ?>" class="nav-tab <?php echo $tab === 'shows' ? 'nav-tab-active' : ''; ?>">Shows</a>
            <a href="<?php echo esc_url(slideshow_pro_settings_url('analytics')); ?>" class="nav-tab <?php echo $tab === 'analytics' ? 'nav-tab-active' : ''; ?>">Analytics</a>
        </nav>

        <?php
        if ($tab === 'folders') {
            dirschl_slideshow_render_folders_tab();
        } elseif ($tab === 'settings') {
            slideshow_pro_render_settings_tab();
        } elseif ($tab === 'shows') {
            slideshow_pro_render_shows_tab();
        } elseif ($tab === 'analytics') {
            slideshow_pro_render_analytics_tab();
        } else {
            slideshow_pro_render_install_tab();
        }
        ?>
    </div>
    <?php
}
