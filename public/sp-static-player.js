// Only the embedded YouTube frame talks to YouTube. Keep third-party scripts
// out of the show document, which may contain private media and access tokens.
const SlideshowYouTube = (() => {
  const origin = "https://www.youtube-nocookie.com";

  function connect(frame, videoId, notify, youtubeUrl) {
    const id = "slideshow-" + Math.random().toString(36).slice(2);
    let timer;
    let playbackTimer;
    let attempts = 0;
    let ready = false;
    let finished = false;
    let hideCaptionsOnStart = false;

    function send(event, payload = {}) {
      frame.contentWindow?.postMessage(JSON.stringify({ event, ...payload, channel: "widget", id }), origin);
    }
    function command(func, args = []) {
      send("command", { func, args });
    }
    function play() {
      if (!ready) return;
      clearTimeout(playbackTimer);
      command("unMute");
      command("playVideo");
      // Some browser and player combinations don't dispatch onAutoplayBlocked.
      playbackTimer = setTimeout(() => notify("waiting"), 4000);
    }
    function receive(event) {
      if (event.origin !== origin || event.source !== frame.contentWindow) return;
      let message;
      try {
        message = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }

      if (!message || message.id !== id) return;
      if (!ready && (message.event === "initialDelivery" || message.event === "onReady")) {
        ready = true;
        clearInterval(timer);
        command("addEventListener", ["onStateChange"]);
        command("addEventListener", ["onError"]);
        command("addEventListener", ["onAutoplayBlocked"]);
        play();
      }
      const state = message.event === "onStateChange" ? message.info : message.info?.playerState;
      if (state === 0 && !finished) {
        finished = true;
        clearTimeout(playbackTimer);
        notify("ended");
      } else if (state === 1) {
        clearTimeout(playbackTimer);
        if (hideCaptionsOnStart) {
          hideCaptionsOnStart = false;
          command("setOption", ["captions", "track", {}]);
        }
        notify("playing");
      } else if (state === 2) {
        notify("paused");
      }
      if (message.event === "onAutoplayBlocked" || message.event === "onError") {
        clearTimeout(playbackTimer);
        notify(message.event === "onAutoplayBlocked" ? "blocked" : "error");
      }
    }

    window.addEventListener("message", receive);
    const params = new URLSearchParams({
      enablejsapi: "1",
      playsinline: "1",
      controls: "0",
      fs: "0",
      rel: "0",
      origin: location.origin
    });
    if (youtubeUrl) {
      try {
        const options = new URL(youtubeUrl).searchParams;
        const captionPolicy = options.get("cc_load_policy");
        if (captionPolicy === "0" || captionPolicy === "1") {
          params.set("cc_load_policy", captionPolicy);
          hideCaptionsOnStart = captionPolicy === "0";
        }
        const language = options.get("cc_lang_pref");
        if (language) params.set("cc_lang_pref", language);
      } catch {
        // Continue with the video ID when there is no usable watch URL.
      }
    }
    frame.src = origin + "/embed/" + videoId + "?" + params;
    timer = setInterval(() => {
      if (++attempts > 40) {
        clearInterval(timer);
        notify("error");
        return;
      }
      send("listening");
    }, 250);

    return {
      play,
      pause() {
        clearTimeout(playbackTimer);
        command("pauseVideo");
      },
      disconnect() {
        clearInterval(timer);
        clearTimeout(playbackTimer);
        window.removeEventListener("message", receive);
      }
    };
  }

  return { connect };
})();

window.SlideshowYouTube = SlideshowYouTube;

(() => {
  const source = document.getElementById("sp-data");
  if (!source) return;
  const data = JSON.parse(source.textContent);
  const root = document.getElementById("sp-root");
  const stage = document.getElementById("sp-stage");
  const subtitle = document.getElementById("sp-subtitle");
  if (data.subtitleStyle) Object.assign(subtitle.style, data.subtitleStyle);
  const audio = document.getElementById("sp-audio");
  const actions = document.getElementById("sp-actions");
  const muteButton = document.getElementById("sp-mute");
  const shareButton = document.getElementById("sp-share");
  const downloadButton = document.getElementById("sp-download");
  const fullscreenButton = document.getElementById("sp-fullscreen");
  const gallery = document.getElementById("sp-gallery");
  const galleryGrid = document.getElementById("sp-gallery-grid");
  const downloadAllButton = document.getElementById("sp-download-all");
  const galleryStatus = document.getElementById("sp-gallery-status");
  const strip = document.getElementById("sp-strip");
  const stripTrack = document.getElementById("sp-strip-track");
  const videoControls = document.getElementById("sp-video-controls");
  const videoPlay = document.getElementById("sp-video-play");
  const videoPosition = document.getElementById("sp-video-position");
  const videoTime = document.getElementById("sp-video-time");
  const videoMute = document.getElementById("sp-video-mute");
  const videoGallery = document.getElementById("sp-video-gallery");
  const params = new URLSearchParams(location.search);
  const embedGrant = new URLSearchParams(location.hash.slice(1));
  const fit = params.get("fit") === "cover" ? "cover" : "contain";
  const autoplay = params.get("autoplay") !== "0";
  const shareEnabled = data.shareEnabled === true;
  const audioEnabled = data.audioEnabled === true;
  const client = window.SlideshowProClient || null;
  const verifiedDownloads = data.downloadEmailVerification === true || data.accessMode === "token_email";
  const telemetry = window.SlideshowProTelemetry?.create(data, root);
  const SETTLE_MS = 500;
  const STRIP_HIDE_MS = 1800;
  let softBlockUntil = 0;
  const expectedAccessToken = String(data.accessToken || "").trim();
  const accessStorageKey = data.mediaGate && expectedAccessToken && data.slug
    ? "sp-show-access:" + data.slug : "";
  const accessToken = resolveAccessToken();

  function rememberAccessToken(token) {
    if (!accessStorageKey || token !== expectedAccessToken) return;
    try {
      sessionStorage.setItem(accessStorageKey, token);
    } catch (_) {
      // A storage restriction must not prevent use of the token in this view.
    }
  }

  function resolveAccessToken() {
    const provided = (embedGrant.get("sp_embed_access") || params.get("access") || "").trim();
    if (!accessStorageKey) return provided;
    if (provided) {
      rememberAccessToken(provided);
      return provided;
    }
    try {
      const stored = sessionStorage.getItem(accessStorageKey);
      if (stored === expectedAccessToken) return stored;
      if (stored !== null) sessionStorage.removeItem(accessStorageKey);
    } catch (_) {
      // Ignore unavailable browser storage.
    }
    return "";
  }

  function escAttr(value) {
    return String(value || "").replace(/[&"<>]/g, (ch) =>
      ({ "&": "\u0026amp;", '"': "\u0026quot;", "<": "\u0026lt;", ">": "\u0026gt;" })[ch]
    );
  }

  function renderGate(options) {
    const needToken = !!options.needToken;
    const needEmail = !!options.needEmail;
    const keep = [];
    params.forEach((v, k) => {
      if (k !== "access" && k !== "session" && k !== "email" && v) {
        keep.push(
          '<input type="hidden" name="' + escAttr(k) + '" value="' + escAttr(v) + '"/>'
        );
      }
    });
    const tokenField = needToken
      ? '<input id="sp-gate-access" name="access" type="text" placeholder="Access token" value="' +
        escAttr(params.get("access") || "") +
        '" style="border:1px solid #334155;border-radius:8px;background:#020617;color:#e2e8f0;padding:10px 12px"/>'
      : "";
    const emailField = needEmail
      ? '<input id="sp-gate-email" type="email" placeholder="Email for magic link" style="border:1px solid #334155;border-radius:8px;background:#020617;color:#e2e8f0;padding:10px 12px"/><button id="sp-gate-magic" type="button" style="border:1px solid #475569;border-radius:8px;background:#1e293b;color:#f8fafc;padding:10px 12px;cursor:pointer">Send magic link</button><p id="sp-gate-msg" style="margin:0;font-size:12px;color:#94a3b8"></p>'
      : "";
    const submit = needEmail
      ? ""
      : '<button type="submit" style="border:1px solid #475569;border-radius:8px;background:#1e293b;color:#f8fafc;padding:10px 12px;cursor:pointer">Open</button>';
    document.body.innerHTML =
      '<main style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;text-align:center"><form id="sp-gate-form" method="GET" style="width:100%;max-width:22rem;display:grid;gap:12px;border:1px solid #334155;border-radius:16px;background:#0f172a;padding:16px"><h1 style="margin:0;font-size:18px">Protected show</h1>' +
      tokenField +
      emailField +
      keep.join("") +
      submit +
      "</form></main>";
    if (needEmail) {
      const magic = document.getElementById("sp-gate-magic");
      const msg = document.getElementById("sp-gate-msg");
      magic.onclick = async () => {
        const email = (document.getElementById("sp-gate-email").value || "").trim();
        const access = needToken
          ? ((document.getElementById("sp-gate-access") || {}).value || "").trim()
          : accessToken;
        if (!email) {
          msg.textContent = "Email required";
          return;
        }
        if (!client) {
          msg.textContent = "Client helper missing";
          return;
        }
        magic.disabled = true;
        msg.textContent = "Sending…";
        try {
          const result = await client.requestMagicLink(
            data,
            email,
            access,
            location.href.split("#")[0],
            window.parent !== window ? params.get("sp_return_page") : null
          );
          if (result.ok) rememberAccessToken(access);
          msg.textContent = result.message || "Check your inbox.";
        } catch (error) {
          msg.textContent = error && error.message ? error.message : "Failed";
        }
        magic.disabled = false;
      };
    }
  }

  let downloadViewSession;
  let initializePrivateGallery;
  let privateGalleryAccess;
  let privateGalleryRequested = false;

  if (params.get("sp_gallery_bridge") === "1" && window.parent !== window && data.wpApiBase) {
    const galleryParentOrigin = new URL(data.wpApiBase, location.href).origin;
    window.addEventListener("message", event => {
      if (event.source !== window.parent || event.origin !== galleryParentOrigin
        || event.data?.type !== "sp-gallery-access-request" || event.data.slug !== data.slug) return;
      privateGalleryRequested = true;
      if (privateGalleryAccess) replyToPrivateGallery();
    });

    function replyToPrivateGallery() {
      window.parent.postMessage({ type: "sp-gallery-access", slug: data.slug, ...privateGalleryAccess }, galleryParentOrigin);
    }
    initializePrivateGallery = function () {
      if (data.accessMode === "token_email" && downloadViewSession) privateGalleryAccess = { session: downloadViewSession };
      else if (data.accessMode === "token" && accessToken) privateGalleryAccess = { access: accessToken };
      if (privateGalleryRequested && privateGalleryAccess) replyToPrivateGallery();
    };
  }

  async function passGate() {
    if (!data.mediaGate) return true;
    const tokenOk = !expectedAccessToken || accessToken === expectedAccessToken;
    const needsEmail = data.accessMode === "token_email";
    const session = needsEmail && client ? await client.ensureEmailAccess(data) : null;
    // The server binds a confirmed viewing session to the current token and show.
    if (!tokenOk && !session?.viewAccessCurrent) {
      renderGate({ needToken: true, needEmail: needsEmail });
      return false;
    }
    if (needsEmail && !session?.ok) {
      renderGate({ needToken: false, needEmail: true });
      return false;
    }
    if (needsEmail) downloadViewSession = session.session;
    return true;
  }

  const prepared = new Map();
  const fullReady = new Set();
  let index = 0;
  let timer = null;
  let subtitleTimer = null;
  let controlsTimer = null;
  let settleTimer = null;
  let stripHideTimer = null;
  let paused = !autoplay;
  let pausedBeforeScrub = paused;
  let scrubbing = false;
  let useThumbPreview = false;
  let pausedBeforeGallery = false;
  let galleryOpen = false;
  let track = 0;
  let muted = !!data.mutedByDefault;
  let videoControlsTimer = null;
  let videoPositionPointer = null;
  let videoMuted = muted;
  let videoVolume = 1;
  let suppressGalleryUntil = 0;
  let activeNode = null;
  let renderVersion = 0;
  let cssFullscreen = false;

  muteButton.classList.toggle("sp-hidden", !audioEnabled || !data.tracks.length);
  function verifiedDownloadUrl(slide) {
    if (!data.wpApiBase || !data.slug) return null;
    let url;
    try {
      url = new URL(data.wpApiBase);
    } catch (_) {
      return null;
    }
    if (!["https:", "http:"].includes(url.protocol)) return null;
    url.pathname = url.pathname.replace(/\/?$/, "/");
    url.search = "";
    url.hash = "";
    url.searchParams.set("sp_download", data.slug);
    url.searchParams.set("sp_inline", "1");
    if (slide) {
      const file = String(slide.src || "").split("/").pop();
      if (!/^[a-zA-Z0-9._-]+$/.test(file)) return null;
      url.searchParams.set("image", file);
    }
    if ((data.accessMode === "token" || data.accessMode === "token_email") && accessToken) {
      url.searchParams.set("access", accessToken);
    }
    return url.href;
  }

  function downloadHref(slide) {
    if (!data.downloadsEnabled || !slide) return null;
    if (verifiedDownloads) {
      return slide.protectedOriginal || slide.original ? verifiedDownloadUrl(slide) : null;
    }
    return slide.original || null;
  }

  function configureDownloadLink(link, href, filename) {
    link.href = verifiedDownloads ? "#sp-root" : href;
    if (verifiedDownloads) link.removeAttribute("download");
    else link.setAttribute("download", filename || "");
  }

  const verifiedFolder = verifiedDownloads && data.downloadsEnabled && data.slides.some(downloadHref)
    ? verifiedDownloadUrl() : null;
  downloadAllButton.classList.toggle("sp-hidden", verifiedDownloads ? !verifiedFolder : !(data.downloadsEnabled && client));
  if (verifiedFolder) downloadAllButton.textContent = "Alle Originale herunterladen";

  let verifiedState;
  let verifiedRequest;
  let currentDownload;
  let pendingFolder;
  let downloadBusy = false;
  let downloadPanel;
  let downloadNotice;
  const downloadOrigin = verifiedFolder ? new URL(verifiedFolder).origin : null;

  function reportInlineDownload(message) {
    if (!downloadNotice) {
      downloadNotice = document.createElement("p");
      downloadNotice.setAttribute("role", "status");
      downloadNotice.style.cssText = "position:absolute;z-index:40;inset-block-start:4.75rem;inset-inline-start:1rem;width:max-content;max-width:min(26rem,calc(100% - 2rem));box-sizing:border-box;overflow-wrap:anywhere;margin:0;padding:.35rem .65rem;border-radius:.5rem;background:rgba(0,0,0,.8);color:#fff;font:14px/1.4 system-ui,sans-serif;pointer-events:none";
      root.appendChild(downloadNotice);
    }
    downloadNotice.hidden = !message;
    downloadNotice.textContent = message;
  }

  function loadVerifiedState() {
    if (!verifiedRequest) {
      verifiedRequest = client.protectedDownloadApi(verifiedFolder, null, downloadViewSession)
        .catch((error) => {
          // Older WordPress versions can reject the session header on cross-origin embeds.
          if (!downloadViewSession || !(error instanceof TypeError)) throw error;
          return client.protectedDownloadApi(verifiedFolder).then((state) => {
            downloadViewSession = undefined;
            return state;
          });
        })
        .then((state) => {
          if (!Array.isArray(state.files)) downloadViewSession = undefined;
          verifiedState = state;
          return state;
        })
        .finally(() => { verifiedRequest = null; });
    }
    return verifiedRequest;
  }

  function showDownloadGate() {
    if (!downloadPanel) {
      downloadPanel = document.createElement("div");
      downloadPanel.setAttribute("role", "dialog");
      downloadPanel.setAttribute("aria-label", "Download per E-Mail bestätigen");
      downloadPanel.style.cssText = "position:absolute;inset:0;z-index:45;background:rgba(0,0,0,.82);display:grid;place-items:center;overflow:auto;color:#fff;padding:.8rem;font:14px/1.45 system-ui,sans-serif";
      downloadPanel.innerHTML = '<div style="width:min(100%,26rem);padding:1rem;border-radius:.65rem;background:#111827">' +
        '<button type="button" aria-label="Schließen" style="float:right">×</button>' +
        '<strong>Download per E-Mail bestätigen</strong>' +
        '<form style="display:grid;gap:.45rem;margin-top:.7rem"><label for="sp-inline-email">E-Mail-Adresse</label>' +
        '<input id="sp-inline-email" type="email" autocomplete="email" required maxlength="191">' +
        '<button type="submit">Code senden</button></form>' +
        '<form hidden style="margin-top:.7rem"><label for="sp-inline-code">Bestätigungscode aus der E-Mail</label>' +
        '<input id="sp-inline-code" type="text" autocomplete="one-time-code" pattern="[A-Za-z0-9]{12}" maxlength="12" required> ' +
        '<button type="submit">Code bestätigen</button></form><p role="status"></p></div>';
      const emailForm = downloadPanel.querySelectorAll("form")[0];
      const codeForm = downloadPanel.querySelectorAll("form")[1];
      const message = downloadPanel.querySelector("p");
      downloadPanel.querySelector("button").onclick = () => { downloadPanel.style.display = "none"; };
      downloadPanel.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Escape") downloadPanel.style.display = "none";
      });
      emailForm.onsubmit = async (event) => {
        event.preventDefault();
        const submit = emailForm.querySelector("button");
        submit.disabled = true;
        try {
          const result = await client.protectedDownloadApi(verifiedFolder, {
            _wpnonce: verifiedState.nonce, action: "request", email: emailForm.querySelector("input").value
          });
          if (Array.isArray(result.files)) {
            verifiedState = result;
            downloadPanel.style.display = "none";
            await startInlineDownload(currentDownload);
            return;
          }
          message.textContent = result.message;
          codeForm.hidden = false;
          codeForm.querySelector("input").focus();
        } catch (error) {
          message.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      };
      codeForm.onsubmit = async (event) => {
        event.preventDefault();
        const submit = codeForm.querySelector("button");
        submit.disabled = true;
        try {
          const result = await client.protectedDownloadApi(verifiedFolder, {
            _wpnonce: verifiedState.nonce, action: "verify", code: codeForm.querySelector("input").value.trim()
          });
          if (!Array.isArray(result.files)) throw new Error("Die E-Mail-Freigabe konnte nicht bestätigt werden.");
          verifiedState = result;
          downloadPanel.style.display = "none";
          await startInlineDownload(currentDownload);
        } catch (error) {
          message.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      };
      root.appendChild(downloadPanel);
    }
    downloadPanel.style.display = "grid";
    downloadPanel.querySelector("input").focus();
  }

  if (verifiedFolder && params.get("sp_parent_folder") === "1" && window.parent !== window) {
    window.addEventListener("message", (event) => {
      const result = event.data;
      if (!pendingFolder || event.source !== window.parent || event.origin !== downloadOrigin
        || result?.type !== "sp-protected-folder-result" || result.id !== pendingFolder.id) return;
      clearTimeout(pendingFolder.timer);
      if (result.status === "started" || result.status === "progress") {
        if (typeof result.message === "string") reportInlineDownload(result.message);
        return;
      }
      const request = pendingFolder;
      pendingFolder = null;
      if (result.status === "error") request.reject(new Error(result.message || "Der Ordnerdownload ist fehlgeschlagen."));
      else {
        if (result.status === "done" && Number.isInteger(result.count)) telemetry?.download(result.count);
        request.resolve(result.status);
      }
    });
  }

  function requestParentFolder() {
    return new Promise((resolve, reject) => {
      const id = "sp-" + Date.now();
      pendingFolder = { id, resolve, reject, timer: setTimeout(() => {
        pendingFolder = null;
        resolve("unsupported");
      }, 1200) };
      window.parent.postMessage({ type: "sp-protected-folder", slug: data.slug, id, viewSession: downloadViewSession }, downloadOrigin);
    });
  }

  async function transferInlineDownload(key, state) {
    if (key) {
      const file = state.files.find((entry) => entry.key === key);
      if (!file) throw new Error("Dieses Original ist nicht mehr verfügbar.");
      reportInlineDownload("Lade …");
      await client.downloadVerifiedFile(file, downloadOrigin, downloadViewSession);
      telemetry?.download(1);
      return;
    }
    if (client.canUseDirectoryPicker()) {
      await client.downloadVerifiedOriginals(state, reportInlineDownload, {
        origin: downloadOrigin, viewSession: downloadViewSession, onTransferred: (count) => telemetry?.download(count)
      });
      return;
    }
    if (params.get("sp_parent_folder") === "1" && window.parent !== window) {
      const outcome = await requestParentFolder();
      if (outcome !== "unsupported") return;
    }
    let count = 0;
    for (const file of state.files) {
      reportInlineDownload((count + 1) + "/" + state.files.length + " · " + file.name);
      await client.downloadVerifiedFile(file, downloadOrigin, downloadViewSession);
      count++;
    }
    if (count) telemetry?.download(count);
  }

  async function startInlineDownload(key = "") {
    if (!client || !verifiedFolder || downloadBusy) return;
    currentDownload = key;
    downloadBusy = true;
    reportInlineDownload("");
    try {
      const state = verifiedState || await loadVerifiedState();
      if (!Array.isArray(state.files)) {
        showDownloadGate();
        return;
      }
      await transferInlineDownload(key, state);
      reportInlineDownload("");
    } catch (error) {
      if (error.status === 403 || error.status === 401) verifiedState = null;
      reportInlineDownload(error.name === "AbortError" ? "" : (error.message || "Download fehlgeschlagen."));
    } finally {
      downloadBusy = false;
    }
  }

  function updateDownloadButton() {
    const slide = data.slides[index];
    const href = downloadHref(slide);
    if (!href) {
      downloadButton.classList.add("sp-hidden");
      downloadButton.removeAttribute("href");
      downloadButton.removeAttribute("download");
      return;
    }
    downloadButton.classList.remove("sp-hidden");
    configureDownloadLink(downloadButton, href, slide.originalName);
  }

  function clear() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function revealControls() {
    root.classList.remove("sp-controls-hidden");
    clearTimeout(controlsTimer);
    controlsTimer = galleryOpen ? null : setTimeout(() => {
      controlsTimer = null;
      root.classList.add("sp-controls-hidden");
      if (actions?.contains(document.activeElement)) root.focus({ preventScroll: true });
    }, 1800);
  }

  function activeVideo() {
    return activeNode?.tagName === "VIDEO" ? activeNode : null;
  }

  function clockLabel(time) {
    const seconds = Number.isFinite(time) ? Math.floor(time) : 0;
    return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  }

  function updateVideoControls() {
    const video = activeVideo();
    if (!video || !videoControls) return;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    videoPosition.disabled = !duration;
    videoPosition.max = String(duration);
    videoPosition.value = String(video.currentTime);
    videoTime.textContent = clockLabel(video.currentTime) + " / " + clockLabel(duration);
    videoPlay.textContent = video.paused ? "▶" : "❚❚";
    videoPlay.setAttribute("aria-label", video.paused ? "Video abspielen" : "Video pausieren");
    videoMute.textContent = video.muted || video.volume === 0 ? "🔇" : "🔊";
    videoMute.setAttribute("aria-label", video.muted || video.volume === 0 ? "Videoton einschalten" : "Videoton ausschalten");
  }

  function hideVideoControls() {
    clearTimeout(videoControlsTimer);
    videoControlsTimer = null;
    videoPositionPointer = null;
    const hadFocus = videoControls?.contains(document.activeElement);
    videoControls?.classList.add("sp-hidden");
    root.classList.remove("sp-video-ui");
    if (hadFocus) root.focus({ preventScroll: true });
  }

  function restartVideoControlsTimer() {
    clearTimeout(videoControlsTimer);
    videoControlsTimer = videoPositionPointer === null
      ? setTimeout(hideVideoControls, 3000)
      : null;
  }

  function revealVideoControls() {
    if (!videoControls || !activeVideo() || galleryOpen) return;
    videoControls.classList.remove("sp-hidden");
    root.classList.add("sp-video-ui");
    // The filmstrip is for changing slides. Give the video controls the space
    // as soon as the viewer starts interacting with the video itself.
    strip?.classList.add("sp-hidden");
    updateVideoControls();
    revealControls();
    restartVideoControlsTimer();
  }

  function restoreVideoSound() {
    const video = activeVideo();
    // An autoplay rejection mutes the element without changing the viewer's preference.
    if (!video || paused || scrubbing || galleryOpen || videoMuted || !video.muted || video.volume === 0) return false;
    video.muted = false;
    playVideo(video);
    return true;
  }

  function activateStage() {
    if (restoreVideoSound() || (activeVideo() && videoControls?.classList.contains("sp-hidden"))) {
      revealVideoControls();
      return;
    }
    openGallery(false);
  }

  function playVideo(video) {
    video.play().catch((error) => {
      // Browsers may block autoplay with sound before a viewer gesture.
      if (error.name !== "NotAllowedError" || video !== activeNode || paused || scrubbing || video.muted) return;
      video.muted = true;
      video.play().catch(() => {});
    });
  }

  function releaseVideo(video) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }

  videoPosition?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    videoPosition.setPointerCapture(event.pointerId);
    videoPositionPointer = event.pointerId;
    restartVideoControlsTimer();
  });
  const releaseVideoPosition = (event) => {
    if (videoPositionPointer === null || (event.pointerId !== undefined && event.pointerId !== videoPositionPointer)) return;
    videoPositionPointer = null;
    restartVideoControlsTimer();
  };
  window.addEventListener("pointerup", releaseVideoPosition, true);
  window.addEventListener("pointercancel", releaseVideoPosition, true);
  window.addEventListener("blur", releaseVideoPosition);
  videoPosition?.addEventListener("lostpointercapture", releaseVideoPosition);
  videoControls?.addEventListener("pointerdown", revealVideoControls);
  videoControls?.addEventListener("focusin", revealVideoControls);
  videoControls?.addEventListener("keydown", revealVideoControls);
  videoPlay?.addEventListener("click", togglePause);
  videoPosition?.addEventListener("input", () => {
    const video = activeVideo();
    if (video) video.currentTime = Number(videoPosition.value);
  });
  videoMute?.addEventListener("click", () => {
    const video = activeVideo();
    if (!video) return;
    videoMuted = !(video.muted || video.volume === 0);
    if (!videoMuted && videoVolume === 0) videoVolume = 0.5;
    video.volume = videoVolume;
    video.muted = videoMuted;
    if (!videoMuted && !paused && !scrubbing) playVideo(video);
  });
  videoGallery?.addEventListener("click", () => openGallery(true));

  function label(slide) {
    return slide.subtitle || "";
  }

  function schedule(ms) {
    clear();
    if (!paused && !scrubbing && data.slides.length > 1 && data.slides[index]?.type !== "VIDEO") {
      timer = setTimeout(() => go(1, { scrub: false }), Math.max(1000, ms || data.defaultSlideMs));
    }
  }

  function normalizedIndex(value) {
    return (value + data.slides.length) % data.slides.length;
  }

  function waitDecoded(img) {
    if (!img) return Promise.resolve();
    const run = () =>
      typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();
    if (img.complete && img.naturalWidth) return run();
    return new Promise((resolve) => {
      const done = () => resolve(run());
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    });
  }

  function attachBlur(wrap, slide) {
    if (!(data.blurEdges && fit !== "cover")) return;
    const bg = document.createElement("img");
    bg.className = "sp-blur-bg";
    bg.alt = "";
    bg.decoding = "async";
    bg.src = slide.src;
    wrap.insertBefore(bg, wrap.firstChild);
  }

  function attachWatermark(wrap) {
    if (!data.watermarkUrl) return;
    const mark = document.createElement("img");
    mark.className = "sp-watermark";
    mark.alt = "";
    mark.src = data.watermarkUrl;
    mark.style.left = (Number(data.watermarkX ?? 0.85)) * 100 + "%";
    mark.style.top = (Number(data.watermarkY ?? 0.85)) * 100 + "%";
    mark.style.opacity = String(data.watermarkOpacity ?? 1);
    mark.style.width = (Number(data.watermarkScale) || 0.18) * 100 + "%";
    wrap.appendChild(mark);
  }

  function cacheKey(slideIndex, quality) {
    return normalizedIndex(slideIndex) + ":" + quality;
  }

  let youtubeVisible = typeof IntersectionObserver === "undefined";
  let youtubeConnection;
  function playYouTube(node, slide, manual = false) {
    if (!node || !slide?.youtubeId || node.querySelector(".sp-youtube-frame")) return;
    audio.pause();
    const frame = document.createElement("iframe");
    frame.className = "sp-youtube-frame";
    frame.title = slide.subtitle || "YouTube";
    frame.referrerPolicy = "origin";
    frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    frame.allowFullscreen = true;
    const start = node.querySelector(".sp-youtube-start");
    if (start) start.hidden = true;
    node.appendChild(frame);
    youtubeConnection = SlideshowYouTube.connect(frame, slide.youtubeId, (state) => {
      if (node !== activeNode || !node.contains(frame)) return;
      if (state === "blocked" && !manual) {
        node.dataset.youtubeBlocked = "true";
        stopYouTube(node);
        return;
      }
      if (state === "ended" && !paused && !galleryOpen && !scrubbing) {
        stopYouTube(node);
        go(1, { scrub: false });
      }
    }, slide.youtubeUrl);
  }

  function startVisibleYouTube() {
    const slide = data.slides[index];
    if (slide?.youtubeId && activeNode?.dataset.youtubeId === slide.youtubeId &&
        !activeNode.dataset.youtubeBlocked && !paused && !scrubbing && !galleryOpen && !document.hidden && youtubeVisible) {
      playYouTube(activeNode, slide);
    }
  }

  function makeYouTubeSlide(slide) {
    const wrap = document.createElement("div");
    wrap.className = "sp-media sp-slide-wrap";
    wrap.dataset.youtubeId = slide.youtubeId;
    if (slide.thumb) {
      const poster = document.createElement("img");
      poster.src = slide.thumb;
      poster.alt = "";
      poster.className = "sp-image sp-youtube-poster";
      wrap.appendChild(poster);
    }

    const start = document.createElement("button");
    start.className = "sp-youtube-start";
    start.type = "button";
    start.dataset.youtubeControl = "";
    start.setAttribute("aria-label", "YouTube-Video mit Ton starten");
    start.appendChild(document.createElement("span")).textContent = "▶";
    start.onclick = () => {
      if (wrap !== activeNode || galleryOpen) return;
      paused = false;
      playYouTube(wrap, slide, true);
    };
    wrap.appendChild(start);
    return wrap;
  }

  function stopYouTube(node) {
    const frame = node?.querySelector(".sp-youtube-frame");
    if (!frame) return;
    youtubeConnection?.disconnect();
    youtubeConnection = undefined;
    frame.remove();
    const start = node.querySelector(".sp-youtube-start");
    if (start) start.hidden = false;
  }

  if (typeof IntersectionObserver !== "undefined" && data.slides.some((slide) => slide.youtubeId)) {
    const youtubeObserver = new IntersectionObserver(([entry]) => {
      youtubeVisible = entry.isIntersecting && entry.intersectionRatio > 0.5;
      if (youtubeVisible) startVisibleYouTube();
    }, { threshold: [0.5, 0.51] });
    youtubeObserver.observe(stage);
    document.addEventListener("visibilitychange", startVisibleYouTube);
  }

  function prepareSlideAt(slideIndex, quality) {
    const preparedIndex = normalizedIndex(slideIndex);
    const key = cacheKey(preparedIndex, quality);
    if (prepared.has(key)) return prepared.get(key);
    const slide = data.slides[preparedIndex];
    const promise = new Promise((resolve) => {
      if (slide.type === "IMAGE") {
        const image = document.createElement("img");
        image.alt = slide.alt || label(slide);
        image.className = "sp-image";
        image.style.objectFit = slide.fit === "cover" ? "cover" : fit;
        image.decoding = "async";
        const useThumb = quality === "thumb" && slide.thumb;
        if (!useThumb && slide.srcSet) {
          image.srcset = slide.srcSet;
          image.sizes = "100vw";
        }
        image.src = useThumb ? slide.thumb : slide.src;
        waitDecoded(image).then(() => {
          if (!useThumb) fullReady.add(preparedIndex);
          const wrap = document.createElement("div");
          wrap.className = "sp-media sp-slide-wrap";
          wrap.dataset.quality = useThumb ? "thumb" : "full";
          if (!useThumb && slide.fit !== "cover") attachBlur(wrap, slide);
          wrap.appendChild(image);
          attachWatermark(wrap);
          resolve(wrap);
        });
      } else if (slide.type === "VIDEO" && /^[\w-]{11}$/.test(slide.youtubeId || "")) {
        resolve(makeYouTubeSlide(slide));
      } else if (slide.type === "VIDEO") {
        if (quality === "thumb") {
          const wrap = document.createElement("div");
          wrap.className = "sp-media sp-slide-wrap";
          if (slide.thumb) {
            const poster = document.createElement("img");
            poster.src = slide.thumb;
            poster.alt = slide.alt || label(slide);
            poster.className = "sp-image";
            poster.style.objectFit = fit;
            wrap.appendChild(poster);
          }
          resolve(wrap);
          return;
        }
        const node = document.createElement("video");
        if (slide.thumb) node.poster = slide.thumb;
        node.className = "sp-media sp-video";
        node.style.objectFit = fit;
        node.playsInline = true;
        node.preload = "metadata";
        // A prepared video stays idle until its slide is on stage.
        resolve(node);
      } else if (slide.type === "TEXT") {
        const node = document.createElement("div");
        node.className =
          "sp-media sp-text" + (slide.html || (slide.blocks && slide.blocks.length) ? " sp-custom" : "");
        if (slide.blocks && slide.blocks.length) {
          node.style.padding = "0";
          node.innerHTML = "";
          const canvas = document.createElement("div");
          canvas.style.cssText = "position:relative;width:100%;height:100%;background:#000;";
          slide.blocks.forEach((block) => {
            const box = document.createElement("div");
            const align =
              block.align === "left" ? "flex-start" : block.align === "right" ? "flex-end" : "center";
            box.style.cssText =
              "position:absolute;left:" +
              Number(block.x || 0) * 100 +
              "%;top:" +
              Number(block.y || 0) * 100 +
              "%;width:" +
              Number(block.w || 0.8) * 100 +
              "%;height:" +
              Number(block.h || 0.3) * 100 +
              "%;display:flex;align-items:center;justify-content:" +
              align +
              ";text-align:" +
              (block.align || "center") +
              ";color:" +
              (block.color || "#fff") +
              ";font-size:clamp(14px," +
              Math.max(1.2, (Number(block.fontSize) || 42) / 24) +
              "vw," +
              (Number(block.fontSize) || 42) +
              "px);font-weight:" +
              (block.fontWeight || "normal") +
              ";white-space:pre-wrap;overflow:hidden;padding:.4em;box-sizing:border-box;line-height:1.25";
            box.textContent = block.text || "";
            canvas.appendChild(box);
          });
          node.appendChild(canvas);
        } else {
          if (slide.css) {
            const style = document.createElement("style");
            style.textContent = slide.css;
            node.appendChild(style);
          }
          if (slide.html) {
            const content = document.createElement("div");
            content.style.width = "100%";
            content.style.height = "100%";
            content.innerHTML = slide.html;
            node.appendChild(content);
          } else node.textContent = slide.text || "";
        }
        resolve(node);
      } else {
        const node = document.createElement("a");
        node.className = "sp-media sp-link";
        node.href = slide.url || "#";
        node.target = "_top";
        node.rel = "noopener";
        node.textContent = slide.text || "Weiter";
        resolve(node);
      }
    });
    prepared.set(key, promise);
    return promise;
  }

  function preferredQuality(slideIndex) {
    const preparedIndex = normalizedIndex(slideIndex);
    const slide = data.slides[preparedIndex];
    if (slide?.type === "VIDEO" && !slide.youtubeId && useThumbPreview) return "thumb";
    if (!slide || slide.type !== "IMAGE") return "full";
    if (!useThumbPreview) return "full";
    if (fullReady.has(preparedIndex)) return "full";
    if (slide.thumb) return "thumb";
    return "full";
  }

  function preloadAround() {
    if (data.slides.length < 2) return;
    const nextWanted = normalizedIndex(index + 1);
    const prevWanted = normalizedIndex(index - 1);
    prepareSlideAt(nextWanted, data.slides[nextWanted].type === "VIDEO" ? "thumb" : "full");
    prepareSlideAt(prevWanted, "thumb");
    if (data.slides[index].type === "IMAGE") prepareSlideAt(index, "full");
    const keep = new Set([
      cacheKey(index, "full"),
      cacheKey(index, "thumb"),
      cacheKey(nextWanted, "full"),
      cacheKey(nextWanted, "thumb"),
      cacheKey(prevWanted, "full"),
      cacheKey(prevWanted, "thumb")
    ]);
    prepared.forEach((_value, key) => {
      if (!keep.has(key)) prepared.delete(key);
    });
  }

  function buildStrip() {
    if (!stripTrack) return;
    stripTrack.innerHTML = "";
    data.slides.forEach((slide, slideIndex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sp-strip-item" + (slideIndex === index ? " active" : "");
      btn.dataset.index = String(slideIndex);
      btn.setAttribute("aria-label", "Slide " + (slideIndex + 1));
      if (slide.thumb || (slide.src && slide.type === "IMAGE")) {
        const image = document.createElement("img");
        image.src = slide.thumb || slide.src;
        image.alt = "";
        btn.appendChild(image);
      } else {
        btn.textContent = slide.type === "VIDEO" ? "Video" : slide.type === "TEXT" ? "Text" : "Link";
      }
      btn.onclick = () => {
        beginScrub();
        index = slideIndex;
        render();
      };
      stripTrack.appendChild(btn);
    });
  }

  function updateStrip() {
    if (!strip || !stripTrack) return;
    if (scrubbing) strip.classList.remove("sp-hidden");
    Array.from(stripTrack.children).forEach((child, slideIndex) => {
      child.classList.toggle("active", slideIndex === index);
    });
    const active = stripTrack.querySelector(".active");
    if (active && typeof active.scrollIntoView === "function") {
      active.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }

  function clearScrubTimers() {
    if (settleTimer) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    if (stripHideTimer) {
      clearTimeout(stripHideTimer);
      stripHideTimer = null;
    }
  }

  function beginScrub() {
    clearScrubTimers();
    if (!scrubbing) {
      pausedBeforeScrub = paused;
      scrubbing = true;
    }
    paused = true;
    clear();
    activeVideo()?.pause();
    stopYouTube(activeNode);
    audio.pause();
    hideVideoControls();
    useThumbPreview = true;
    if (strip) strip.classList.remove("sp-hidden");
    revealControls();
    settleTimer = setTimeout(() => {
      useThumbPreview = false;
      settleTimer = null;
      scrubbing = false;
      paused = pausedBeforeScrub;
      render({ upgrade: true });
      if (data.slides[index]?.type === "VIDEO") {
        strip?.classList.add("sp-hidden");
      } else {
        stripHideTimer = setTimeout(() => {
          strip?.classList.add("sp-hidden");
          stripHideTimer = null;
        }, STRIP_HIDE_MS);
      }
    }, SETTLE_MS);
  }

  async function render(options) {
    clear();
    const version = ++renderVersion;
    const slideIndex = index;
    const slide = data.slides[slideIndex];
    if (!slide) return;
    const quality = preferredQuality(slideIndex);
    const node = await prepareSlideAt(slideIndex, quality);
    if (version !== renderVersion || slideIndex !== index) return;
    const previous = activeNode;
    if (previous !== node) {
      if (previous?.tagName === "VIDEO") releaseVideo(previous);
      hideVideoControls();
      stopYouTube(previous);
      if (previous?.dataset.youtubeBlocked) delete previous.dataset.youtubeBlocked;
    }
    const transitionMs = Math.max(0, Number(slide.transitionMs ?? data.transitionMs) || 700);
    const upgrading = !!(options && options.upgrade);
    const blockSoft = isFullscreenActive() || Date.now() < softBlockUntil;
    const useSoft =
      data.blendMode === "SOFT" &&
      !!previous &&
      transitionMs > 0 &&
      quality === "full" &&
      (upgrading || !useThumbPreview) &&
      slide.type !== "VIDEO" &&
      !blockSoft;
    if (node.tagName === "VIDEO") {
      if (previous !== node) {
        node.muted = videoMuted;
        node.volume = videoVolume;
      }
      node.onended = () => {
        if (node !== activeNode || paused || scrubbing) return;
        go(1, { scrub: false });
      };
      node.onplaying = () => { telemetry?.refresh(); updateVideoControls(); };
      node.onpause = updateVideoControls;
      node.onloadedmetadata = updateVideoControls;
      node.ontimeupdate = updateVideoControls;
      node.onvolumechange = updateVideoControls;
    }
    if (useSoft) {
      node.classList.remove("ready");
      node.style.removeProperty("opacity");
      node.style.removeProperty("transition");
      node.classList.add("sp-soft");
      node.style.setProperty("--sp-transition", transitionMs + "ms");
      stage.appendChild(node);
      const activateSoft = () => {
        if (activeNode !== node) return;
        node.classList.add("ready");
        node.style.opacity = "1";
      };
      requestAnimationFrame(() => requestAnimationFrame(activateSoft));
      // Failsafe: fullscreen/resize can stall opacity transitions at 0.
      window.setTimeout(activateSoft, Math.min(120, Math.max(32, transitionMs / 4)));
      window.setTimeout(() => {
        if (previous && previous !== activeNode) previous.remove();
      }, transitionMs + 80);
    } else {
      node.classList.remove("sp-soft");
      node.classList.add("ready");
      node.style.transition = "none";
      node.style.opacity = "1";
      stage.appendChild(node);
      if (previous && previous !== node) previous.remove();
      requestAnimationFrame(() => {
        if (activeNode === node) node.style.removeProperty("transition");
      });
    }
    activeNode = node;
    startVisibleYouTube();
    telemetry?.slide(slideIndex, slide.type, node, () => ({
      onStage: !galleryOpen && activeNode === node,
      playing: !paused && !scrubbing && (node.tagName !== "VIDEO" || !node.paused)
    }));
    if (node.tagName === "VIDEO") {
      if (previous !== node) node.src = slide.src;
      if (!paused) playVideo(node);
      updateVideoControls();
    }
    syncMusic();
    if (previous !== node) {
      clearTimeout(subtitleTimer);
      subtitle.textContent = data.subtitlesEnabled ? label(slide) : "";
      subtitle.classList.toggle("sp-hidden", !subtitle.textContent);
      if (slide.type === "VIDEO" && subtitle.textContent) {
        const displayMs = Math.max(1000, Number(slide.durationMs ?? data.defaultSlideMs) || 5000);
        subtitleTimer = setTimeout(() => subtitle.classList.add("sp-hidden"), displayMs);
      }
    }
    updateDownloadButton();
    updateStrip();
    schedule(slide.durationMs);
    preloadAround();
  }

  function go(delta, options) {
    const scrub = !options || options.scrub !== false;
    const next = index + delta;
    if (!scrub && next >= data.slides.length) telemetry?.complete();
    if (!data.loopEnabled && next < 0) return;
    if (!data.loopEnabled && next >= data.slides.length) {
      paused = true;
      clear();
      audio.pause();
      return;
    }
    if (scrub) beginScrub();
    index = (next + data.slides.length) % data.slides.length;
    render();
  }

  function syncMusic() {
    if (!audioEnabled || !data.tracks.length || paused || galleryOpen || data.slides[index]?.type === "VIDEO") {
      audio.pause();
      return;
    }
    if (!audio.src) playTrack();
    else if (audio.paused) audio.play().catch(() => {});
  }

  function playTrack() {
    if (!audioEnabled || !data.tracks.length || paused || data.slides[index]?.type === "VIDEO") return;
    audio.src = data.tracks[track].src;
    audio.muted = muted;
    audio.play().catch(() => {});
    audio.onended = () => {
      track = (track + 1) % data.tracks.length;
      playTrack();
    };
  }

  function changeTrack(delta) {
    if (!audioEnabled || !data.tracks.length || data.slides[index]?.type === "VIDEO") return;
    track = (track + delta + data.tracks.length) % data.tracks.length;
    playTrack();
  }

  function updateMuteButton() {
    muteButton.textContent = muted ? "♪̸" : "♪";
    muteButton.setAttribute("aria-label", muted ? "Musik einschalten" : "Musik ausschalten");
  }

  function togglePause() {
    if (scrubbing) {
      pausedBeforeScrub = !pausedBeforeScrub;
      return;
    }
    paused = !paused;
    telemetry?.refresh();
    const video = activeVideo();
    if (video) {
      if (paused) video.pause();
      else playVideo(video);
    }
    if (paused) {
      clear();
      youtubeConnection?.pause();
    } else {
      if (youtubeConnection) youtubeConnection.play();
      else startVisibleYouTube();
      schedule(data.slides[index]?.durationMs);
    }
    syncMusic();
  }

  function buildGallery() {
    galleryGrid.innerHTML = "";
    if (data.brandLogo || data.brandHtml) {
      const brand = document.createElement("div");
      brand.className = "sp-gallery-brand";
      brand.style.cssText =
        "grid-column:1/-1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;margin:0 0 8px;text-align:center";
      const host = data.brandLink ? document.createElement("a") : brand;
      if (data.brandLink) {
        host.href = data.brandLink;
        host.target = "_blank";
        host.rel = "noopener";
        host.style.cssText =
          "display:flex;flex-direction:column;align-items:center;gap:12px;color:inherit;text-decoration:none";
        brand.appendChild(host);
      }
      if (data.brandLogo) {
        const image = document.createElement("img");
        image.src = data.brandLogo;
        image.alt = "";
        image.style.cssText = "max-height:80px;max-width:220px;object-fit:contain";
        host.appendChild(image);
      }
      if (data.brandHtml) {
        const html = document.createElement("div");
        html.style.cssText = "max-width:42rem;color:#e2e8f0;font-size:14px";
        html.innerHTML = data.brandHtml;
        host.appendChild(html);
      }
      galleryGrid.appendChild(brand);
    }
    data.slides.forEach((slide, slideIndex) => {
      const wrap = document.createElement("div");
      wrap.style.cssText = "position:relative;min-width:0";
      const card = document.createElement("button");
      card.type = "button";
      card.className = "sp-gallery-card" + (slideIndex === index ? " active" : "");
      card.style.width = "100%";
      const thumb = document.createElement("span");
      thumb.className = "sp-gallery-thumb";
      if (slide.thumb || (slide.src && slide.type === "IMAGE")) {
        const image = document.createElement("img");
        image.loading = "lazy";
        image.src = slide.thumb || slide.src;
        image.alt = label(slide) || "Bild " + (slideIndex + 1);
        thumb.appendChild(image);
      } else {
        thumb.textContent =
          slide.type === "VIDEO" ? "Video" : slide.type === "TEXT" ? slide.text || "Text" : "Weiter";
      }
      const caption = document.createElement("span");
      caption.className = "sp-gallery-label";
      caption.textContent = label(slide) || "Slide " + (slideIndex + 1);
      card.append(thumb, caption);
      card.onclick = () => {
        clearScrubTimers();
        scrubbing = false;
        useThumbPreview = false;
        if (strip) strip.classList.add("sp-hidden");
        index = slideIndex;
        galleryOpen = false;
        gallery.classList.add("sp-hidden");
        paused = false;
        render();
        if (audio.src) audio.play().catch(() => {});
        revealControls();
      };
      wrap.appendChild(card);
      const href = downloadHref(slide);
      if (href) {
        const dl = document.createElement("a");
        configureDownloadLink(dl, href, slide.originalName);
        dl.textContent = "↓";
        dl.title = "Original";
        dl.setAttribute("aria-label", "Original herunterladen");
        dl.style.cssText =
          "position:absolute;right:10px;top:10px;z-index:2;border:1px solid #475569;border-radius:6px;background:rgba(0,0,0,.7);color:#fff;padding:2px 6px;font-size:10px;text-decoration:none";
        dl.onclick = (event) => {
          event.stopPropagation();
          if (event.isTrusted) telemetry?.record("download_click");
          if (verifiedDownloads) {
            event.preventDefault();
            void startInlineDownload(String(slide.src || "").split("/").pop());
          }
        };
        wrap.appendChild(dl);
      }
      galleryGrid.appendChild(wrap);
    });
  }

  function openGallery(force) {
    if (!force && Date.now() < suppressGalleryUntil) return;
    const slide = data.slides[index];
    if (!force && (!slide || (slide.type !== "IMAGE" && slide.type !== "VIDEO"))) return;
    pausedBeforeGallery = scrubbing ? pausedBeforeScrub : paused;
    clearScrubTimers();
    scrubbing = false;
    useThumbPreview = false;
    strip?.classList.add("sp-hidden");
    hideVideoControls();
    galleryOpen = true;
    telemetry?.record("gallery_open");
    paused = true;
    telemetry?.refresh();
    clear();
    const video = stage.querySelector("video");
    if (video) video.pause();
    stopYouTube(activeNode);
    audio.pause();
    buildGallery();
    gallery.classList.remove("sp-hidden");
    revealControls();
  }

  function closeGallery() {
    galleryOpen = false;
    gallery.classList.add("sp-hidden");
    paused = pausedBeforeGallery;
    render();
    revealControls();
  }

  function supportsNativeFullscreen(target) {
    return !!(target && (target.requestFullscreen || target.webkitRequestFullscreen));
  }

  function notifyParentFullscreen(active, mode) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          {
            type: "slideshow-pro-fullscreen",
            active: !!active,
            mode: mode || (active ? "css" : "css")
          },
          "*"
        );
      }
    } catch (_error) {}
  }

  function hostFullscreen() {
    try {
      const frame = window.frameElement;
      if (!frame) return null;
      const hostDocument = frame.ownerDocument;
      if (!hostDocument) return null;
      const element =
        hostDocument.fullscreenElement || hostDocument.webkitFullscreenElement || null;
      if (!element) return null;
      if (
        element !== frame &&
        !(typeof element.contains === "function" && element.contains(frame))
      ) {
        return null;
      }
      return { document: hostDocument, element };
    } catch (_error) {
      return null;
    }
  }

  function fullscreenElement() {
    return (
      hostFullscreen()?.element ||
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      null
    );
  }

  function isFullscreenActive() {
    return cssFullscreen || !!fullscreenElement();
  }

  function sizeFullscreenRoot() {
    const viewW = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 0);
    const viewH = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 0);
    const width = Math.max(320, Math.min(viewW, Math.round(viewH * 16 / 9)));
    const height = Math.max(180, Math.min(viewH, Math.round(viewW * 9 / 16)));
    root.style.width = width + "px";
    root.style.height = height + "px";
    root.style.minWidth = width + "px";
    root.style.minHeight = height + "px";
  }

  function clearFullscreenRootSize() {
    root.style.removeProperty("width");
    root.style.removeProperty("height");
    root.style.removeProperty("min-width");
    root.style.removeProperty("min-height");
  }

  function forceMediaVisible(node) {
    if (!node) return;
    node.classList.add("ready");
    node.style.setProperty("transition", "none");
    node.style.setProperty("opacity", "1");
    requestAnimationFrame(() => {
      if (node.isConnected) node.style.removeProperty("transition");
    });
  }

  function ensureActiveMediaVisible() {
    forceMediaVisible(activeNode);
    Array.from(stage.querySelectorAll(".sp-media")).forEach((node) => {
      if (node === activeNode) return;
      const opacity = Number(window.getComputedStyle(node).opacity || "0");
      if (opacity < 0.05) forceMediaVisible(node);
    });
    if (activeNode && activeNode.tagName === "VIDEO" && !paused) {
      activeNode.play().catch(() => {});
    }
  }

  function applyFullscreenLetterbox() {
    const native = !!fullscreenElement();
    const active = cssFullscreen || native;
    // Native FS: letterbox 16:9 in the browser fullscreen surface.
    // CSS FS (parent bridge): fill the parent frame edge-to-edge — no box-in-box.
    document.body.classList.toggle("sp-fs-body", native);
    document.body.classList.toggle("sp-css-fs", cssFullscreen);
    root.classList.toggle("sp-fs", native);
    root.classList.toggle("sp-css-fs", cssFullscreen);
    if (native) {
      sizeFullscreenRoot();
    } else {
      clearFullscreenRootSize();
      if (cssFullscreen) {
        root.style.width = "100%";
        root.style.height = "100%";
        root.style.minWidth = "100%";
        root.style.minHeight = "100%";
      }
    }
    fullscreenButton.textContent = active ? "×" : "⛶";
    fullscreenButton.setAttribute("aria-label", active ? "Vollbild beenden" : "Vollbild");
    ensureActiveMediaVisible();
  }

  function updateFullscreenButton() {
    softBlockUntil = Date.now() + 700;
    applyFullscreenLetterbox();
    if (isFullscreenActive()) telemetry?.record("fullscreen");
    // Native FS can end via Escape — tell the parent to restore WP admin chrome.
    if (!fullscreenElement() && !cssFullscreen) {
      notifyParentFullscreen(false, "native");
    }
    requestAnimationFrame(() => {
      applyFullscreenLetterbox();
      requestAnimationFrame(ensureActiveMediaVisible);
    });
  }

  function setCssFullscreen(active) {
    softBlockUntil = Date.now() + 700;
    cssFullscreen = !!active;
    // Tell the parent first so it can expand / hide site chrome before we measure.
    notifyParentFullscreen(cssFullscreen, "css");
    applyFullscreenLetterbox();
    if (cssFullscreen) telemetry?.record("fullscreen");
    window.setTimeout(() => {
      applyFullscreenLetterbox();
      ensureActiveMediaVisible();
    }, 50);
    window.setTimeout(() => {
      applyFullscreenLetterbox();
      ensureActiveMediaVisible();
    }, 200);
  }

  // Parent ack keeps the ×/⛶ icon in sync if the host CSS FS state differs.
  window.addEventListener("message", (event) => {
    const data = event && event.data;
    if (!data || data.type !== "slideshow-pro-fullscreen-host") return;
    const hostActive = !!data.active;
    if (hostActive === cssFullscreen) {
      applyFullscreenLetterbox();
      return;
    }
    softBlockUntil = Date.now() + 700;
    cssFullscreen = hostActive;
    applyFullscreenLetterbox();
    ensureActiveMediaVisible();
  });

  async function toggleFullscreen() {
    try {
      const host = hostFullscreen();
      if (host) {
        if (host.document.exitFullscreen) await host.document.exitFullscreen();
        else if (host.document.webkitExitFullscreen) host.document.webkitExitFullscreen();
        setCssFullscreen(false);
        return;
      }
      if (document.fullscreenElement || document.webkitFullscreenElement) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
        setCssFullscreen(false);
        return;
      }
      if (cssFullscreen) {
        setCssFullscreen(false);
        return;
      }
      // Restore sound during the gesture, before requesting fullscreen consumes it.
      restoreVideoSound();
      // Prefer real browser Fullscreen API. Tell parent first so WP admin-bar /
      // Divi chrome is hidden even while native FS is starting (logged-in admins).
      const target = document.documentElement;
      if (supportsNativeFullscreen(target)) {
        notifyParentFullscreen(true, "native");
        try {
          if (target.requestFullscreen) {
            await target.requestFullscreen({ navigationUI: "hide" });
          } else if (target.webkitRequestFullscreen) {
            target.webkitRequestFullscreen();
          }
          cssFullscreen = false;
          applyFullscreenLetterbox();
          return;
        } catch (_error) {
          setCssFullscreen(true);
          return;
        }
      }
      setCssFullscreen(true);
    } catch (_error) {
      setCssFullscreen(true);
    } finally {
      updateFullscreenButton();
    }
  }

  function syncHostFrameRatio() {
    try {
      const frame = window.frameElement;
      if (!frame) {
        applyFullscreenLetterbox();
        window.addEventListener("resize", applyFullscreenLetterbox, { passive: true });
        return;
      }
      const hostDocument = frame.ownerDocument;
      const apply = () => {
        const activeElement =
          hostDocument.fullscreenElement || hostDocument.webkitFullscreenElement || null;
        const isFullscreen =
          activeElement === frame ||
          (!!activeElement &&
            typeof activeElement.contains === "function" &&
            activeElement.contains(frame));
        if (isFullscreen) {
          frame.style.setProperty("width", "100vw", "important");
          frame.style.setProperty("height", "100vh", "important");
          frame.style.setProperty("min-height", "0", "important");
          frame.style.setProperty("max-height", "none", "important");
          frame.style.setProperty("aspect-ratio", "auto", "important");
          frame.style.setProperty("background", "#000", "important");
          updateFullscreenButton();
          return;
        }
        frame.style.setProperty("display", "block", "important");
        frame.style.setProperty("width", "100%", "important");
        frame.style.setProperty("min-height", "0", "important");
        frame.style.setProperty("max-height", "none", "important");
        frame.style.setProperty("aspect-ratio", "16 / 9", "important");
        const width = frame.getBoundingClientRect().width;
        if (width > 0) frame.style.setProperty("height", Math.round(width * 9 / 16) + "px", "important");
        else frame.style.setProperty("height", "auto", "important");
        updateFullscreenButton();
      };
      apply();
      window.parent.addEventListener("resize", apply, { passive: true });
      window.addEventListener("resize", apply, { passive: true });
      hostDocument.addEventListener("fullscreenchange", apply);
      hostDocument.addEventListener("webkitfullscreenchange", apply);
      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(apply);
        observer.observe(frame);
      }
    } catch (_error) {
      applyFullscreenLetterbox();
    }
  }

  function markShareFeedback(ok) {
    if (ok) telemetry?.record("share");
    if (!shareButton) return;
    shareButton.textContent = ok ? "✓" : "!";
    shareButton.setAttribute("aria-label", ok ? "Link kopiert" : "Teilen fehlgeschlagen");
    setTimeout(() => {
      shareButton.textContent = "↗";
      shareButton.setAttribute("aria-label", "Share");
    }, 1400);
  }

  function shareUrlForClipboard() {
    try {
      const url = new URL(location.href);
      url.hash = "";
      url.searchParams.delete("controls");
      url.searchParams.delete("fit");
      url.searchParams.delete("autoplay");
      return url.toString();
    } catch (_error) {
      return location.href.split("#")[0];
    }
  }

  async function shareShow() {
    if (!shareEnabled || !shareButton) return;
    if (data.editor && window.parent !== window) {
      window.parent.postMessage({ type: "slideshow-pro-editor-share" }, location.origin);
      return;
    }
    const shareUrl = shareUrlForClipboard();
    const shareData = {
      title: data.seoTitle || data.title || document.title,
      text: data.seoDescription || data.description || "",
      url: shareUrl
    };
    const inIframe = window.parent && window.parent !== window;
    // Web Share in cross-origin embeds often cancels/fails silently — prefer clipboard there.
    if (!inIframe && typeof navigator.share === "function") {
      try {
        await navigator.share(shareData);
        markShareFeedback(true);
        return;
      } catch (error) {
        if (error && error.name === "AbortError") return;
      }
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        markShareFeedback(true);
        return;
      }
    } catch (_error) {}
    try {
      const ok = window.prompt("Link kopieren:", shareUrl);
      markShareFeedback(ok !== null);
    } catch (_error) {
      markShareFeedback(false);
    }
  }

  muteButton.onclick = () => {
    muted = !muted;
    audio.muted = muted;
    updateMuteButton();
  };
  if (shareButton) {
    if (!shareEnabled) shareButton.classList.add("sp-hidden");
    else shareButton.classList.remove("sp-hidden");
    shareButton.onclick = () => {
      void shareShow();
    };
  }
  downloadButton.addEventListener("click", (event) => {
    if (event.isTrusted && downloadButton.hasAttribute("href")) telemetry?.record("download_click");
    if (verifiedDownloads) {
      event.preventDefault();
      void startInlineDownload(String(data.slides[index]?.src || "").split("/").pop());
    }
  });
  fullscreenButton.onclick = async () => {
    await toggleFullscreen();
    if (isFullscreenActive()) telemetry?.record("fullscreen");
  };
  document.addEventListener("fullscreenchange", updateFullscreenButton);
  document.addEventListener("webkitfullscreenchange", updateFullscreenButton);
  document.getElementById("sp-gallery-close").onclick = closeGallery;
  downloadAllButton.onclick = async () => {
    if (verifiedDownloads) {
      if (verifiedFolder) {
        telemetry?.record("download_click");
        await startInlineDownload();
      }
      return;
    }
    if (!client) return;
    galleryStatus.classList.remove("sp-hidden");
    downloadAllButton.disabled = true;
    try {
      telemetry?.record("download_click");
      await client.downloadAllOriginals(data, galleryStatus, (count) => telemetry?.download(count));
    } catch (error) {
      galleryStatus.textContent = error && error.message ? error.message : "Download failed";
    } finally {
      downloadAllButton.disabled = false;
    }
  };
  gallery.onclick = (event) => event.stopPropagation();
  if (strip) strip.onclick = (event) => event.stopPropagation();

  let pointerX = 0;
  let pointerY = 0;
  let pointerActive = false;
  let pointerMoved = false;
  stage.addEventListener(
    "pointerdown",
    (event) => {
      if (galleryOpen || !event.isPrimary || event.button !== 0 || event.target.closest("a, button, input, [data-youtube-control]")) return;
      pointerActive = true;
      pointerMoved = false;
      pointerX = event.clientX;
      pointerY = event.clientY;
    },
    { passive: true }
  );
  stage.addEventListener(
    "pointermove",
    (event) => {
      if (!pointerActive) return;
      if (Math.hypot(event.clientX - pointerX, event.clientY - pointerY) > 12) pointerMoved = true;
    },
    { passive: true }
  );
  stage.addEventListener(
    "pointerup",
    (event) => {
      if (!pointerActive) return;
      pointerActive = false;
      const dx = event.clientX - pointerX;
      const dy = event.clientY - pointerY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (Math.max(absX, absY) < 48) {
        if (!pointerMoved) activateStage();
        return;
      }
      suppressGalleryUntil = Date.now() + 600;
      if (absX >= absY) go(dx < 0 ? 1 : -1, { scrub: true });
      else changeTrack(dy < 0 ? 1 : -1);
      revealControls();
    },
    { passive: true }
  );
  stage.addEventListener("pointercancel", () => {
    pointerActive = false;
  });
  let lastPointerPosition;
  root.addEventListener("pointermove", (event) => {
    if (event.buttons === 0) releaseVideoPosition(event);
    // A media frame can be replaced under a stationary pointer.
    const { screenX, screenY } = event;
    if (lastPointerPosition?.screenX === screenX && lastPointerPosition.screenY === screenY) return;
    lastPointerPosition = { screenX, screenY };
    if (root.classList.contains("sp-video-ui")) restartVideoControlsTimer();
    revealControls();
  });
  root.addEventListener("pointerdown", revealControls);
  actions?.addEventListener("focusin", revealControls);
  actions?.addEventListener("keydown", revealControls);
  root.addEventListener("pointerdown", syncMusic, { once: true });
  if (data.editor) window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.origin !== location.origin ||
        event.data?.type !== "slideshow-pro-editor-slide") return;
    const target = data.slides.findIndex((slide) => slide.id === event.data.id);
    if (target < 0) return;
    if (event.data.focus) root.focus({ preventScroll: true });
    if (galleryOpen) {
      galleryOpen = false;
      gallery.classList.add("sp-hidden");
      paused = pausedBeforeGallery;
    }
    beginScrub();
    index = target;
    render();
  });
  window.addEventListener("keydown", (event) => {
    if (galleryOpen) {
      if (event.key === "Escape") closeGallery();
      return;
    }
    if (event.key === "Escape" && cssFullscreen) {
      setCssFullscreen(false);
      return;
    }
    if (data.editor && data.keyboardEnabled === false) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest?.("input, textarea, select, [contenteditable=true]")) return;
    if (event.target.closest?.("button, a") && event.key === " ") return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(-1, { scrub: true });
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      go(1, { scrub: true });
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const direction = event.key === "ArrowUp" ? 1 : -1;
      const video = activeVideo();
      if (video) {
        videoVolume = Math.max(0, Math.min(1, videoVolume + direction * 0.1));
        videoMuted = (direction < 0 && video.muted) || videoVolume === 0;
        video.volume = videoVolume;
        video.muted = videoMuted;
        revealVideoControls();
      } else {
        changeTrack(direction);
      }
    }
    if (event.key === " ") {
      event.preventDefault();
      togglePause();
    }
    if (event.key.toLowerCase() === "m") {
      if (activeVideo() && videoMute) {
        videoMute.click();
        revealVideoControls();
        return;
      }
      if (!audioEnabled) return;
      muted = !muted;
      audio.muted = muted;
        updateMuteButton();
    }
    if (event.key.toLowerCase() === "f") fullscreenButton.click();
  });

  (async () => {
    const ok = await passGate();
    if (!ok) return;
    initializePrivateGallery?.();
    if (verifiedFolder && client) void loadVerifiedState().catch(() => {});
    if (data.analyticsProtocol) telemetry?.connect();
    else if (client) client.trackEvent(data, "show_open", "static-player");
    buildStrip();
    if (strip) strip.classList.add("sp-hidden");
    syncHostFrameRatio();
    updateMuteButton();
    updateFullscreenButton();
    render();
    revealControls();
    syncMusic();
    if (params.get("downloadAll") === "1" && !verifiedDownloads && client && data.downloadsEnabled) {
      openGallery(true);
      galleryStatus.classList.remove("sp-hidden");
      galleryStatus.textContent =
        'Click „Download all originals“ once to choose a folder.';
      const clean = new URL(location.href);
      clean.searchParams.delete("downloadAll");
      history.replaceState({}, "", clean);
    }
  })();
})();
