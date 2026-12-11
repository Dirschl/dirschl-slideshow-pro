const net = require("net");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const PORT = 3000;
const HOST = "127.0.0.1";

function waitForPort(port, host, timeoutMs = 30000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryConnect = () => {
      const socket = new net.Socket();
      socket.setTimeout(1000);

      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });

      socket.once("timeout", () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Timed out waiting for ${host}:${port}`));
          return;
        }
        setTimeout(tryConnect, 250);
      });

      socket.once("error", () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Timed out waiting for ${host}:${port}`));
          return;
        }
        setTimeout(tryConnect, 250);
      });

      socket.connect(port, host);
    };

    tryConnect();
  });
}

function binPath(name) {
  const ext = process.platform === "win32" ? ".cmd" : "";
  return path.join(process.cwd(), "node_modules", ".bin", `${name}${ext}`);
}

async function main() {
  const nextProc = spawn(binPath("next"), ["dev", "-H", HOST, "-p", String(PORT)], {
    stdio: "inherit",
    env: {
      ...process.env,
      DISABLE_AUTH_LOCAL: "1",
      SLIDESHOW_DEMO_DIR: path.join(__dirname, "..", "resources", "starter-show"),
      SLIDESHOW_DOWNLOAD_DIR: process.env.SLIDESHOW_DOWNLOAD_DIR || path.join(os.homedir(), "Downloads")
    }
  });

  let electronProc = null;

  const cleanup = () => {
    if (electronProc && !electronProc.killed) electronProc.kill("SIGTERM");
    if (!nextProc.killed) nextProc.kill("SIGTERM");
  };

  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
  process.on("exit", cleanup);

  nextProc.once("exit", (code) => {
    if (electronProc && !electronProc.killed) {
      electronProc.kill("SIGTERM");
    }
    process.exit(code || 0);
  });

  await waitForPort(PORT, HOST);

  electronProc = spawn(binPath("electron"), ["."], {
    stdio: "inherit",
    env: {
      ...process.env,
      ELECTRON_START_URL: `http://${HOST}:${PORT}`
    }
  });

  electronProc.once("exit", () => {
    if (!nextProc.killed) nextProc.kill("SIGTERM");
  });
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error("[dev:desktop] failed", error);
  process.exit(1);
});
