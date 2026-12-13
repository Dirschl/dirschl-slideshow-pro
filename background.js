const { app, BrowserWindow, dialog, Menu, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");

const appVersion = (() => {
  try {
    return require("./package.json").version || "";
  } catch {
    return "";
  }
})();
const appWindowTitle = appVersion ? `Slideshow Pro ${appVersion}` : "Slideshow Pro";

const isDev = !app.isPackaged;
let embeddedServer = null;
let resolvedStartUrl = null;

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
}

function waitForPort(port, host = "127.0.0.1", timeoutMs = 30_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const probe = () => {
      const socket = new net.Socket();
      socket.setTimeout(1000);
      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });
      socket.once("timeout", () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timeout waiting for ${host}:${port}`));
          return;
        }
        setTimeout(probe, 250);
      });
      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timeout waiting for ${host}:${port}`));
          return;
        }
        setTimeout(probe, 250);
      });
      socket.connect(port, host);
    };
    probe();
  });
}

function resolveStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "standalone");
  }
  return path.join(app.getAppPath(), ".next", "standalone");
}

function mediaToolsPlatformKey() {
  // Prefer x64 Windows binaries (also fine under Windows ARM emulation).
  if (process.platform === "win32") return "win32-x64";
  return `${process.platform}-${process.arch}`;
}

function resolvePackagedMediaTools() {
  if (!app.isPackaged) return {};

  const executableSuffix = process.platform === "win32" ? ".exe" : "";
  const toolsDir = path.join(process.resourcesPath, "media-tools", mediaToolsPlatformKey());
  const ffmpegPath = path.join(toolsDir, `ffmpeg${executableSuffix}`);
  const ffprobePath = path.join(toolsDir, `ffprobe${executableSuffix}`);
  const tools = {
    SLIDESHOW_RESOURCES_PATH: process.resourcesPath
  };

  if (!process.env.FFMPEG_PATH && fs.existsSync(ffmpegPath)) tools.FFMPEG_PATH = ffmpegPath;
  if (!process.env.FFPROBE_PATH && fs.existsSync(ffprobePath)) tools.FFPROBE_PATH = ffprobePath;

  return tools;
}

async function ensureStartUrl() {
  if (process.env.ELECTRON_START_URL) {
    return process.env.ELECTRON_START_URL;
  }

  if (isDev) {
    return "http://127.0.0.1:3000";
  }

  const standaloneDir = resolveStandaloneDir();
  const serverEntrypoint = path.join(standaloneDir, "server.js");
  const port = Number(process.env.PORT || "3210");
  const host = "127.0.0.1";
  const userDataDir = app.getPath("userData");
  const storageDir = path.join(userDataDir, "storage");
  const databasePath = path.join(userDataDir, "slideshow-pro.db").replace(/\\/g, "/");

  fs.mkdirSync(path.join(storageDir, "uploads"), { recursive: true });
  fs.mkdirSync(path.join(storageDir, "exports"), { recursive: true });

  embeddedServer = spawn(process.execPath, [serverEntrypoint], {
    cwd: standaloneDir,
    env: {
      ...process.env,
      HOSTNAME: host,
      PORT: String(port),
      NODE_ENV: "production",
      ELECTRON_RUN_AS_NODE: "1",
      NODE_PATH: [
        process.env.NODE_PATH,
        path.join(process.resourcesPath, "app.asar", "node_modules")
      ].filter(Boolean).join(path.delimiter),
      ...resolvePackagedMediaTools(),
      DISABLE_AUTH_LOCAL: "1",
      DATABASE_URL: process.env.DATABASE_URL || `file:${databasePath}`,
      SLIDESHOW_STORAGE_DIR: process.env.SLIDESHOW_STORAGE_DIR || storageDir,
      SLIDESHOW_DEMO_DIR: path.join(process.resourcesPath, "starter-show"),
      SLIDESHOW_DOWNLOAD_DIR: process.env.SLIDESHOW_DOWNLOAD_DIR || app.getPath("downloads")
    },
    stdio: "inherit"
  });

  embeddedServer.once("exit", () => {
    embeddedServer = null;
  });

  await waitForPort(port, host);
  return `http://${host}:${port}`;
}

function createWindow(startUrl) {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, "app-icon.png")
    : path.join(app.getAppPath(), "build", "icon.png");
  const mainWindow = new BrowserWindow({
    title: appWindowTitle,
    icon: iconPath,
    width: 1480,
    height: 920,
    minWidth: 1200,
    minHeight: 760,
    backgroundColor: "#0f172a",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  void mainWindow.loadURL(startUrl);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
  return mainWindow;
}

function startDesktopUpdates(window, startUrl) {
  if (!app.isPackaged || !fs.existsSync(path.join(process.resourcesPath, "app-update.yml"))) return;
  if (process.platform === "linux" && !process.env.APPIMAGE) return;

  const { autoUpdater } = require("electron-updater");
  const { createDesktopUpdates } = require("./desktop-updates");
  const updates = createDesktopUpdates({
    app,
    dialog,
    updater: autoUpdater,
    getWindow: () => BrowserWindow.getAllWindows()[0],
    webRequest: window.webContents.session.webRequest,
    origin: new URL(startUrl).origin
  });

  const menu = Menu.getApplicationMenu();
  const target = process.platform === "darwin" ? menu?.items[0] : menu?.items.find((item) => item.role === "help");
  if (target?.submenu) {
    const { MenuItem } = require("electron");
    target.submenu.insert(process.platform === "darwin" ? 1 : 0, new MenuItem({
      label: updates.menuLabel,
      click: () => void updates.check(true)
    }));
    Menu.setApplicationMenu(menu);
  }

  window.webContents.once("did-finish-load", updates.start);
}

app.whenReady().then(async () => {
  try {
    if (process.platform === "darwin" && app.dock) {
      const iconPath = app.isPackaged
        ? path.join(process.resourcesPath, "app-icon.png")
        : path.join(app.getAppPath(), "build", "icon.png");
      app.dock.setIcon(iconPath);
    }
    resolvedStartUrl = await ensureStartUrl();
    const window = createWindow(resolvedStartUrl);
    startDesktopUpdates(window, resolvedStartUrl);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error("[electron] Failed to start app", error);
    app.quit();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", async () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    resolvedStartUrl = resolvedStartUrl || (await ensureStartUrl());
    createWindow(resolvedStartUrl);
  }
});

app.on("second-instance", () => {
  const window = BrowserWindow.getAllWindows()[0];
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
});

app.on("before-quit", () => {
  if (embeddedServer && !embeddedServer.killed) {
    embeddedServer.kill("SIGTERM");
  }
});
