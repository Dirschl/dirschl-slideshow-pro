<?php

if (!defined('ABSPATH')) {
    exit;
}

add_shortcode('dirschl_slideshow', 'slideshow_pro_shortcode');
add_shortcode('slideshow_pro', 'slideshow_pro_shortcode');

// Always load analytics and the fullscreen bridge for shortcodes and raw show iframes.
add_action('wp_enqueue_scripts', 'slideshow_pro_request_embed_assets');
add_action('wp_footer', 'slideshow_pro_print_embed_fullscreen_bridge', 5);

function slideshow_pro_request_embed_assets() {
    if (wp_script_is('slideshow-pro-embed-analytics', 'enqueued')) {
        return;
    }
    wp_enqueue_script(
        'slideshow-pro-embed-analytics',
        plugins_url('assets/embed-analytics.js', SLIDESHOW_PRO_PLUGIN_FILE),
        array(),
        SLIDESHOW_PRO_VERSION,
        true
    );
    wp_add_inline_script(
        'slideshow-pro-embed-analytics',
        'window.slideshowProAnalyticsEndpoint = ' . wp_json_encode(rest_url('slideshow-pro/v1/analytics/event'), JSON_HEX_TAG) . ';',
        'before'
    );
}

/**
 * Embed fullscreen bridge.
 *
 * - Prefer native Fullscreen API inside the player (real browser FS).
 * - CSS fallback: portal each .slideshow-pro-frame to document.body ONCE on
 *   load (iframe may reload once at page load — OK). Never move again on
 *   open/close, so the × button stays in sync.
 * - While CSS-FS: cover the viewport and hide the rest of the page.
 */
function slideshow_pro_print_embed_fullscreen_bridge() {
    ?>
<style id="slideshow-pro-fs-bridge">
.slideshow-pro-slot{
  display:block;
  position:relative;
  width:100%;
  background:#000;
  overflow:hidden;
}
.slideshow-pro-frame.sp-portaled{
  position:fixed!important;
  z-index:40;
  margin:0!important;
  border:0!important;
  border-radius:0!important;
  transform:none!important;
  filter:none!important;
  max-width:none!important;
  background:#000!important;
}
.slideshow-pro-frame.sp-portaled iframe{
  position:absolute!important;
  inset:0!important;
  width:100%!important;
  height:100%!important;
  border:0!important;
  background:#000!important;
}
.slideshow-pro-frame.is-fullscreen{
  position:fixed!important;
  inset:0!important;
  left:0!important;
  top:0!important;
  width:100vw!important;
  height:100dvh!important;
  max-width:none!important;
  aspect-ratio:auto!important;
  z-index:2147483646!important;
  background:#000!important;
  margin:0!important;
  border:0!important;
  border-radius:0!important;
  transform:none!important;
  filter:none!important;
  opacity:1!important;
}
.slideshow-pro-frame.is-fullscreen iframe{
  position:absolute!important;
  inset:0!important;
  width:100%!important;
  height:100%!important;
  max-width:none!important;
  max-height:none!important;
  border:0!important;
  background:#000!important;
}
/* fs-active = hide WP/Divi chrome (also while native iframe fullscreen). */
html.slideshow-pro-fs-active{
  overflow:hidden!important;
  margin-top:0!important;
  padding-top:0!important;
  --wp-admin--admin-bar--height:0px!important;
}
html.slideshow-pro-fs-active.admin-bar,
html.slideshow-pro-fs-active.wp-toolbar,
html.admin-bar.slideshow-pro-fs-active,
html.wp-toolbar.slideshow-pro-fs-active{
  margin-top:0!important;
  padding-top:0!important;
}
html.slideshow-pro-fs-active body,
html.slideshow-pro-fs-active body.admin-bar{
  margin-top:0!important;
  padding-top:0!important;
}
html.slideshow-pro-fs-active #wpadminbar,
html.slideshow-pro-fs-active #wpadminbar *{
  display:none!important;
  visibility:hidden!important;
  pointer-events:none!important;
  opacity:0!important;
  height:0!important;
  max-height:0!important;
  overflow:hidden!important;
  z-index:0!important;
}
html.slideshow-pro-fs-active .et-fb,
html.slideshow-pro-fs-active #et-bfb-app-frame,
html.slideshow-pro-fs-active .et-fb-app-frame,
html.slideshow-pro-fs-active #wp-admin-bar-et-use-visual-builder{
  display:none!important;
  visibility:hidden!important;
  pointer-events:none!important;
}
/* fs-css = page covered by our fixed frame (not used during native FS). */
html.slideshow-pro-fs-css body *{
  visibility:hidden!important;
  pointer-events:none!important;
}
html.slideshow-pro-fs-css .slideshow-pro-frame.is-fullscreen,
html.slideshow-pro-fs-css .slideshow-pro-frame.is-fullscreen *{
  visibility:visible!important;
  pointer-events:auto!important;
}
</style>
<script id="slideshow-pro-fs-bridge-js">
(function () {
  var slots = new WeakMap();
  var chromePrev = null;

  function slugFromSrc(src) {
    try {
      var url = new URL(src, window.location.href);
      var parts = url.pathname.split("/").filter(Boolean);
      var last = parts[parts.length - 1] || "";
      var candidate = "";
      if (last === "index.html" && parts.length >= 2) candidate = parts[parts.length - 2];
      else {
        var embedAt = parts.lastIndexOf("embed");
        if (embedAt >= 0) candidate = parts[embedAt + 1] || "";
      }
      return /^[a-z0-9][a-z0-9-]{0,190}$/.test(candidate) ? candidate : "";
    } catch (_error) {
      return "";
    }
  }

  function wrapRawEmbeds() {
    document.querySelectorAll("iframe").forEach(function (iframe) {
      var frame = iframe.closest(".slideshow-pro-frame");
      var slug = (frame && frame.dataset.spSlug) || slugFromSrc(iframe.getAttribute("src") || iframe.src);
      if (!slug) return;
      if (!frame) {
        frame = document.createElement("div");
        frame.className = "slideshow-pro-frame";
        iframe.parentNode.insertBefore(frame, iframe);
        frame.appendChild(iframe);
      }
      if (!frame.dataset.spSlug) frame.dataset.spSlug = slug;
    });
  }

  function findFrame(source) {
    wrapRawEmbeds();
    var frames = document.querySelectorAll(".slideshow-pro-frame iframe");
    for (var i = 0; i < frames.length; i += 1) {
      if (frames[i].contentWindow === source) {
        return frames[i].closest(".slideshow-pro-frame");
      }
    }
    return null;
  }

  function frameFromFullscreenElement(el) {
    if (!el) return null;
    if (el.classList && el.classList.contains("slideshow-pro-frame")) return el;
    if (typeof el.closest === "function") {
      var wrap = el.closest(".slideshow-pro-frame");
      if (wrap) return wrap;
    }
    if (el.tagName === "IFRAME") {
      return el.closest ? el.closest(".slideshow-pro-frame") : null;
    }
    return null;
  }

  function syncHtmlFlag() {
    var cssFs = !!document.querySelector(".slideshow-pro-frame.is-fullscreen");
    var nativeFs = !!frameFromFullscreenElement(
      document.fullscreenElement || document.webkitFullscreenElement || null
    );
    document.documentElement.classList.toggle("slideshow-pro-fs-css", cssFs);
    document.documentElement.classList.toggle("slideshow-pro-fs-active", cssFs || nativeFs);
    setAdminChromeHidden(cssFs || nativeFs);
  }

  function setAdminChromeHidden(hidden) {
    var bar = document.getElementById("wpadminbar");
    var html = document.documentElement;
    var body = document.body;
    if (hidden) {
      if (!chromePrev) {
        chromePrev = {
          htmlPad: html.style.paddingTop || "",
          bodyPad: body.style.paddingTop || "",
          bodyMargin: body.style.marginTop || "",
          barHidden: bar ? bar.hasAttribute("hidden") : false
        };
      }
      html.style.setProperty("padding-top", "0", "important");
      body.style.setProperty("padding-top", "0", "important");
      body.style.setProperty("margin-top", "0", "important");
      if (bar) {
        bar.style.setProperty("display", "none", "important");
        bar.setAttribute("hidden", "hidden");
      }
      return;
    }
    if (chromePrev) {
      if (chromePrev.htmlPad) html.style.paddingTop = chromePrev.htmlPad;
      else html.style.removeProperty("padding-top");
      if (chromePrev.bodyPad) body.style.paddingTop = chromePrev.bodyPad;
      else body.style.removeProperty("padding-top");
      if (chromePrev.bodyMargin) body.style.marginTop = chromePrev.bodyMargin;
      else body.style.removeProperty("margin-top");
      if (bar) {
        bar.style.removeProperty("display");
        if (!chromePrev.barHidden) bar.removeAttribute("hidden");
      }
      chromePrev = null;
    }
  }

  function pingResize() {
    try {
      window.dispatchEvent(new Event("resize"));
    } catch (_error) {}
  }

  function ack(source, active) {
    try {
      if (source && typeof source.postMessage === "function") {
        source.postMessage({ type: "slideshow-pro-fullscreen-host", active: !!active }, "*");
      }
    } catch (_error) {}
  }

  function layoutFrame(frame) {
    if (!frame || frame.classList.contains("is-fullscreen")) return;
    var slot = slots.get(frame);
    if (!slot || !slot.isConnected) return;
    var rect = slot.getBoundingClientRect();
    frame.style.left = Math.round(rect.left) + "px";
    frame.style.top = Math.round(rect.top) + "px";
    frame.style.width = Math.max(0, Math.round(rect.width)) + "px";
    frame.style.height = Math.max(0, Math.round(rect.height)) + "px";
  }

  function layoutAll() {
    document.querySelectorAll(".slideshow-pro-frame.sp-portaled").forEach(layoutFrame);
  }

  function portalFrame(frame) {
    if (!frame || frame.classList.contains("sp-portaled")) return;
    if (frame.parentNode === document.body) {
      frame.classList.add("sp-portaled");
      return;
    }
    var slot = document.createElement("div");
    slot.className = "slideshow-pro-slot";
    var style = frame.getAttribute("style") || "";
    if (style) slot.setAttribute("style", style);
    if (!/aspect-ratio/i.test(slot.style.cssText) && !/aspect-ratio/i.test(style)) {
      slot.style.aspectRatio = "16 / 9";
    }
    frame.parentNode.insertBefore(slot, frame);
    slots.set(frame, slot);
    document.body.appendChild(frame);
    frame.classList.add("sp-portaled");
    layoutFrame(frame);
  }

  function ensureIframeAllow(frame) {
    var iframe = frame && frame.querySelector("iframe");
    if (!iframe) return;
    var allow = iframe.getAttribute("allow") || "";
    if (!/fullscreen/i.test(allow)) {
      iframe.setAttribute("allow", (allow ? allow + "; " : "") + "fullscreen");
    }
    iframe.setAttribute("allowfullscreen", "");
    iframe.setAttribute("webkitallowfullscreen", "");
  }

  function portalAll() {
    document.querySelectorAll(".slideshow-pro-frame").forEach(function (frame) {
      ensureIframeAllow(frame);
      portalFrame(frame);
    });
    layoutAll();
  }

  function setFullscreen(frame, active, source, mode) {
    if (!frame) return;
    portalFrame(frame);
    var useCss = !mode || mode === "css";
    if (active) {
      if (useCss) {
        frame.classList.add("is-fullscreen");
        frame.style.left = "0px";
        frame.style.top = "0px";
        frame.style.width = "100vw";
        frame.style.height = "100dvh";
      }
      document.documentElement.classList.add("slideshow-pro-fs-active");
      if (useCss) document.documentElement.classList.add("slideshow-pro-fs-css");
      setAdminChromeHidden(true);
    } else {
      frame.classList.remove("is-fullscreen");
      document.documentElement.classList.remove("slideshow-pro-fs-css");
      layoutFrame(frame);
    }
    syncHtmlFlag();
    pingResize();
    window.setTimeout(pingResize, 50);
    window.setTimeout(pingResize, 200);
    ack(source, !!active);
  }

  window.addEventListener("message", function (event) {
    var data = event && event.data;
    if (!data || data.type !== "slideshow-pro-fullscreen") return;
    var frame = findFrame(event.source);
    if (!frame) return;
    setFullscreen(frame, !!data.active, event.source, data.mode || "css");
  });

  function onNativeFullscreenChange() {
    syncHtmlFlag();
    pingResize();
  }
  document.addEventListener("fullscreenchange", onNativeFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onNativeFullscreenChange);

  window.addEventListener("resize", layoutAll, { passive: true });
  window.addEventListener("scroll", layoutAll, { passive: true, capture: true });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      wrapRawEmbeds();
      portalAll();
    });
  } else {
    wrapRawEmbeds();
    portalAll();
  }
  window.setTimeout(function () {
    wrapRawEmbeds();
    portalAll();
  }, 0);
  window.setTimeout(layoutAll, 250);
  window.setTimeout(layoutAll, 1000);
})();
</script>
    <?php
}

function slideshow_pro_enqueue_embed_access() {
    wp_enqueue_script('slideshow-pro-embed-email',
        plugins_url('assets/embed-email.js', SLIDESHOW_PRO_PLUGIN_FILE),
        array(), SLIDESHOW_PRO_VERSION, true);
}

function slideshow_pro_shortcode($atts, $content = null, $tag = 'slideshow_pro') {
    $atts = shortcode_atts(array(
        'slug' => '',
        'base_url' => '',
        'folder_url' => '',
        'width' => '1280',
        'height' => '720',
        'ratio' => '16/9',
        'hero' => 'no',
        'fit' => 'contain',
        'access' => '',
        'title' => __('Slideshow', 'dirschl-slideshow'),
        'happyfiles_id' => '',
        'folder_id' => '',
        'interval' => '5',
        'autoplay' => 'yes',
        'transition' => 'fade',
    ), $atts, $tag);

    if ($atts['happyfiles_id'] !== '' || $atts['folder_id'] !== '') {
        return dirschl_slideshow_render_folder($atts);
    }

    $is_hero = in_array(strtolower((string) $atts['hero']), array('1', 'yes', 'true', 'ja'), true);
    $fit = strtolower((string) $atts['fit']) === 'cover' ? 'cover' : 'contain';
    $query = array(
        'fit' => $is_hero ? 'cover' : $fit,
        'controls' => $is_hero ? '0' : '1'
    );

    $folder_url = trim((string) $atts['folder_url']);
    $slug = sanitize_title((string) $atts['slug']);
    if ($slug === '' && $folder_url !== '') {
        $folder_path = (string) wp_parse_url($folder_url, PHP_URL_PATH);
        $slug = sanitize_title(basename(untrailingslashit($folder_path)));
    }

    if (!empty($folder_url)) {
        $src_base = trailingslashit($folder_url) . 'index.html';
    } elseif (!empty($slug) && file_exists(trailingslashit(slideshow_pro_shows_dir()) . $slug . '/index.html')) {
        $src_base = trailingslashit(slideshow_pro_shows_url()) . $slug . '/index.html';
    } else {
        if (empty($slug)) {
            return '';
        }

        $base_url = trim((string) $atts['base_url']);
        if (empty($base_url)) {
            $base_url = get_option('slideshow_pro_base_url', '');
        }
        if (empty($base_url)) {
            return '<!-- DIRSCHL Slideshow: Show nicht veröffentlicht und keine base_url gesetzt -->';
        }
        $src_base = trailingslashit($base_url) . 'embed/' . rawurlencode($slug);
    }

    // Always forward access tokens for protected published shows and embeds.
    $access = trim((string) $atts['access']);
    if ($access !== '') {
        $query['access'] = $access;
    }

    $published = slideshow_pro_read_published_show($slug);
    if ($published && slideshow_pro_download_requires_email($published[2])
        && slideshow_pro_download_origin($src_base) === slideshow_pro_download_origin($published[1])) {
        $query['sp_parent_folder'] = '1';
        wp_enqueue_script('slideshow-pro-folder-client',
            plugins_url('assets/folder-download.js', SLIDESHOW_PRO_PLUGIN_FILE),
            array(), SLIDESHOW_PRO_VERSION, true);
        wp_enqueue_script('slideshow-pro-download-embed',
            plugins_url('assets/download-embed.js', SLIDESHOW_PRO_PLUGIN_FILE),
            array('slideshow-pro-folder-client'), SLIDESHOW_PRO_VERSION, true);
        wp_add_inline_script('slideshow-pro-download-embed',
            'window.slideshowProFolderEndpoint = ' . wp_json_encode(home_url('/'), JSON_HEX_TAG) . ';', 'before');
    }

    $page_id = is_singular() ? get_queried_object_id() : 0;
    if ($published && $src_base === $published[1] . 'index.html' && slideshow_pro_private_gallery_mode($published[2])) {
        $query['sp_gallery_bridge'] = '1';
        $revision = filemtime($published[0] . '/index.html');
        if ($revision !== false) {
            $query['sp_rev'] = $revision;
        }
        if ($published[2]['accessMode'] === 'token_email' && slideshow_pro_auth_embed_page_url($page_id)) {
            $query['sp_return_page'] = $page_id;
        }
        slideshow_pro_enqueue_embed_access();
    }

    $src = add_query_arg($query, $src_base);
    $width = preg_match('/^\d+(?:\.\d+)?(?:px|%|vw)?$/', (string) $atts['width']) ? $atts['width'] : '1280';
    $ratio = preg_match('/^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/', (string) $atts['ratio']) ? $atts['ratio'] : '16/9';
    if (is_numeric($width)) {
        $width .= 'px';
    }
    $loading = $is_hero ? 'eager' : 'lazy';
    $frame_width = $is_hero ? '100%' : 'min(100%, ' . $width . ')';
    $wrapper_style = sprintf(
        'position:relative;display:block;width:%s;aspect-ratio:%s;overflow:hidden;background:#000;',
        esc_attr($frame_width),
        esc_attr(str_replace('/', ' / ', $ratio))
    );

    slideshow_pro_request_embed_assets();

    return sprintf(
        '<div class="slideshow-pro-frame" data-sp-slug="%s" style="%s"><iframe src="%s" title="%s" style="position:absolute;inset:0;display:block;width:100%%;height:100%%;border:0;background:#000;" loading="%s" allow="autoplay; fullscreen; clipboard-write"></iframe></div>',
        esc_attr($slug),
        $wrapper_style,
        esc_url($src),
        esc_attr($atts['title']),
        esc_attr($loading)
    );
}
