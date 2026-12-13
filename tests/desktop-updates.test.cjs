const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { createDesktopUpdates } = require("../desktop-updates");

function fixture(choices) {
  const calls = [];
  const handlers = {};
  const updater = Object.assign(new EventEmitter(), {
    async checkForUpdates() {
      calls.push("check");
      return { isUpdateAvailable: true, updateInfo: { version: "0.1.64" } };
    },
    async downloadUpdate() {
      calls.push("download");
      updater.emit("download-progress", { percent: 40 });
    },
    quitAndInstall(silent, relaunch) { calls.push(["install", silent, relaunch]); }
  });
  const window = { setProgressBar: (value) => calls.push(value) };
  const app = Object.assign(new EventEmitter(), { getLocale: () => "de-DE" });
  const webRequest = {};
  for (const event of ["onBeforeRequest", "onCompleted", "onErrorOccurred"]) {
    webRequest[event] = (filter, handler) => {
      assert.deepEqual(filter, { urls: ["http://127.0.0.1:3210/api/*"] });
      handlers[event] = handler;
    };
  }
  const dialog = {
    async showMessageBox(parent, options) {
      assert.equal(parent, window);
      calls.push(options.message);
      return { response: choices.shift() };
    }
  };
  return {
    ...createDesktopUpdates({ app, dialog, updater, getWindow: () => window, webRequest, origin: "http://127.0.0.1:3210" }),
    app, updater, calls, handlers
  };
}

test("automatically offers and downloads a release and waits for active operations before restart", async () => {
  const updates = fixture([0, 0]);
  updates.handlers.onBeforeRequest({ id: 1, method: "POST" }, () => {});
  updates.handlers.onBeforeRequest({ id: 2, method: "GET" }, () => {});
  updates.start();
  await new Promise(setImmediate);
  assert.deepEqual(updates.calls, ["check", "Update verfügbar", 2, "download", 0.4, -1, "Update bereit", -1]);
  assert.equal(updates.updater.autoInstallOnAppQuit, false);
  assert.equal(updates.updater.allowPrerelease, false);
  updates.handlers.onCompleted({ id: 2 });
  assert.equal(updates.calls.at(-1), -1);
  updates.handlers.onCompleted({ id: 1 });
  assert.deepEqual(updates.calls.at(-1), ["install", false, true]);
  updates.app.emit("before-quit");
});

test("later suppresses duplicate background prompts and manual check can install the downloaded update", async () => {
  const updates = fixture([1, 0, 1, 0]);
  await updates.check();
  await updates.check();
  assert.deepEqual(updates.calls, ["check", "Update verfügbar", "check"]);
  await updates.check(true);
  await updates.check(true);
  assert.equal(updates.calls.filter((value) => value === "download").length, 1);
  assert.deepEqual(updates.calls.at(-1), ["install", false, true]);
});
