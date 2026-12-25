(() => {
  "use strict";

  const channel = "slideshow-pro-analytics-v1";
  const endpoint = window.slideshowProAnalyticsEndpoint;
  if (!endpoint) return;

  const actions = {
    show_open: ["gallery.open", "show"],
    gallery_open: ["gallery.open", "overview"],
    playback_start: ["gallery.start", "playback"],
    playback_complete: ["gallery.end", "complete"],
    playback_exit: ["gallery.end", "exit"],
    viewed_images: ["gallery.images", "viewed"],
    viewed_videos: ["gallery.videos", "viewed"],
    share: ["gallery.share", "link"],
    fullscreen: ["gallery.fullscreen", "player"],
    download_click: ["download.click", "originals"],
    files_transferred: null,
  };
  const frames = new Map();
  let interval;

  function canTrack() {
    const config = window.dirschlAnalyticsConfig;
    if (config?.internal || config?.test || config?.testReason || window.dirschlAnalytics?.hasConsent?.() !== true) return false;
    try {
      return localStorage.getItem("dirschl.analytics.internal") !== "1";
    } catch (_) {
      return true;
    }
  }

  function store(slug, type, value) {
    if (!canTrack() || !Object.hasOwn(actions, type)) return false;
    fetch(endpoint, {
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ schema: 1, slug, event_type: type, value }),
      keepalive: true
    }).catch(() => {});
    return true;
  }

  window.slideshowProGalleryStats = Object.freeze({ canTrack, store });

  function slugFromSrc(src) {
    try {
      const url = new URL(src, window.location.href);
      const parts = url.pathname.split("/").filter(Boolean);
      const last = parts[parts.length - 1] || "";
      let candidate = "";
      if (last === "index.html" && parts.length >= 2) candidate = parts[parts.length - 2];
      else {
        const embedAt = parts.lastIndexOf("embed");
        if (embedAt >= 0) candidate = parts[embedAt + 1] || "";
      }
      return /^[a-z0-9][a-z0-9-]{0,190}$/.test(candidate) ? candidate : "";
    } catch (_) {
      return "";
    }
  }

  function frameSlug(iframe) {
    const declared = iframe.closest(".slideshow-pro-frame")?.dataset.spSlug;
    return declared || slugFromSrc(iframe.getAttribute("src") || iframe.src);
  }

  function findIframe(source) {
    return Array.from(document.querySelectorAll("iframe")).find((element) =>
      element.contentWindow === source && frameSlug(element)
    );
  }

  function allow(iframe, frame, granted) {
    iframe.contentWindow?.postMessage({ type: channel, slug: frame.slug, granted }, frame.origin);
    frame.granted = granted;
  }

  function sync() {
    const granted = canTrack();
    frames.forEach((frame, iframe) => {
      if (!iframe.isConnected) frames.delete(iframe);
      else if (frame.granted !== granted) allow(iframe, frame, granted);
    });
    if (!frames.size) {
      window.clearInterval(interval);
      interval = undefined;
    }
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (message?.type !== channel || !event.source) return;
    const iframe = findIframe(event.source);
    const slug = iframe ? frameSlug(iframe) : "";
    if (!iframe || !slug || message.slug !== slug || new URL(iframe.src).origin !== event.origin) return;

    let state = frames.get(iframe);
    if (message.event === "ready") {
      if (!state || state.origin !== event.origin || state.slug !== slug) {
        state = { origin: event.origin, slug, sent: new Set(), imageBatches: 0, videoBatches: 0 };
        frames.set(iframe, state);
      }
      allow(iframe, state, canTrack());
      if (!interval) interval = window.setInterval(sync, 500);
      return;
    }
    if (!state || !state.granted || !canTrack() || !Object.hasOwn(actions, message.event)) return;
    const type = message.event;
    const numeric = type === "viewed_images" || type === "viewed_videos" || type === "files_transferred";
    const value = numeric ? message.value : undefined;
    if (numeric && (!Number.isInteger(value) || value < 1 || value > 10000)) return;
    if (!numeric && state.sent.has(type)) return;
    if (type === "viewed_images" && state.imageBatches >= 100) return;
    if (type === "viewed_videos" && state.videoBatches >= 100) return;

    const action = actions[type];
    if (action) {
      const [name, defaultLabel] = action;
      const batched = (type === "viewed_images" && state.imageBatches > 0) ||
        (type === "viewed_videos" && state.videoBatches > 0);
      const label = batched ? "viewed-final" : defaultLabel;
      window.dirschlAnalytics.track(name, { product: "slideshow-pro", content: slug, name: label, value });
      if (type === "show_open" && window.dirschlAnalyticsConfig?.type === "news") {
        window.dirschlAnalytics.track("news.gallery", { product: "slideshow-pro", name: slug });
      }
    }
    if (type === "viewed_images") state.imageBatches++;
    if (type === "viewed_videos") state.videoBatches++;
    if (!numeric) state.sent.add(type);

    store(slug, type, value);
  });

  document.addEventListener("consent-transaction-complete", sync);
})();
