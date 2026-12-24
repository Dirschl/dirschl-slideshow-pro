const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const layouts = {
  darwin: ["mac-arm64/Slideshow Pro.app/Contents/Resources", "mac-arm64/Slideshow Pro.app/Contents/MacOS/Slideshow Pro"],
  win32: ["win-unpacked/resources", "win-unpacked/Slideshow Pro.exe"],
  linux: ["linux-unpacked/resources", "linux-unpacked/slideshow-pro"]
};

async function availablePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function run() {
  const layout = layouts[process.platform];
  assert(layout, "Unsupported smoke-test platform");
  const [resources, executable] = layout.map((part) => path.resolve(process.env.SLIDESHOW_TEST_DIST || "dist", part));
  const tools = path.join(resources, "media-tools", `${process.platform}-${process.arch}`);
  const suffix = process.platform === "win32" ? ".exe" : "";
  const ffmpeg = path.join(tools, "ffmpeg" + suffix);
  const ffprobe = path.join(tools, "ffprobe" + suffix);
  for (const command of [ffmpeg, ffprobe]) execFileSync(command, ["-version"], { stdio: "ignore" });

  const root = await fs.mkdtemp(path.join(os.tmpdir(), "slideshow-smoke-"));
  const port = await availablePort();
  const base = `http://127.0.0.1:${port}`;
  const standalone = path.join(resources, "standalone");
  const server = spawn(executable, [path.join(standalone, "server.js")], {
    cwd: standalone,
    env: {
      ...process.env,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      NODE_ENV: "production",
      ELECTRON_RUN_AS_NODE: "1",
      NODE_PATH: path.join(resources, "app.asar", "node_modules"),
      DATABASE_URL: "file:" + path.join(root, "fixture.db").replace(/\\/g, "/"),
      SLIDESHOW_RESOURCES_PATH: resources,
      SLIDESHOW_DEMO_DIR: path.join(resources, "starter-show"),
      SLIDESHOW_STORAGE_DIR: root,
      SLIDESHOW_DOWNLOAD_DIR: ""
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  server.stdout.on("data", (chunk) => { log += chunk; });
  server.stderr.on("data", (chunk) => { log += chunk; });
  const stopped = new Promise((resolve) => server.once("close", resolve));

  async function request(url, expected, method = "GET", data, headers = {}) {
    const response = await fetch(base + url, {
      method,
      signal: AbortSignal.timeout(20000),
      headers: data ? { ...headers, "Content-Type": "application/json" } : headers,
      body: data ? JSON.stringify(data) : undefined
    });
    assert.equal(response.status, expected, await response.clone().text());
    return response;
  }

  try {
    let ready = false;
    for (let attempt = 0; attempt < 75 && server.exitCode === null; attempt++) {
      ready = await fetch(base + "/api/auth/session", { signal: AbortSignal.timeout(1000) })
        .then((response) => response.ok, () => false);
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert(ready, "Packaged server failed to start:\n" + log);

    const counts = await Promise.all(Array.from({ length: 3 }, async () => {
      const response = await request("/api/slideshows", 200, "GET", undefined, { "Accept-Language": "de-DE" });
      return (await response.json()).shows;
    }));
    assert.equal(counts[0].length, 1, "An empty installation should start with the example show");
    const demo = counts[0][0];
    for (const shows of counts) assert.deepEqual(shows.map(({ id }) => id), [demo.id]);
    assert.deepEqual(demo._count, { slides: 3, tracks: 1 });
    const demoSettings = "/api/slideshows/" + demo.id;
    const { show: example } = await (await request(demoSettings, 200)).json();
    assert.equal(example.accessMode, "token");
    assert.equal(example.mutedByDefault, true);
    assert.equal(example.audioEnabled, true);
    for (const { asset } of example.slides) {
      assert.equal((await request(asset.originalUrl, 200)).headers.get("content-type"), "image/jpeg");
      assert.equal((await request(asset.thumb240Url, 200)).headers.get("content-type"), "image/jpeg");
    }
    const audio = await request(example.tracks[0].asset.originalUrl, 206, "GET", undefined, { Range: "bytes=0-63" });
    assert.equal(audio.headers.get("content-type"), "audio/mpeg");
    await request(demoSettings, 200, "DELETE");
    const afterDelete = await request("/api/slideshows", 200);
    assert.deepEqual((await afterDelete.json()).shows, []);

    const imageFolder = path.join(root, "uploads", "fixture");
    await fs.mkdir(imageFolder, { recursive: true });
    execFileSync(ffmpeg, [
      "-loglevel", "error", "-f", "lavfi", "-i", "color=navy:s=320x240",
      "-frames:v", "1", path.join(imageFolder, "test.jpg")
    ]);
    execFileSync(ffmpeg, [
      "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=320x240:r=30:duration=2.2",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=2.2",
      "-c:v", "libx264", "-c:a", "aac", path.join(imageFolder, "moving.mp4")
    ]);

    const created = await request("/api/slideshows", 201, "POST", { title: "Synthetic release fixture" });
    const { show } = await created.json();
    const settings = "/api/slideshows/" + show.id;
    await request(settings + "/slides", 201, "POST", {
      type: "IMAGE",
      durationMs: 1000,
      customSubtitle: "4K export test",
      asset: { originalFilename: "test.jpg", originalUrl: "/uploads/fixture/test.jpg" }
    });
    const { slide: movie } = await (await request(settings + "/slides", 201, "POST", {
      type: "VIDEO",
      durationMs: 1000,
      asset: { originalFilename: "moving.mp4", originalUrl: "/uploads/fixture/moving.mp4" }
    })).json();
    const { export: videoExport } = await (await request(settings + "/export/video", 200, "POST")).json();
    const videoResponse = await request(videoExport.url, 200);
    assert.equal(videoResponse.headers.get("content-type"), "video/mp4");
    const testVideo = path.join(root, "exported-video.mp4");
    await fs.writeFile(testVideo, Buffer.from(await videoResponse.arrayBuffer()));
    const videoProbe = JSON.parse(execFileSync(ffprobe, [
      "-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration",
      "-of", "json", testVideo
    ], { encoding: "utf8" }));
    assert(videoProbe.streams.some(({ codec_name, width, height }) =>
      codec_name === "h264" && width === 3840 && height === 2160));
    assert(videoProbe.streams.some(({ codec_name }) => codec_name === "aac"), "Video audio should be exported");
    assert(Math.abs(Number(videoProbe.format.duration) - 3.2) < 0.1, "Video duration should outlast its caption");
    const videoFrame = (time) => execFileSync(ffmpeg, [
      "-loglevel", "error", "-ss", time, "-i", testVideo, "-frames:v", "1", "-vf", "scale=64:36", "-f", "md5", "-"
    ], { encoding: "utf8" });
    assert.notEqual(videoFrame("1.3"), videoFrame("2.8"), "Video frames should keep moving after the caption duration");
    assert.match(await (await request(videoExport.subtitleUrl, 200)).text(), /4K export test/);
    await request("/api/slides/" + movie.id, 200, "DELETE");

    const wordpressOnly = { siteUrl: "https://example.test", apiKey: "fixture" };

    for (const accessMode of ["token", "token_email"]) {
      await request(settings, 200, "PATCH", { accessMode });
      await request(settings + "/publish/web", 409, "POST", wordpressOnly);
      await request(settings + "/export/web", 409, "POST");
      await request(settings + "/export/web?width=1920", 409, "POST");
    }
    const offline = await request(settings + "/export/web?width=1920", 200, "POST", undefined, {
      "X-Slideshow-Pro-Offline-Consent": "yes"
    });
    const { export: offlineExport } = await offline.json();
    const preview = await request(offlineExport.previewUrl, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
    const html = await preview.text();
    const config = JSON.parse(html.match(/<script id="sp-data" type="application\/json">(.*?)<\/script>/s)[1]);
    assert(config.offline && !config.mediaGate && !config.accessToken);
    assert.equal(config.slides[0].original, null);

    await request(settings, 200, "PATCH", { accessMode: "public", downloadsEnabled: false });
    await request(settings + "/publish/web", 400, "POST", { siteUrl: "http://example.test", apiKey: "fixture" });
    const publicResponse = await request(settings + "/export/web", 200, "POST");
    const { export: webExport } = await publicResponse.json();
    const manifestUrl = webExport.previewUrl.replace(/index\.html$/, "manifest.json");
    const manifest = await (await request(manifestUrl, 200)).json();
    assert(Object.keys(manifest.files).some((file) => file.startsWith("media/") && file.endsWith(".jpg")));
    assert(!Object.keys(manifest.files).some((file) => file.startsWith("download/")));

    await request(settings, 200, "PATCH", { downloadsEnabled: true });
    const withOriginal = await (await request(settings + "/export/web", 200, "POST")).json();
    const manifestWithOriginal = await (await request(withOriginal.export.previewUrl.replace(/index\.html$/, "manifest.json"), 200)).json();
    assert(Object.keys(manifestWithOriginal.files).some((file) => file.startsWith("download/") && file.endsWith(".jpg")));

    await request(settings, 200, "PATCH", { downloadEmailVerification: true });
    await request(settings + "/export/web", 409, "POST");
    await request(settings + "/publish/web", 409, "POST", wordpressOnly);
    console.log(`Packaged runtime, SQLite, 4K video export, starter show and export safeguards passed on ${process.platform}-${process.arch}`);
  } finally {
    server.kill();
    await stopped;
    await fs.rm(root, { recursive: true, force: true });
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
