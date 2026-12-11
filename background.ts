import { app, BrowserWindow } from "electron";
import serve from "electron-serve";

const isProd = process.env.NODE_ENV === "production";
const loadURL = serve({ directory: "out" });

function createWindow() {
  const mainWindow = new BrowserWindow({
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

  if (isProd) {
    void loadURL(mainWindow);
  } else {
    const port = process.argv[2];
    void mainWindow.loadURL(`http://localhost:${port}`);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
