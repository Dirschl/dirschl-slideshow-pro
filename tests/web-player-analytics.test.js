const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function load(file, context) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), context);
}

test("player records consented, visible slides once and reports aggregate images", () => {
  const parentMessages = [];
  const parent = { postMessage: (message, origin) => parentMessages.push({ ...message, origin }) };
  const handlers = {};
  const timeouts = new Map();
  let time = 0;
  let observed;
  const site = "https://www.example.org";
  const window = {
    parent,
    setInterval() { return 7; },
    clearInterval() {},
    setTimeout(fn) { timeouts.set(++time, fn); return time; },
    clearTimeout(id) { timeouts.delete(id); },
    addEventListener(name, fn) { handlers[name] = fn; },
  };
  const document = { referrer: site + "/news/", hidden: false, addEventListener() {} };
  const node = { isConnected: true, querySelector: () => ({ naturalWidth: 100 }) };
  const root = {};
  load("public/sp-analytics.js", {
    window, document, URL,
    IntersectionObserver: class {
      constructor(fn) { observed = fn; }
      observe(element) { assert.equal(element, root); }
    },
  });
  const api = window.SlideshowProTelemetry.create({
    analyticsProtocol: 1, wpApiBase: "https://example.org", slug: "example-show", slides: [{}, {}],
  }, root);
  const grant = (granted, origin = site) => handlers.message({ source: parent, origin, data: {
    type: "slideshow-pro-analytics-v1", slug: "example-show", granted,
  } });
  const view = (index) => {
    api.slide(index, "IMAGE", node, () => ({ onStage: true, playing: true }));
    for (const fn of timeouts.values()) fn();
    timeouts.clear();
  };
  api.connect();
  observed([{ isIntersecting: true, intersectionRatio: 0.5 }]);
  grant(true, "https://unrelated.example");
  view(0);
  assert.deepEqual(parentMessages.map(({event}) => event), ["ready"]);
  grant(true);
  view(0);
  view(0);
  view(1);
  api.complete();
  handlers.pagehide({ persisted: false });
  assert.deepEqual(parentMessages.map(({event}) => event),
    ["ready", "show_open", "playback_start", "playback_complete", "viewed_images"]);
  assert.equal(parentMessages.at(-1).value, 2);
  assert.ok(parentMessages.every(({origin}) => origin === site));
  grant(false);
  api.record("share");
  assert.equal(parentMessages.length, 5);
});

test("embed binds the registered iframe to fresh consent and publishes only safe fields", () => {
  const responses = [];
  const calls = [];
  const tracking = [];
  const handlers = {};
  let consent = false;
  const iframe = {
    src: "https://shows.example.org/example-show/index.html",
    contentWindow: { postMessage: (message, origin) => responses.push({ ...message, origin }) },
    closest: () => ({ dataset: { spSlug: "example-show" } }),
    isConnected: true
  };
  const window = {
    slideshowProAnalyticsEndpoint: "https://www.example.org/wp-json/slideshow-pro/v1/analytics/event",
    dirschlAnalyticsConfig: { type: "news" },
    dirschlAnalytics: { hasConsent: () => consent, track: (...args) => tracking.push(args) },
    addEventListener(name, fn) { handlers[name] = fn; },
    setInterval() { return 10; }
  };
  load("wordpress/slideshow-pro/assets/embed-analytics.js", {
    window, document: { querySelectorAll: () => [iframe], addEventListener() {} }, URL,
    localStorage: { getItem: () => null }, fetch: async (...args) => calls.push(args),
  });
  const send = (event, options = {}) => handlers.message({
    source: options.source ?? iframe.contentWindow,
    origin: options.origin ?? "https://shows.example.org",
    data: { type: "slideshow-pro-analytics-v1", slug: "example-show", event, ...options.data },
  });
  send("ready", { origin: "https://unrelated.example" });
  send("ready", { source: {} });
  assert.equal(responses.length, 0);
  send("ready");
  assert.equal(responses.at(-1).granted, false);
  send("show_open");
  assert.equal(calls.length, 0);
  consent = true;
  send("ready");
  send("show_open", { data: { email: "private@example.org" } });
  send("show_open");
  send("viewed_images", { data: { value: 3 } });
  send("viewed_images", { data: { value: -1 } });
  consent = false;
  send("share");
  assert.deepEqual(tracking.map(([action]) => action), ["gallery.open", "news.gallery", "gallery.images"]);
  assert.deepEqual(calls.map(([, options]) => JSON.parse(options.body)), [
    { schema: 1, slug: "example-show", event_type: "show_open" },
    { schema: 1, slug: "example-show", event_type: "viewed_images", value: 3 }
  ]);
});
