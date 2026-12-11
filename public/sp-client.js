/* Slideshow Pro published-player helpers: magic-link session, analytics, bulk originals. */
(function (global) {
  "use strict";

  function sessionKey(slug) {
    return "sp-session:" + String(slug || "");
  }

  function readSession(slug) {
    try {
      return sessionStorage.getItem(sessionKey(slug)) || "";
    } catch (_error) {
      return "";
    }
  }

  function writeSession(slug, session) {
    try {
      if (session) sessionStorage.setItem(sessionKey(slug), session);
      else sessionStorage.removeItem(sessionKey(slug));
    } catch (_error) {
      /* ignore */
    }
  }

  function apiBase(data) {
    return String((data && data.wpApiBase) || "").replace(/\/+$/, "");
  }

  async function validateSession(data, session) {
    const base = apiBase(data);
    if (!base || !session) return { ok: false };
    try {
      const url =
        base +
        "/wp-json/slideshow-pro/v1/auth/session?session=" +
        encodeURIComponent(session) +
        "&slug=" +
        encodeURIComponent(data.slug || "");
      const response = await fetch(url, { credentials: "omit", cache: "no-store" });
      if (!response.ok) return { ok: false };
      return await response.json();
    } catch (_error) {
      return { ok: false };
    }
  }

  async function requestMagicLink(data, email, access, redirect, returnPage) {
    const base = apiBase(data);
    if (!base) throw new Error("WordPress API base missing");
    const response = await fetch(base + "/wp-json/slideshow-pro/v1/auth/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: data.slug,
        email: email,
        access: access || "",
        redirect: redirect || location.href.split("#")[0],
        returnPage: returnPage || undefined,
        purpose: "view"
      })
    });
    const payload = await response.json().catch(function () {
      return {};
    });
    if (!response.ok) {
      throw new Error(payload.message || payload.code || "Magic link failed");
    }
    return payload;
  }

  function trackEvent(data, eventType, detail) {
    const base = apiBase(data);
    if (!base) return;
    const params = new URLSearchParams(location.search);
    const body = {
      slug: data.slug,
      event_type: eventType,
      access: params.get("access") || data.accessToken || "",
      email: "",
      detail: detail || ""
    };
    validateSession(data, readSession(data.slug)).then(function (session) {
      if (session && session.ok && session.email) body.email = session.email;
      fetch(base + "/wp-json/slideshow-pro/v1/analytics/event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true
      }).catch(function () {});
    });
  }

function safeName(name) {
    return String(name || "file")
      .replace(/[\u0000-\u001F\u007F]/g, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180) || "file";
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  /** Resolve + percent-encode path segments so spaces/umlauts don't 404. */
  function absoluteMediaUrl(href) {
    try {
      var url = new URL(String(href || ""), location.href);
      url.pathname = url.pathname
        .split("/")
        .map(function (part) {
          if (!part) return part;
          try {
            return encodeURIComponent(decodeURIComponent(part));
          } catch (_error) {
            return encodeURIComponent(part);
          }
        })
        .join("/");
      return url.href;
    } catch (_error) {
      return String(href || "");
    }
  }

  function originalsList(data) {
    var list = [];
    (data.slides || []).forEach(function (slide, index) {
      if (!slide || !slide.original) return;
      var fromUrl = "";
      try {
        fromUrl = decodeURIComponent(String(slide.original).split("/").pop() || "");
      } catch (_error) {
        fromUrl = String(slide.original).split("/").pop() || "";
      }
      var ext = (String(fromUrl || slide.original).match(/\.[^.]+$/) || [".bin"])[0];
      // Local save/resume uses photographer original; server path may be slug-hash.ext.
      var preferred = safeName(
        slide.originalName ||
          (slide.subtitle ? String(slide.subtitle).trim() + ext : "") ||
          fromUrl ||
          "slide-" + String(index + 1).padStart(3, "0") + ext
      );
      var altNames = [];
      if (fromUrl) {
        var urlName = safeName(fromUrl);
        if (urlName && urlName !== preferred) altNames.push(urlName);
        // Older publishes / local saves may use stem without hash, or with -original.
        var stripped = urlName.replace(/-[a-f0-9]{8}(\.[^.]+)$/i, "$1");
        if (stripped && stripped !== preferred && stripped !== urlName) altNames.push(stripped);
        var withVariant = preferred.replace(/(\.[^.]+)$/, "-original$1");
        if (withVariant !== preferred) altNames.push(safeName(withVariant));
      }
      if (slide.subtitle) {
        var legacy = safeName(String(slide.subtitle).trim() + ext);
        if (legacy && legacy !== preferred) altNames.push(legacy);
      }
      list.push({
        src: absoluteMediaUrl(slide.original),
        name: preferred,
        altNames: altNames,
        size: Number(slide.originalBytes || 0) || 0
      });
    });
    return list;
  }

  async function openExistingHandle(dir, names) {
    for (var i = 0; i < names.length; i++) {
      try {
        var handle = await dir.getFileHandle(names[i], { create: false });
        var file = await handle.getFile();
        return { handle: handle, name: names[i], size: file.size || 0 };
      } catch (_error) {}
    }
    return null;
  }

  async function resolveTotalSize(url, known) {
    if (known && known > 0) return known;
    try {
      var head = await fetch(url, { method: "HEAD", cache: "no-store" });
      var length = Number(head.headers.get("content-length") || 0);
      if (length > 0) return length;
    } catch (_error) {}
    // Some hosts reject HEAD — probe with a 1-byte Range instead.
    try {
      var probe = await fetch(url, {
        method: "GET",
        headers: { Range: "bytes=0-0" },
        cache: "no-store"
      });
      var range = probe.headers.get("content-range") || "";
      var match = range.match(/\/(\d+)\s*$/);
      if (match) return Number(match[1]) || 0;
      var full = Number(probe.headers.get("content-length") || 0);
      if (probe.status === 200 && full > 0) return full;
    } catch (_error) {}
    return 0;
  }

  /** Plaintext resume — size compare + Range, like Secure Transfer without crypto. */
  async function downloadPlainWithResume(url, fileHandle, expectedSize, onProgress, verified, viewSession) {
    var existing = await fileHandle.getFile();
    var offset = existing.size || 0;
    if (expectedSize > 0 && (verified ? offset === expectedSize : offset >= expectedSize)) {
      if (onProgress) onProgress(expectedSize, expectedSize);
      return { skipped: true };
    }
    if (expectedSize > 0 && offset > expectedSize) offset = 0;

    var headers = viewSessionHeaders(viewSession);
    if (offset > 0) headers.Range = "bytes=" + offset + "-";
    var response = await fetch(url, { headers: headers, cache: "no-store", credentials: verified ? "include" : "same-origin" });
    if (!(response.ok || response.status === 206)) {
      var error = new Error("Download failed (" + response.status + ")");
      error.status = response.status;
      throw error;
    }
    if (verified) {
      var type = response.headers.get("content-type") || "";
      var disposition = response.headers.get("content-disposition") || "";
      if (!/^application\/octet-stream(?:[; ]|$)/i.test(type) || !/^attachment(?:[; ]|$)/i.test(disposition)) {
        throw new Error("Die Datei konnte nicht geladen werden. Öffne die Downloadseite erneut.");
      }
      // HTTP/2 intermediaries can omit Content-Length. Compare the original size
      // and the decoded bytes rather than the HTTP message framing.
      var fileSize = response.headers.get("x-slideshow-file-size");
      var range = response.headers.get("content-range");
      if ((fileSize !== null && Number(fileSize) !== expectedSize)
        || (response.status === 206 && range !== "bytes " + offset + "-" + (expectedSize - 1) + "/" + expectedSize)) {
        throw new Error("Die Datei hat sich geändert. Starte den Ordnerdownload erneut.");
      }
    }
    var restarted = offset > 0 && response.status === 200;
    if (restarted) offset = 0;

    var writable = await fileHandle.createWritable({
      keepExistingData: offset > 0 && !restarted
    });
    if (offset > 0 && !restarted) await writable.seek(offset);

    var reader = response.body && response.body.getReader ? response.body.getReader() : null;
    var contentLength = Number(response.headers.get("content-length") || 0);
    var total =
      expectedSize ||
      (response.status === 206 ? offset + contentLength : contentLength) ||
      0;

    if (!reader) {
      var buffer = await response.arrayBuffer();
      if (verified && offset + buffer.byteLength !== expectedSize) {
        await writable.abort();
        throw new Error("Die Datei konnte nicht vollständig geladen werden.");
      }
      await writable.write(new Uint8Array(buffer));
      await writable.close();
      if (onProgress) onProgress(total || buffer.byteLength, total || buffer.byteLength);
      return { skipped: false };
    }

    var received = offset;
    while (true) {
      var chunk;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (verified) {
          if (received > offset) await writable.close();
          else await writable.abort();
        }
        throw error;
      }
      if (chunk.done) break;
      if (verified && received + chunk.value.byteLength > expectedSize) {
        await writable.abort();
        await reader.cancel().catch(function () {});
        throw new Error("Die Datei hat sich geändert. Starte den Ordnerdownload erneut.");
      }
      await writable.write(chunk.value);
      received += chunk.value.byteLength;
      if (onProgress) onProgress(received, total || received);
    }
    await writable.close();
    if (verified && received !== expectedSize) {
      throw new Error("Die Datei konnte nicht vollständig geladen werden. Wähle zum Fortsetzen denselben Ordner.");
    }
    return { skipped: false };
  }

  function isEmbeddedFrame() {
    try {
      return window.top !== window;
    } catch (_error) {
      return true;
    }
  }

  function canUseDirectoryPicker() {
    if (!("showDirectoryPicker" in window)) return false;
    if (isEmbeddedFrame()) return false;
    return true;
  }

  function openTopLevelDownload(data) {
    var url = new URL(location.href);
    url.searchParams.set("downloadAll", "1");
    url.searchParams.delete("fit");
    url.searchParams.delete("controls");
    var opened = window.open(url.toString(), "_blank", "noopener");
    if (!opened) {
      throw new Error(
        "Pop-up blocked. Open the show in a new tab, then use Download all."
      );
    }
    return opened;
  }

  function setDownloadStatus(statusEl, message, ratio) {
    if (!statusEl) return;
    if (typeof statusEl === "function") {
      statusEl(message, ratio);
      return;
    }
    var pct = typeof ratio === "number" ? Math.max(0, Math.min(100, Math.round(ratio * 100))) : null;
    var bar =
      pct === null
        ? ""
        : '<div style="margin-top:8px;height:8px;border-radius:999px;background:#1e293b;overflow:hidden">' +
          '<div style="height:100%;width:' +
          pct +
          '%;background:#22d3ee;transition:width .15s"></div></div>';
    statusEl.innerHTML =
      '<div style="color:#e2e8f0;font-size:13px;line-height:1.4">' +
      String(message || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;") +
      "</div>" +
      bar;
  }

  async function writeManifest(dir, payload) {
    try {
      var handle = await dir.getFileHandle(".sp-download-manifest.json", { create: true });
      var writable = await handle.createWritable();
      await writable.write(JSON.stringify(payload, null, 2));
      await writable.close();
    } catch (_error) {}
  }

  async function downloadAllOriginals(data, statusEl, onTransferred) {
    if (!data.downloadsEnabled || data.downloadEmailVerification || data.accessMode === "token_email") {
      throw new Error("Direct downloads disabled");
    }
    return downloadFilesToFolder(data, originalsList(data), statusEl, onTransferred, false);
  }

  function downloadVerifiedOriginals(data, statusEl, options) {
    options = options || {};
    var used = new Set();
    var files = data.files.map(function (entry) {
      var url = new URL(entry.url, location.href);
      if (url.origin !== (options.origin || location.origin)) throw new Error("Ungültige Download-Adresse.");
      var name = safeName(entry.name);
      var dot = name.lastIndexOf(".");
      var stem = dot > 0 ? name.slice(0, dot) : name;
      var ext = dot > 0 ? name.slice(dot) : "";
      for (var index = 2; used.has(name.toLowerCase()); index++) {
        name = stem + " (" + index + ")" + ext;
      }
      used.add(name.toLowerCase());
      var size = Number(entry.size);
      if (!Number.isSafeInteger(size) || size <= 0) throw new Error("Ungültige Dateigröße.");
      return { src: url.href, name: name, size: size };
    });
    return downloadFilesToFolder(data, files, statusEl, options.onTransferred, true, options.directory, options.viewSession);
  }

  function viewSessionHeaders(session) {
    return session ? { "X-Slideshow-Pro-View-Session": session } : {};
  }

  async function protectedDownloadApi(url, values, viewSession) {
    var options = { credentials: "include", cache: "no-store", headers: viewSessionHeaders(viewSession) };
    if (values) {
      options.method = "POST";
      options.body = new URLSearchParams(values);
    }
    var response = await fetch(url, options);
    var result = await response.json().catch(function () { return {}; });
    if (response.status === 401 && result.nonce) return result;
    if (!response.ok) {
      var error = new Error(result.message || "Die Download-Freigabe ist derzeit nicht erreichbar.");
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function downloadVerifiedFile(entry, origin, viewSession) {
    var url = new URL(entry.url, location.href);
    if (url.origin !== origin) throw new Error("Ungültige Download-Adresse.");
    var response = await fetch(url, { credentials: "include", cache: "no-store", headers: viewSessionHeaders(viewSession) });
    if (!response.ok) {
      var error = new Error("Die Datei konnte nicht geladen werden.");
      error.status = response.status;
      throw error;
    }
    if (!/^application\/octet-stream(?:[; ]|$)/i.test(response.headers.get("content-type") || "")
      || !/^attachment(?:[; ]|$)/i.test(response.headers.get("content-disposition") || "")) {
      throw new Error("Die Antwort enthielt keine Originaldatei.");
    }
    var blob = await response.blob();
    if (blob.size !== entry.size) throw new Error("Die Datei konnte nicht vollständig geladen werden.");
    var name = safeName(entry.name);
    var link = document.createElement("a");
    var objectUrl = URL.createObjectURL(blob);
    link.hidden = true;
    link.href = objectUrl;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(objectUrl); }, 10000);
  }

  async function downloadFilesToFolder(data, files, statusEl, onTransferred, verified, directory, viewSession) {
    if (!files.length) throw new Error("No originals in this export");

    if (!directory && !canUseDirectoryPicker()) {
      if (!verified && isEmbeddedFrame()) {
        setDownloadStatus(
          statusEl,
          "Folder download needs a top-level tab — opening the show…"
        );
        openTopLevelDownload(data);
        return 0;
      }
      throw new Error("Chrome/Edge required for resumable folder downloads");
    }

    var slug = String(data.slug || "show");
    var picked;
    try {
      picked = directory || await window.showDirectoryPicker({ mode: "readwrite" });
    } catch (error) {
      var message = error && error.message ? String(error.message) : "";
      if (!verified && /cross origin|file picker/i.test(message) && isEmbeddedFrame()) {
        setDownloadStatus(statusEl, "Opening show in a new tab for download…");
        openTopLevelDownload(data);
        return 0;
      }
      throw error;
    }

    // Always save into the folder the user picked — no extra subfolder, original names.
    var dir = picked;
    await writeManifest(dir, {
      slug: slug,
      updatedAt: new Date().toISOString(),
      files: files.map(function (file) {
        return {
          name: file.name,
          altNames: file.altNames || [],
          size: file.size || null,
          url: file.src
        };
      })
    });

    var unloadGuard = function (event) {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", unloadGuard);

    var done = 0;
    var skipped = 0;
    var transferred = 0;
    var total = files.length;
    setDownloadStatus(
      statusEl,
      "Comparing " + total + " original(s) in selected folder…",
      0
    );

    try {
      for (var i = 0; i < files.length; i++) {
        var file = files[i];
        var expectedSize = await resolveTotalSize(file.src, file.size);
        var candidates = [file.name].concat(file.altNames || []);
        var existing = await openExistingHandle(dir, candidates);

        if (existing && expectedSize > 0 && (verified ? existing.size === expectedSize : existing.size >= expectedSize)) {
          skipped += 1;
          done += 1;
          setDownloadStatus(
            statusEl,
            done + "/" + total + " · skipped (already complete) · " + existing.name,
            done / total
          );
          continue;
        }

        var targetName = existing ? existing.name : file.name;
        var handle = existing
          ? existing.handle
          : await dir.getFileHandle(file.name, { create: true });
        var existingSize = existing ? existing.size : 0;

        if (existingSize > 0 && expectedSize > 0 && existingSize < expectedSize) {
          setDownloadStatus(
            statusEl,
            done +
              1 +
              "/" +
              total +
              " · resuming " +
              targetName +
              " (" +
              formatBytes(existingSize) +
              " / " +
              formatBytes(expectedSize) +
              ")",
            done / total
          );
        } else {
          setDownloadStatus(
            statusEl,
            done + 1 + "/" + total + " · " + targetName,
            done / total
          );
        }

        var result = await downloadPlainWithResume(
          file.src,
          handle,
          expectedSize,
          function (received, fileTotal) {
            var pct = fileTotal > 0 ? Math.round((received / fileTotal) * 100) : 0;
            var overall = (done + (fileTotal > 0 ? received / fileTotal : 0)) / total;
            setDownloadStatus(
              statusEl,
              done +
                1 +
                "/" +
                total +
                " · " +
                targetName +
                " · " +
                formatBytes(received) +
                (fileTotal ? " / " + formatBytes(fileTotal) + " (" + pct + "%)" : ""),
              overall
            );
          },
          verified,
          viewSession
        );
        if (result.skipped) skipped += 1;
        else transferred += 1;
        done += 1;
        if (!verified && !data.analyticsProtocol) trackEvent(data, "download", targetName);
      }
    } finally {
      window.removeEventListener("beforeunload", unloadGuard);
      if (transferred && typeof onTransferred === "function") onTransferred(transferred);
    }

    setDownloadStatus(
      statusEl,
      skipped
        ? "Done: " + done + "/" + total + " · " + skipped + " already on disk"
        : "Done: " + done + "/" + total + " original(s)",
      1
    );
    return done;
  }

  async function ensureEmailAccess(data) {
    const params = new URLSearchParams(location.search);
    const fragment = new URLSearchParams(location.hash.slice(1));
    const fromEmbed = fragment.get("sp_embed_session") || "";
    const fromLink = fromEmbed || params.get("session") || "";
    if (fromLink) writeSession(data.slug, fromLink);
    const session = fromLink || readSession(data.slug);
    if (!session) return { ok: false, reason: "session" };
    const result = await validateSession(data, session);
    if (!result || !result.ok) {
      writeSession(data.slug, "");
      return { ok: false, reason: "session" };
    }
    if (fromEmbed) {
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    return { ok: true, email: result.email || "", session: session, viewAccessCurrent: result.view_access_current === true };
  }

  global.SlideshowProClient = {
    readSession: readSession,
    writeSession: writeSession,
    validateSession: validateSession,
    requestMagicLink: requestMagicLink,
    trackEvent: trackEvent,
    downloadAllOriginals: downloadAllOriginals,
    downloadVerifiedOriginals: downloadVerifiedOriginals,
    protectedDownloadApi: protectedDownloadApi,
    downloadVerifiedFile: downloadVerifiedFile,
    ensureEmailAccess: ensureEmailAccess,
    originalsList: originalsList,
    canUseDirectoryPicker: canUseDirectoryPicker,
    isEmbeddedFrame: isEmbeddedFrame
  };
})(typeof window !== "undefined" ? window : globalThis);
