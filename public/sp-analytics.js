(() => {
  "use strict";

  function create(data, root) {
    const noop = () => {};
    const disabled = { connect: noop, slide: noop, refresh: noop, record: noop, download: noop, complete: noop };
    if (!data.analyticsProtocol || window.parent === window || !data.wpApiBase || !document.referrer ||
        typeof IntersectionObserver !== "function" || !/^[a-z0-9][a-z0-9-]{0,190}$/.test(data.slug)) {
      return disabled;
    }
    let host;
    try {
      const configured = new URL(data.wpApiBase);
      const referrer = new URL(document.referrer);
      const domain = (url) => url.hostname.replace(/^www\./, "");
      if (configured.protocol !== referrer.protocol || configured.port !== referrer.port ||
          domain(configured) !== domain(referrer)) return disabled;
      host = referrer.origin;
    } catch (_) {
      return disabled;
    }

    const channel = "slideshow-pro-analytics-v1";
    const seenImages = new Set();
    const seenVideos = new Set();
    const recorded = new Set();
    let granted = false;
    let visible = false;
    let current = null;
    let timer = null;
    let readyTimer = null;
    let imagesReported = 0;
    let videosReported = 0;

    function send(event, value) {
      if (!granted) return;
      window.parent.postMessage({ type: channel, slug: data.slug, event, value }, host);
    }

    function record(event) {
      if (!granted || !visible || document.hidden || recorded.has(event)) return;
      recorded.add(event);
      send(event);
    }

    function refresh() {
      window.clearTimeout(timer);
      if (!granted || !visible || document.hidden || !current) return;
      record("show_open");
      const shown = current;
      timer = window.setTimeout(() => {
        if (shown !== current || document.hidden || !shown.node.isConnected) return;
        const state = shown.state();
        if (!state.onStage) return;
        if (shown.type === "IMAGE" && shown.node.querySelector(".sp-image")?.naturalWidth > 0) {
          seenImages.add(shown.index);
        }
        if (shown.type === "VIDEO") {
          seenVideos.add(shown.index);
        }
        if (state.playing && (data.slides.length > 1 || shown.type === "VIDEO")) record("playback_start");
        flush(false);
      }, 500);
    }

    function flush(end) {
      if (!granted) return;
      if (seenImages.size > imagesReported) {
        send("viewed_images", seenImages.size - imagesReported);
        imagesReported = seenImages.size;
      }
      if (seenVideos.size > videosReported) {
        send("viewed_videos", seenVideos.size - videosReported);
        videosReported = seenVideos.size;
      }
      if (end && recorded.has("playback_start") && !recorded.has("playback_complete") && !recorded.has("playback_exit")) {
        recorded.add("playback_exit");
        send("playback_exit");
      }
    }

    function connect() {
      const hello = () => {
        window.parent.postMessage({ type: channel, slug: data.slug, event: "ready" }, host);
      };
      let attempts = 0;
      readyTimer = window.setInterval(() => {
        if (++attempts >= 20) window.clearInterval(readyTimer);
        else hello();
      }, 1000);
      window.addEventListener("message", (event) => {
        const message = event.data;
        if (event.source !== window.parent || event.origin !== host || message?.type !== channel ||
            message.slug !== data.slug || typeof message.granted !== "boolean") return;
        window.clearInterval(readyTimer);
        if (granted === message.granted) return;
        granted = message.granted;
        if (!granted) {
          seenImages.clear();
          seenVideos.clear();
          recorded.clear();
          imagesReported = 0;
          videosReported = 0;
        }
        refresh();
      });
      const observer = new IntersectionObserver(([entry]) => {
        visible = Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.25);
        refresh();
      }, { threshold: [0, 0.25] });
      observer.observe(root);
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) flush(false);
        refresh();
      });
      window.addEventListener("pagehide", (event) => {
        if (!event.persisted) flush(true);
      });
      hello();
    }

    return {
      connect,
      slide(index, type, node, state) {
        current = { index, type, node, state };
        refresh();
      },
      refresh,
      record,
      download(count) {
        if (!granted || !Number.isInteger(count) || count <= 0) return;
        send("files_transferred", count);
      },
      complete() {
        if (recorded.has("playback_start")) {
          record("playback_complete");
          flush(false);
        }
      }
    };
  }

  window.SlideshowProTelemetry = Object.freeze({ create });
})();
