const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

test("show host requires the key header and refuses private or unapproved uploads", { timeout: 15000 }, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "slideshow-host-test-"));
  const agent = path.join(root, "_sp");
  await fs.mkdir(agent);
  for (const file of ["index.php", "managed-storage.php", "managed-shows.php"]) {
    await fs.copyFile(path.join(__dirname, "../show-host/", file), path.join(agent, file));
  }
  await fs.writeFile(path.join(agent, "config.php"), "<?php return array('api_key' => 'synthetic-key');");

  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));

  const address = "http://127.0.0.1:" + port;
  const php = spawn("php", ["-S", "127.0.0.1:" + port, "-t", root], { stdio: "ignore" });
  const stopped = new Promise((resolve) => php.once("close", resolve));
  const headers = { "X-Slideshow-Pro-Key": "synthetic-key" };

  try {
    let ready = false;
    for (let attempt = 0; attempt < 30 && php.exitCode === null; attempt++) {
      ready = await fetch(address + "/_sp/?action=ping", { headers }).then((response) => response.ok, () => false);
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert(ready, "PHP test server did not start");
    assert.equal((await fetch(address + "/_sp/?action=ping")).status, 401);

    async function put(slug, relative, body) {
      const form = new FormData();
      form.set("slug", slug);
      form.set("path", relative);
      form.set("file", new Blob([body]), "fixture");
      return fetch(address + "/_sp/?action=put", { method: "POST", headers, body: form });
    }

    const publicConfig = {
      accessMode: "public", publicEnabled: true, mediaGate: false, accessToken: null, downloadsEnabled: false
    };
    for (const mode of ["token", "token_email"]) {
      const response = await put("synthetic-private", "show.json", JSON.stringify({
        ...publicConfig, publicEnabled: false, accessMode: mode
      }));
      assert.equal(response.status, 409);
    }
    assert.equal((await put("synthetic-private", "media/fixture.jpg", "synthetic media")).status, 409);
    assert.equal((await fetch(address + "/synthetic-private/media/fixture.jpg")).status, 404);

    assert.equal((await put("synthetic-public", "show.json", JSON.stringify(publicConfig))).status, 200);
    assert.equal((await put("_sp", "show.json", JSON.stringify(publicConfig))).status, 400);
    assert.equal((await put("synthetic-public", ".htaccess", "Options -Indexes\nDirectoryIndex index.html\n")).status, 200);
    assert.equal((await put("synthetic-public", "gallery.json", '{"version":1,"images":[]}')).status, 200);
    assert.equal((await put("synthetic-public", "media/fixture.jpg", "synthetic media")).status, 200);
    assert.equal((await put("synthetic-public", "download/fixture.jpg", "synthetic original")).status, 409);
    assert.equal((await fetch(address + "/synthetic-public/download/fixture.jpg")).status, 404);
    assert.equal((await fetch(address + "/synthetic-public/media/fixture.jpg")).status, 200);
  } finally {
    php.kill();
    await stopped;
    await fs.rm(root, { recursive: true, force: true });
  }
});
