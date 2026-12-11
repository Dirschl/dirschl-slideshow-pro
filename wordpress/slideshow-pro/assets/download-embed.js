(() => {
  const running = new Set();

  window.addEventListener("message", async (event) => {
    const data = event.data;
    if (data?.type !== "sp-protected-folder" || !/^sp-[0-9]+$/.test(data.id) || !event.source) return;

    const frame = [...document.querySelectorAll(".slideshow-pro-frame[data-sp-slug]")].find((wrapper) => {
      const iframe = wrapper.querySelector("iframe");
      return wrapper.dataset.spSlug === data.slug && iframe?.contentWindow === event.source
        && new URL(iframe.src).origin === event.origin
        && new URL(iframe.src).searchParams.get("sp_parent_folder") === "1";
    });
    if (!frame || (data.viewSession !== undefined && !/^[A-Za-z0-9]{64}$/.test(data.viewSession))) return;

    const send = (status, fields = {}) => event.source.postMessage({
      type: "sp-protected-folder-result", id: data.id, status, ...fields
    }, event.origin);
    if (!window.SlideshowProClient?.canUseDirectoryPicker()) {
      send("unsupported");
      return;
    }
    if (running.has(frame)) {
      send("error", { message: "Dieser Ordnerdownload läuft bereits." });
      return;
    }
    running.add(frame);

    try {
      // Request the directory during the activation from the click in the child frame.
      send("started");
      const directory = await window.showDirectoryPicker({ mode: "readwrite" });
      const endpoint = new URL(window.slideshowProFolderEndpoint, location.href);
      if (endpoint.origin !== location.origin) throw new Error("Ungültige Download-Adresse.");
      endpoint.searchParams.set("sp_download", data.slug);
      endpoint.searchParams.set("sp_inline", "1");
      const client = window.SlideshowProClient;
      const manifest = await client.protectedDownloadApi(endpoint, null, data.viewSession);
      if (!Array.isArray(manifest.files)) throw new Error("Die E-Mail-Freigabe ist abgelaufen. Öffne den Download erneut.");
      let count = 0;
      await client.downloadVerifiedOriginals(manifest, (message) => send("progress", { message }), {
        directory, viewSession: data.viewSession, onTransferred: (transferred) => { count = transferred; }
      });
      send("done", { count });
    } catch (error) {
      if (error.name === "AbortError") send("cancelled");
      else if (error.name === "SecurityError") send("unsupported");
      else send("error", { message: error.message || "Der Ordnerdownload ist fehlgeschlagen." });
    } finally {
      running.delete(frame);
    }
  });
})();
