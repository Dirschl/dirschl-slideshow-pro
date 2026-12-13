const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

const copy = {
  de: {
    menu: "Nach Updates suchen …",
    available: "Update verfügbar",
    version: (version) => `Slideshow Pro ${version} ist verfügbar.`,
    later: "Später",
    download: "Herunterladen",
    ready: "Update bereit",
    restart: "Installieren und neu starten",
    waiting: "Laufende Vorgänge werden vor dem Neustart abgeschlossen.",
    current: "Slideshow Pro ist auf dem neuesten Stand.",
    failed: "Das Update konnte nicht abgeschlossen werden.",
    retry: "Bitte versuche es über „Nach Updates suchen …“ erneut."
  },
  en: {
    menu: "Check for Updates…",
    available: "Update available",
    version: (version) => `Slideshow Pro ${version} is available.`,
    later: "Later",
    download: "Download",
    ready: "Update ready",
    restart: "Install and Restart",
    waiting: "Active operations will finish before the restart.",
    current: "Slideshow Pro is up to date.",
    failed: "The update could not be completed.",
    retry: "Try again using Check for Updates."
  }
};

function createDesktopUpdates({ app, dialog, updater, getWindow, webRequest, origin }) {
  const messages = copy[app.getLocale().startsWith("de") ? "de" : "en"];
  const activeRequests = new Set();
  const filter = { urls: [`${origin}/api/*`] };
  let busy = false;
  let readyVersion = null;
  let offeredVersion = null;
  let installWhenIdle = false;
  let installing = false;

  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;

  function show(options) {
    const window = getWindow();
    const settings = { title: "Slideshow Pro", ...options };
    return window ? dialog.showMessageBox(window, settings) : dialog.showMessageBox(settings);
  }

  function installIfIdle() {
    if (!installWhenIdle || installing || activeRequests.size > 0) return;
    installing = true;
    try {
      updater.quitAndInstall(false, true);
    } catch (error) {
      installationFailed(error);
    }
  }

  function installationFailed(error) {
    console.error("[slideshow-updater]", error);
    installing = false;
    installWhenIdle = false;
    readyVersion = null;
    offeredVersion = null;
    void show({ type: "error", message: messages.failed, detail: messages.retry });
  }

  // Let the embedded server finish editing, importing, exporting or publishing
  // before the updater shuts it down.
  webRequest.onBeforeRequest(filter, (request, callback) => {
    if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
      activeRequests.add(request.id);
    }
    callback({});
  });
  const requestFinished = ({ id }) => {
    if (activeRequests.delete(id)) installIfIdle();
  };
  webRequest.onCompleted(filter, requestFinished);
  webRequest.onErrorOccurred(filter, requestFinished);

  updater.on("download-progress", ({ percent }) => {
    getWindow()?.setProgressBar(Math.max(0, Math.min(1, percent / 100)));
  });
  updater.on("error", (error) => {
    if (installing) installationFailed(error);
  });

  async function offerInstallation() {
    const { response } = await show({
      type: "info",
      message: messages.ready,
      detail: [messages.version(readyVersion), activeRequests.size ? messages.waiting : ""].filter(Boolean).join(" "),
      buttons: [messages.restart, messages.later],
      defaultId: 0,
      cancelId: 1
    });
    if (response !== 0) return;
    installWhenIdle = true;
    installIfIdle();
  }

  async function check(manual = false) {
    if (busy || installWhenIdle || installing) return;
    busy = true;
    let downloadStarted = false;
    try {
      if (readyVersion) {
        if (manual) await offerInstallation();
        return;
      }

      const result = await updater.checkForUpdates();
      if (!result?.isUpdateAvailable) {
        if (manual) await show({ type: "info", message: messages.current });
        return;
      }

      const { version } = result.updateInfo;
      if (!manual && offeredVersion === version) return;
      offeredVersion = version;

      const { response } = await show({
        type: "info",
        message: messages.available,
        detail: messages.version(version),
        buttons: [messages.download, messages.later],
        defaultId: 0,
        cancelId: 1
      });
      if (response !== 0) return;

      downloadStarted = true;
      getWindow()?.setProgressBar(2);
      await updater.downloadUpdate();
      getWindow()?.setProgressBar(-1);
      readyVersion = version;
      await offerInstallation();
    } catch (error) {
      if (manual || downloadStarted) installationFailed(error);
      else console.warn("[slideshow-updater] Background check failed", error.message);
    } finally {
      if (downloadStarted) getWindow()?.setProgressBar(-1);
      busy = false;
    }
  }

  function start() {
    void check();
    const timer = setInterval(() => void check(), CHECK_INTERVAL_MS);
    timer.unref();
    app.once("before-quit", () => clearInterval(timer));
  }

  return { check, start, menuLabel: messages.menu };
}

module.exports = { createDesktopUpdates };
