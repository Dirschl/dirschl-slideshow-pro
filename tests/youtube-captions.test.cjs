const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = readFileSync(path.join(__dirname, "../public/sp-static-player.js"), "utf8");
const origin = "https://www.youtube-nocookie.com";
const videoId = "IFS8h9IZXVE";

function connect(captionPolicy) {
  const outbound = [];
  const handlers = {};
  const window = {
    addEventListener(name, handler) { handlers[name] = handler; },
    removeEventListener(name) { delete handlers[name]; },
  };
  let listen;
  const context = {
    window, URL, URLSearchParams, location: { origin: "https://example.com" },
    document: { getElementById() { return null; } },
    setInterval(callback) { listen = callback; },
    clearInterval() {},
    setTimeout() {},
    clearTimeout() {},
  };
  vm.runInNewContext(source, context);

  const frame = {
    contentWindow: {
      postMessage(value) { outbound.push(JSON.parse(value)); },
    },
  };
  const url = new URL("https://www.youtube.com/watch?v=" + videoId);
  if (captionPolicy !== null) url.searchParams.set("cc_load_policy", captionPolicy);
  window.SlideshowYouTube.connect(frame, videoId, () => {}, url.href);
  listen();
  const id = outbound[0].id;
  const receive = (message) => handlers.message({
    source: frame.contentWindow,
    origin,
    data: JSON.stringify({ id, ...message }),
  });
  const captionCommands = () => outbound.filter((message) => message.func === "setOption");

  return { frame, receive, captionCommands };
}

for (const policy of ["0", "1", null]) {
  test(`YouTube caption policy ${policy ?? "default"} when playback starts`, () => {
    const { frame, receive, captionCommands } = connect(policy);
    assert.equal(new URL(frame.src).searchParams.get("cc_load_policy"), policy);
    receive({ event: "onReady" });
    assert.deepEqual(captionCommands(), []);

    receive({ event: "onStateChange", info: 1 });
    receive({ event: "onStateChange", info: 2 });
    receive({ event: "onStateChange", info: 1 });
    assert.deepEqual(captionCommands().map(({ args }) => args), policy === "0" ? [["captions", "track", {}]] : []);
  });
}
