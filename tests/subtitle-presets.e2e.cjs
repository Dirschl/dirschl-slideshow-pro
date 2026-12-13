// Run against a production build: npm run build && node --test tests/subtitle-presets.e2e.cjs
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");
const puppeteer = require("puppeteer");

const dialog = '[role="dialog"][aria-labelledby="show-settings-title"]';
const presetSelect = dialog + ' select:has(option[value="custom"])';
const cssField = dialog + " textarea";
const caption = "Zwei Testprojekte teilen die Untertitelvorlage";
const sampleCss = ".sp-subtitle { max-width: 90%; bottom: 15px; text-align: left; }";

async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function startServer(root, port, starterDir = "") {
  const url = "http://127.0.0.1:" + port;
  const standalone = process.env.SLIDESHOW_TEST_STANDALONE;
  const server = spawn(process.execPath, standalone ? [path.join(standalone, "server.js")] : [
    require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)
  ], {
    cwd: standalone || process.cwd(),
    env: {
      ...process.env,
      ...(standalone ? {
        HOSTNAME: "127.0.0.1",
        PORT: String(port),
        SLIDESHOW_RESOURCES_PATH: path.dirname(standalone)
      } : {}),
      DATABASE_URL: "file:" + path.join(root, "test.db"),
      SLIDESHOW_STORAGE_DIR: root,
      SLIDESHOW_DEMO_DIR: starterDir,
      SLIDESHOW_DOWNLOAD_DIR: path.join(root, "downloads")
    }
  });
  let log = "";
  server.stdout.on("data", (chunk) => { log += chunk; });
  server.stderr.on("data", (chunk) => { log += chunk; });
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  const stop = async () => {
    server.kill();
    await stopped;
  };
  for (let attempt = 0; attempt < 50 && server.exitCode === null; attempt++) {
    if (await fetch(url).then((response) => response.ok, () => false)) return { url, stop };
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  await stop();
  throw new Error(log || "Could not start Next.js");
}

async function json(url, method, data, status, headers = {}) {
  const response = await fetch(url, {
    method,
    headers: data ? { ...headers, "Content-Type": "application/json" } : headers,
    body: data ? JSON.stringify(data) : undefined
  });
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}

async function openSettings(page, title) {
  await page.waitForFunction((name) =>
    Array.from(document.querySelectorAll("aside button")).some((button) => button.textContent.includes(name)),
  {}, title);
  await page.evaluate((name) => {
    const row = Array.from(document.querySelectorAll("aside button")).find((button) => button.textContent.includes(name));
    row.parentElement.querySelector("button[title]").click();
  }, title);
  await page.waitForSelector(dialog, { visible: true });
  await clickButton(page, "Player");
  await page.waitForSelector(cssField, { visible: true, timeout: 5000 });
}

async function clickButton(page, label) {
  await page.waitForFunction((selector, text) =>
    Array.from(document.querySelectorAll(selector + " button"))
      .some((button) => button.textContent.trim() === text && !button.disabled),
  {}, dialog, label);
  const point = await page.evaluate((selector, text) => {
    const button = Array.from(document.querySelectorAll(selector + " button"))
      .find((element) => element.textContent.trim() === text && !element.disabled);
    button.scrollIntoView({ block: "nearest" });
    const { x, y, width, height } = button.getBoundingClientRect();
    const cx = x + width / 2;
    const cy = y + height / 2;
    if (!button.contains(document.elementFromPoint(cx, cy))) throw new Error("Covered button: " + text);
    return { x: cx, y: cy };
  }, dialog, label);
  await page.mouse.click(point.x, point.y);
}

async function selectPreset(page, name) {
  const id = await page.$eval(presetSelect, (select, label) =>
    Array.from(select.options).find((option) => option.textContent === label)?.value, name);
  assert(id, "Missing preset " + name);
  await page.select(presetSelect, id);
}

async function fillPresetName(page, name) {
  const selector = dialog + ' input[maxlength="80"]';
  await page.waitForSelector(selector, { visible: true });
  const input = await page.$(selector);
  await input.type(name);
}

async function verifyLeft(page, selector, expectedAnchor = 20) {
  await page.waitForSelector(selector, { visible: true });
  const actual = await page.$eval(selector, (element) => {
    const text = document.createRange();
    text.selectNodeContents(element);
    return {
      align: getComputedStyle(element).textAlign,
      anchor: Math.round(element.getBoundingClientRect().left - element.parentElement.getBoundingClientRect().left - element.parentElement.clientLeft),
      textPadding: Math.round(text.getBoundingClientRect().left - element.getBoundingClientRect().left)
    };
  });
  assert.equal(actual.align, "left");
  assert.equal(actual.anchor, expectedAnchor);
  assert(actual.textPadding >= 1 && actual.textPadding <= 10, JSON.stringify(actual));
}

test("subtitle presets survive reloads, cross projects and can be deleted", { timeout: 90_000 }, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "slideshow-subtitle-e2e-"));
  const port = await freePort();
  let server;
  let browser;
  try {
    server = await startServer(root, port);
    const api = server.url + "/api";
    const first = (await json(api + "/slideshows", "POST", { title: "CSS Test A" }, 201)).show;
    const second = (await json(api + "/slideshows", "POST", { title: "CSS Test B" }, 201)).show;
    await json(api + "/slideshows/" + first.id + "/slides", "POST", {
      type: "TEXT", textContent: "Testfolie", customSubtitle: caption
    }, 201);

    browser = await puppeteer.launch({ args: ["--no-sandbox"] });
    const firstProfile = await browser.createBrowserContext();
    const page = await firstProfile.newPage();
    page.setDefaultTimeout(5000);
    await page.setViewport({ width: 1440, height: 840 });
    await page.evaluateOnNewDocument(() => localStorage.setItem("slideshow-pro:locale", "de"));
    await page.goto(server.url);
    const { user } = await fetch(api + "/auth/session").then((response) => response.json());
    await page.evaluate((userId) => localStorage.setItem(
      "slideshow-pro:subtitle:library:" + userId,
      JSON.stringify([{ id: "saved-3b671cd6-29ed-47c6-8902-4c9f865c2afc", name: "Importiert", css: "color: white;" }])
    ), user.id);
    await openSettings(page, first.title);

    assert.equal(await page.$eval(cssField, (element) => element.value), "");
    assert.equal(await page.$eval(presetSelect, (select) =>
      Array.from(select.options).some((option) => option.value === "show")), false);
    const standardNames = [
      "DIRSCHL Small Center Bottom", "DIRSCHL Left Bottom Arial", "DIRSCHL Right Top Corner", "Custom CSS"
    ];
    const builtInNames = () => page.$eval(presetSelect, (select) =>
      Array.from(select.children).filter((entry) => entry.tagName === "OPTION").map((entry) => entry.textContent)
    );
    await clickButton(page, "Veröffentlichen");
    await page.waitForFunction(() => Boolean([...document.querySelectorAll("summary")]
      .find((element) => element.textContent.trim() === "Eigenen Server sicher einrichten")));
    assert.equal(await page.$eval('input[placeholder="https://www.example.org"]', (field) => field.value), "");
    assert.equal(await page.$eval('input[placeholder="https://shows.example.org"]', (field) => field.value), "");
    assert(await page.evaluate(() => [...document.querySelectorAll("button")]
      .some((button) => button.textContent.trim() === "Auf Website veröffentlichen" && button.disabled)));
    const privacyDialog = new Promise((resolve) => page.once("dialog", async (confirmation) => {
      const message = confirmation.message();
      await confirmation.dismiss();
      resolve(message);
    }));
    await clickButton(page, "HTML ZIP · 1920 px");
    assert.match(await privacyDialog, /ohne Zugriffskontrolle/);
    await clickButton(page, "Player");
    await page.waitForSelector(cssField, { visible: true });

    assert.deepEqual(await builtInNames(), standardNames);
    await selectPreset(page, "DIRSCHL Left Bottom Arial");
    await verifyLeft(page, dialog + " .sp-subtitle", 15);
    await selectPreset(page, "DIRSCHL Right Top Corner");
    await verifyLeft(page, dialog + " .sp-subtitle", 0);
    await selectPreset(page, "DIRSCHL Small Center Bottom");
    const compactCss = await page.$eval(cssField, (element) => element.value);
    await json(api + "/subtitle-presets", "POST", {
      name: "DIRSCHL Small Center Bottom", css: compactCss
    }, 201);
    await page.reload();
    await openSettings(page, first.title);
    const allNames = await page.$eval(presetSelect, (select) => Array.from(select.options, (option) => option.textContent));
    assert.deepEqual(allNames, [...standardNames, "Importiert"]);

    await selectPreset(page, "Importiert");
    assert.equal(await page.$eval(cssField, (element) => element.value), "color: white;");

    await page.select(presetSelect, "custom");
    await page.locator(cssField).fill(sampleCss);
    await verifyLeft(page, dialog + " .sp-subtitle");
    await page.select(presetSelect, "compact");
    await page.reload();
    await openSettings(page, first.title);
    await page.select(presetSelect, "custom");
    assert.equal(await page.$eval(cssField, (element) => element.value), sampleCss);
    await fillPresetName(page, "Neue Vorlage");
    await clickButton(page, "Speichern & schließen");
    await page.waitForSelector(dialog, { hidden: true });
    const storedShow = (await json(api + "/slideshows/" + first.id, "GET", undefined, 200)).show;
    assert.equal(storedShow.subtitleCss, sampleCss);
    const preview = await page.waitForSelector('iframe[title="CSS Test A"]');
    const previewFrame = await preview.contentFrame();
    await verifyLeft(previewFrame, "#sp-subtitle");

    const saved = (await json(api + "/subtitle-presets", "GET", undefined, 200)).presets;
    assert(saved.some(({ name, css }) => name === "Neue Vorlage" && css === sampleCss));

    const result = await json(api + "/slideshows/" + first.id + "/export/web?width=1920", "POST", undefined, 200, {
      "X-Slideshow-Pro-Offline-Consent": "yes"
    });
    const extract = path.join(root, "extract");
    execFileSync("unzip", ["-q", result.export.savedPath, "-d", extract]);
    const html = path.join(extract, result.export.folderName, "index.html");
    const offline = await firstProfile.newPage();
    offline.setDefaultTimeout(5000);
    await offline.setViewport({ width: 390, height: 720 });
    await offline.goto(pathToFileURL(html).href);
    await verifyLeft(offline, "#sp-subtitle");
    await firstProfile.close();

    await server.stop();
    server = await startServer(root, port);
    const freshProfile = await browser.createBrowserContext();
    const other = await freshProfile.newPage();
    other.setDefaultTimeout(5000);
    await other.evaluateOnNewDocument(() => localStorage.setItem("slideshow-pro:locale", "de"));
    await other.goto(server.url);
    await openSettings(other, second.title);
    await selectPreset(other, "Neue Vorlage");
    assert.equal(await other.$eval(cssField, (element) => element.value), sampleCss);

    await fillPresetName(other, "Sofort sichtbar");
    await clickButton(other, "Als Vorlage speichern");
    await other.waitForFunction((selector) => document.querySelector(selector)?.selectedOptions[0]?.textContent === "Sofort sichtbar", {}, presetSelect);

    await selectPreset(other, "Neue Vorlage");
    other.once("dialog", (confirmation) => void confirmation.accept());
    await clickButton(other, "Vorlage löschen");
    await other.waitForFunction((selector) => !Array.from(document.querySelector(selector).options)
      .some((option) => option.textContent === "Neue Vorlage"), {}, presetSelect);
    await other.reload();
    await openSettings(other, second.title);
    const remaining = await other.$eval(presetSelect, (select) => Array.from(select.options, (option) => option.textContent));
    assert(!remaining.includes("Neue Vorlage"));
    assert(remaining.includes("Sofort sichtbar"));
    assert(remaining.includes("Importiert"));
    assert.equal((await json(api + "/slideshows/" + first.id, "GET", undefined, 200)).show.subtitleCss, sampleCss);
  } finally {
    await browser?.close();
    await server?.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("fresh desktop library opens the bundled show and keeps the decision across restarts", { timeout: 60_000 }, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "slideshow-starter-e2e-"));
  const port = await freePort();
  const packaged = process.env.SLIDESHOW_TEST_STANDALONE;
  const assets = packaged ? path.join(path.dirname(packaged), "starter-show") : path.resolve("resources/starter-show");
  let server;
  let browser;
  try {
    server = await startServer(root, port, assets);
    const list = server.url + "/api/slideshows";
    browser = await puppeteer.launch({ args: ["--no-sandbox"] });
    const page = await browser.newPage();
    await page.setExtraHTTPHeaders({ "Accept-Language": "de-DE" });
    await page.goto(server.url);
    const preview = await page.waitForSelector('iframe[title="Beispielshow · Ein Tag in den Alpen"]');
    const previewFrame = await preview.contentFrame();
    await previewFrame.waitForFunction(() => {
      const image = document.querySelector('#sp-stage img[alt="Morgen am Bergsee"]');
      const audio = document.querySelector('#sp-audio[src$="alpine-light.mp3"]');
      return Boolean(image?.naturalWidth && audio?.readyState >= 1 && audio?.muted);
    }, { timeout: 10000 });
    const { shows } = await json(list, "GET", undefined, 200);
    assert.equal(shows.length, 1);
    assert.equal(shows[0].title, "Beispielshow · Ein Tag in den Alpen");
    assert.deepEqual(shows[0]._count, { slides: 3, tracks: 1 });
    await page.close();

    await json(list + "/" + shows[0].id, "DELETE", undefined, 200);
    await server.stop();
    server = await startServer(root, port, assets);
    assert.deepEqual((await json(list, "GET", undefined, 200)).shows, []);

    const existing = path.join(root, "existing");
    await fs.mkdir(existing);
    await server.stop();
    server = await startServer(existing, port);
    const own = (await json(list, "POST", { title: "Eigenes Projekt" }, 201)).show;
    await server.stop();
    server = await startServer(existing, port, assets);
    assert.deepEqual((await json(list, "GET", undefined, 200)).shows.map(({ id }) => id), [own.id]);
    await json(list + "/" + own.id, "DELETE", undefined, 200);
    await server.stop();
    server = await startServer(existing, port, assets);
    assert.deepEqual((await json(list, "GET", undefined, 200)).shows, []);
  } finally {
    await browser?.close();
    await server?.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
