const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const puppeteer = require("puppeteer");

const wp = process.env.SP_TEST_WORDPRESS_URL;
const host = process.env.SP_TEST_SHOW_HOST_URL;
const apiKey = process.env.SP_TEST_INSTALL_KEY;
const mail = process.env.SP_TEST_MAIL_CAPTURE;

function wordPress(route) {
  const url = new URL(wp + "/");
  url.searchParams.set("rest_route", "/slideshow-pro/v1/" + route);
  return url;
}

function hostEndpoint(action, slug) {
  const url = new URL(host + "/_sp/");
  url.searchParams.set("action", action);
  if (slug) url.searchParams.set("slug", slug);
  return url;
}

function json(url, method, data, headers = {}) {
  return fetch(url, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data)
  });
}

async function okJson(response) {
  const body = await response.text();
  assert(response.ok, String(response.status) + " " + body);
  return JSON.parse(body);
}

async function done(response) {
  const body = await response.text();
  const event = body.split("\n\n").find((item) => item.startsWith("event: done\n"));
  assert(event, body);
  return JSON.parse(event.split("data: ")[1]).publish;
}

test("per-show grants preserve existing URLs and safely change public, code and Magic Link access", {
  skip: !wp || !host || !apiKey || !mail,
  timeout: 120_000
}, async () => {
  for (const address of [wp, host]) {
    const target = new URL(address);
    assert.equal(target.protocol, "https:");
    assert.equal(target.hostname, "127.0.0.1");
  }

  const root = await fs.mkdtemp(path.join(os.tmpdir(), "slideshow-managed-e2e-"));
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));

  const app = "http://127.0.0.1:" + port;
  const executable = process.env.SP_TEST_PACKAGED_MAC_EXECUTABLE;
  const resources = executable ? path.resolve(path.dirname(executable), "../Resources") : null;
  const standalone = resources ? path.join(resources, "standalone") : null;
  const serverArgs = standalone
    ? [path.join(standalone, "server.js")]
    : [require.resolve("next/dist/bin/next"), "dev", "-H", "127.0.0.1", "-p", String(port)];
  const server = spawn(executable || process.execPath, serverArgs, {
    cwd: standalone || process.cwd(),
    env: {
      ...process.env,
      DISABLE_AUTH_LOCAL: "1",
      DATABASE_URL: "file:" + path.join(root, "test.db"),
      SLIDESHOW_STORAGE_DIR: root,
      SLIDESHOW_DEMO_DIR: resources ? path.join(resources, "starter-show") : path.resolve("resources/starter-show"),
      ...(resources && {
        ELECTRON_RUN_AS_NODE: "1",
        NODE_ENV: "production",
        HOSTNAME: "127.0.0.1",
        PORT: String(port),
        NODE_PATH: path.join(resources, "app.asar", "node_modules"),
        SLIDESHOW_RESOURCES_PATH: resources
      })
    }
  });
  let log = "";
  server.stdout.on("data", (chunk) => { log += String(chunk); });
  server.stderr.on("data", (chunk) => { log += String(chunk); });
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  const options = { siteUrl: wp, showPublicBaseUrl: host, apiKey };
  const existing = { "X-Slideshow-Pro-Key": apiKey };
  let browser;
  try {
    let list;
    for (let attempt = 0; attempt < 60 && server.exitCode === null; attempt++) {
      list = await fetch(app + "/api/slideshows", { headers: { "Accept-Language": "de-DE" } }).catch(() => null);
      if (list?.ok) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert(list?.ok, log);
    const { shows: [summary] } = await list.json();
    const showRoute = app + "/api/slideshows/" + summary.id;
    const { show } = await okJson(await fetch(showRoute));
    const showRef = { showId: show.id, slug: show.slug, host };
    const release = showRoute + "/publish/web";
    const code = show.accessToken;
    const link = host + "/" + show.slug + "/";
    const access = async (mode) => {
      await okJson(await json(showRoute, "PATCH", { accessMode: mode, accessToken: code }));
      return okJson(await json(release, "PATCH", options));
    };

    // Seed an existing public installation using the old API and legacy paths.
    const demo = await fs.readFile(path.join(root, show.slides[0].asset.originalUrl));
    const mediaPath = "media/legacy-image.jpg";
    const gallery = { version: 1, slug: show.slug, images: [{ src: mediaPath, thumb: mediaPath, width: 100, height: 100 }] };
    async function legacyPut(relative, content) {
      const data = new FormData();
      data.set("slug", show.slug);
      data.set("path", relative);
      data.set("file", new Blob([content]), "fixture");
      return fetch(hostEndpoint("put"), { method: "POST", headers: existing, body: data });
    }
    await okJson(await legacyPut("show.json", JSON.stringify({
      publicEnabled: true, accessMode: "public", slug: show.slug, slides: [{ type: "IMAGE", src: mediaPath }], downloadsEnabled: false
    })));
    await okJson(await legacyPut("index.html", '<img alt="Legacy" src="media/legacy-image.jpg">'));
    await okJson(await legacyPut("gallery.json", JSON.stringify(gallery)));
    await okJson(await legacyPut(mediaPath, demo));
    const oldImage = link + mediaPath;
    assert.equal((await fetch(oldImage)).status, 200);
    await okJson(await json(wordPress("register"), "POST", { slug: show.slug, title: show.title, folder_url: link }, existing));

    // Adopt the existing publication and lock the already-known direct URL.
    assert.deepEqual(await access("token"), { url: link });
    assert.equal((await fetch(oldImage)).status, 404);
    assert.equal((await fetch(oldImage, { method: "HEAD" })).status, 404);
    assert.equal((await fetch(link + "gallery.json")).status, 404);
    assert.match(await (await fetch(link)).text(), /Geschützte Slideshow/);
    const denied = await legacyPut("gallery.json", JSON.stringify(gallery));
    assert.equal(denied.status, 403);
    assert.equal((await json(wordPress("register"), "POST", { slug: show.slug, folder_url: link }, existing)).status, 403);
    assert.equal((await json(wordPress("managed/grant"), "POST", { ...showRef, operation: "publish", mode: "public" }, existing)).status, 403);

    async function login(form) {
      return fetch(link, { method: "POST", redirect: "manual", body: new URLSearchParams(form) });
    }
    assert.equal((await login({ access: "x".repeat(32) })).status, 403);
    const signedIn = await login({ access: code });
    assert.equal(signedIn.status, 303);
    const cookie = signedIn.headers.get("set-cookie");
    assert.match(cookie, /secure/i);
    assert.match(cookie, /httponly/i);
    const headers = { Cookie: cookie.split(";")[0] };
    const image = await fetch(oldImage, { headers });
    assert.equal(image.status, 200);
    assert.match(image.headers.get("cache-control"), /no-store/);
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), demo);
    assert.equal((await fetch(oldImage, { headers: { ...headers, Range: "bytes=0-31" } })).status, 206);

    const publisher = execFileSync("sqlite3", [path.join(root, "test.db"), "SELECT credential FROM publish_devices"], { encoding: "utf8" }).trim();
    assert.match(publisher, /^[a-f0-9]{64}$/);
    const device = { "X-Slideshow-Pro-Device": publisher };
    const { grant: oldGrant } = await okJson(await json(wordPress("managed/grant"), "POST", {
      ...showRef, operation: "publish", mode: "public"
    }, device));
    assert.equal((await fetch(hostEndpoint("manifest", "other-show"), {
      headers: { "X-Slideshow-Pro-Key": oldGrant }
    })).status, 403);

    // Normal publication uses the same player/export pipeline and the same show URL.
    const publicLink = await access("public");
    assert.equal(publicLink.url, link);
    assert.deepEqual(Buffer.from(await (await fetch(oldImage)).arrayBuffer()), demo);
    const published = await done(await json(release, "POST", options));
    assert.equal(published.folderUrl, link);
    assert(published.shortcode.includes(show.slug));
    const firstManifest = await okJson(await fetch(link + "manifest.json"));
    const unchanged = await done(await json(release, "POST", options));
    const nextManifest = await okJson(await fetch(link + "manifest.json"));
    const changed = Object.keys(nextManifest.files).filter((file) => nextManifest.files[file].sha256 !== firstManifest.files[file]?.sha256);
    assert.equal(unchanged.uploadedFiles, 0, changed.join(", "));
    const currentGallery = await okJson(await fetch(link + "gallery.json"));
    assert.equal(currentGallery.images.length, 3);
    const [entry] = currentGallery.images;
    const currentImage = new URL(entry.src, link);
    assert.equal((await fetch(new URL(entry.thumb, link))).status, 200);
    assert.equal((await fetch(link + "media/sp-static-player.js")).status, 200);
    const currentBytes = Buffer.from(await (await fetch(currentImage)).arrayBuffer());

    await access("token_email");
    assert.equal((await fetch(currentImage)).status, 404);
    assert.equal((await fetch(currentImage, { headers })).status, 404);
    assert.equal((await json(hostEndpoint("manage"), "POST", { slug: show.slug }, { "X-Slideshow-Pro-Key": oldGrant })).status, 409);

    const email = await login({ access: code, email: "viewer@example.test" });
    assert.equal(email.status, 200);
    assert.equal(email.headers.has("set-cookie"), false);
    assert.match(await email.text(), /Zugriffslink wurde verschickt/);
    const message = await fs.readFile(mail, "utf8");
    const magic = message.match(/https:\/\/[^\s]+/)[0];
    const verified = await fetch(magic, { redirect: "manual" });
    assert.equal(verified.status, 303);
    const confirmation = verified.headers.get("location");
    assert(confirmation.startsWith(link + "?"));
    const session = await fetch(confirmation, { redirect: "manual" });
    assert.equal(session.status, 303);
    assert.equal(session.headers.get("location"), link);
    const verifiedHeaders = { Cookie: session.headers.get("set-cookie").split(";")[0] };
    assert.deepEqual(Buffer.from(await (await fetch(currentImage, { headers: verifiedHeaders })).arrayBuffer()), currentBytes);
    assert.equal((await fetch(magic, { redirect: "manual" })).status, 410);

    browser = await puppeteer.launch({ args: ["--no-sandbox"], acceptInsecureCerts: true });
    const viewer = await browser.newPage();
    await viewer.goto(link);
    await viewer.waitForSelector("#sp-code");
    await viewer.waitForSelector("#sp-email");
    await access("public");
    assert.equal((await fetch(link + "gallery.json")).status, 200);
    assert.deepEqual(Buffer.from(await (await fetch(currentImage)).arrayBuffer()), currentBytes);
    assert.equal((await okJson(await json(release, "DELETE", options))).url, link);
    assert.equal((await fetch(link)).status, 404);
    assert.equal((await fetch(currentImage, { headers: verifiedHeaders })).status, 404);
    const editor = await browser.newPage();
    await editor.setExtraHTTPHeaders({ "Accept-Language": "de-DE" });
    await editor.evaluateOnNewDocument((settings) => {
      localStorage.setItem("slideshow-pro:publish-settings", JSON.stringify(settings));
    }, options);
    await editor.goto(app);
    await editor.waitForSelector('aside button[title="Show-Einstellungen"]');
    await editor.click('aside button[title="Show-Einstellungen"]');
    const dialog = '[role="dialog"][aria-modal="true"]';
    await editor.waitForSelector(dialog, { visible: true });
    async function click(label) {
      await editor.waitForFunction((selector, text) =>
        [...document.querySelectorAll(selector + " button")].some((button) => button.textContent.trim() === text && !button.disabled)
      , {}, dialog, label);
      await editor.evaluate((selector, text) => {
        [...document.querySelectorAll(selector + " button")].find((button) => button.textContent.trim() === text && !button.disabled).click();
      }, dialog, label);
    }
    await click("Veröffentlichen");
    const fromApp = editor.waitForResponse((response) =>
      response.url() === release && response.request().method() === "PATCH");
    await click("Online-Zugriff übernehmen");
    const restored = await fromApp;
    assert.equal(restored.status(), 200, await restored.text());
    assert.equal((await fetch(link + "gallery.json")).status, 200);
  } finally {
    await browser?.close();
    server.kill();
    await stopped;
    await fs.rm(root, { force: true, recursive: true });
  }
});
