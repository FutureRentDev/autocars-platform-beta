import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import vm from "node:vm";
import { MessageChannel } from "node:worker_threads";
const root = resolve(import.meta.dirname, "../apps/web/dist");
const manifest = JSON.parse(
  await readFile(resolve(root, "manifest.webmanifest"), "utf8"),
);
assert.equal(manifest.id, "/");
assert.equal(manifest.scope, "/");
assert.equal(manifest.display, "standalone");
assert.equal(manifest.launch_handler.client_mode, "navigate-existing");
assert.equal(manifest.prefer_related_applications, false);
for (const size of ["192x192", "512x512"]) {
  const icon = manifest.icons.find((i) => i.sizes === size);
  assert.ok(icon, `Missing ${size} icon`);
  const pathname = new URL(icon.src, "https://autocars.example").pathname;
  assert.ok((await stat(resolve(root, pathname.replace(/^\//, "")))).size > 0);
}
const html = await readFile(resolve(root, "index.html"), "utf8");
assert.match(html, /rel="manifest"/);
assert.match(html, /apple-touch-icon/);
// A missing favicon can fall through to the SPA's HTML with HTTP 200.
// Check the actual published file bytes, not just whether the link exists.
const faviconLinks = [
  ...html.matchAll(
    /<link\b[^>]*rel="(?:icon|shortcut icon)"[^>]*href="([^"]+)"[^>]*>/g,
  ),
];
assert.ok(faviconLinks.length, "Missing favicon links");
for (const [, href] of faviconLinks) {
  const pathname = new URL(href, "https://autocars.example").pathname;
  const bytes = await readFile(resolve(root, pathname.replace(/^\//, "")));
  if (pathname.endsWith(".png")) {
    assert.equal(
      bytes.subarray(0, 8).toString("hex"),
      "89504e470d0a1a0a",
      "Favicon must be a real PNG",
    );
  } else if (pathname.endsWith(".ico")) {
    assert.equal(
      bytes.subarray(0, 4).toString("hex"),
      "00000100",
      "Favicon must be a real ICO",
    );
  } else assert.fail("Use a PNG/ICO favicon for reliable browser support");
}
const handlers = new Map(),
  shown = [],
  opened = [];
let windows = [];
let openingAllowed = true;
const scope = {
  location: new URL("https://autocars.example/sw.js"),
  registration: {
    scope: "https://autocars.example/",
    showNotification: async (title, options) =>
      shown.push({ title, ...options }),
  },
  clients: {
    claim: async () => {},
    matchAll: async () => windows,
    openWindow: async (url) => {
      opened.push(url);
      if (!openingAllowed) throw new Error("Browser declined the launch");
      return { url };
    },
  },
  addEventListener: (name, fn) => {
    const list = handlers.get(name) || [];
    list.push(fn);
    handlers.set(name, list);
  },
  skipWaiting: async () => {},
};
vm.runInNewContext(
  await readFile(resolve(root, "sw.js"), "utf8"),
  {
    self: scope,
    location: scope.location,
    registration: scope.registration,
    URL,
    URLSearchParams,
    MessageChannel,
    Request,
    Response,
    Headers,
    console,
    setTimeout,
    clearTimeout,
    navigator: { userAgent: "PWA verification" },
    fetch: async () => {
      throw new Error("No network in worker verification");
    },
  },
  { timeout: 1000 },
);
async function dispatch(name, event) {
  const waits = [];
  for (const handler of handlers.get(name) || [])
    handler({ ...event, waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
}
await dispatch("push", {
  data: {
    json: () => ({
      title: "Review complete",
      body: "Your vehicle is published.",
      path: "/workspace",
      tag: "test",
    }),
  },
});
assert.equal(shown[0].title, "Review complete");
assert.equal(shown[0].data.path, "/workspace");
async function tap(path) {
  let closed = false;
  await dispatch("notificationclick", {
    notification: {
      data: { path },
      close() {
        closed = true;
      },
    },
  });
  assert.ok(closed);
}
for (const path of [
  "//evil.example/phishing",
  "/\\evil.example",
  "/account?reset=private",
  "/api/auth/me",
]) {
  await tap(path);
  assert.equal(opened.pop(), "https://autocars.example/account");
}
for (const path of [
  "/chat/lead-123",
  "/cars/car-456",
  "/workspace?tab=businesses",
  "/workspace?tab=reports",
  "/payment?id=order-789",
]) {
  await tap(path);
  assert.equal(opened.pop(), "https://autocars.example" + path);
}

const calls = [];
function windowClient(name, standalone, url = "https://autocars.example/") {
  return {
    url,
    postMessage(message, [port]) {
      assert.equal(message.type, "AUTOCARS_WINDOW_MODE");
      port.postMessage(standalone);
      port.close();
    },
    async navigate(destination) {
      calls.push([name, destination]);
      return {
        async focus() {
          calls.push([name, "focused"]);
        },
      };
    },
  };
}
const tab = windowClient("browser tab", false);
const installed = windowClient("installed app", true);
const unrelated = windowClient("other site", true, "https://other.example/");
windows = [tab, unrelated, installed];
await tap("/chat/lead-123");
assert.deepEqual(calls.splice(0), [
  ["installed app", "https://autocars.example/chat/lead-123"],
  ["installed app", "focused"],
]);
assert.deepEqual(opened, []);

windows = [tab];
await tap("/cars/car-456");
assert.equal(opened.pop(), "https://autocars.example/cars/car-456");
assert.deepEqual(calls, []);

windows = [
  {
    ...tab,
    postMessage(_message, [port]) {
      port.close();
    },
  },
  installed,
];
await tap("/chat/lead-123");
assert.deepEqual(calls.splice(0), [
  ["installed app", "https://autocars.example/chat/lead-123"],
  ["installed app", "focused"],
]);
assert.deepEqual(opened, []);

windows = [
  tab,
  {
    ...installed,
    async navigate() {
      throw new Error("Window closed");
    },
  },
];
await tap("/workspace?tab=businesses");
assert.equal(opened.pop(), "https://autocars.example/workspace?tab=businesses");
assert.deepEqual(calls, []);

openingAllowed = false;
windows = [tab];
await tap("/payment?id=order-789");
assert.equal(opened.pop(), "https://autocars.example/payment?id=order-789");
assert.deepEqual(calls.splice(0), [
  ["browser tab", "https://autocars.example/payment?id=order-789"],
  ["browser tab", "focused"],
]);
console.log(
  "PWA checks passed: install manifest/icons, push display, and notification routing to the installed app or exact web destination.",
);
