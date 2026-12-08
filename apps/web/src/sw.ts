/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  precacheAndRoute,
  createHandlerBoundToURL,
} from "workbox-precaching";
import { registerRoute, NavigationRoute } from "workbox-routing";
import { notificationRoute } from "@autocars/core/notification-route";
import { pwaWindowModeRequest } from "./pwa-window";
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: any };
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST, {
  ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^brand$/],
});
registerRoute(
  new NavigationRoute(createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api(?:\/|$)/, /^\/uploads\//],
  }),
);
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});
self.addEventListener("push", (event) => {
  let data: any = {};
  try {
    data = event.data?.json() || {};
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title || "AutoCars", {
      body: data.body || "You have a new update.",
      icon: "/icon-192.png",
      badge: "/badge.png",
      tag: data.tag,
      data: { path: typeof data.path === "string" ? data.path : "/account" },
    }),
  );
});
function isInstalledWindow(client: WindowClient) {
  return new Promise<boolean>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const finish = (standalone: boolean) => {
      clearTimeout(timeout);
      port1.close();
      resolve(standalone);
    };
    const timeout = setTimeout(() => finish(false), 200);
    port1.onmessage = (event) => finish(event.data === true);
    try {
      client.postMessage({ type: pwaWindowModeRequest }, [port2]);
    } catch {
      finish(false);
    }
  });
}

async function openNotification(path: unknown) {
  const destination = notificationRoute(path);
  const url = new URL(
    typeof path === "string" && destination ? path : "/account",
    self.location.origin,
  );
  // Only the workspace tab and payment ID are needed for notification routes.
  const query = new URLSearchParams();
  if (destination?.kind === "workspace" && url.searchParams.has("tab"))
    query.set("tab", destination.tab);
  if (destination?.kind === "payment") query.set("id", destination.id);
  url.search = query.toString();
  url.hash = "";
  const windows = (
    await self.clients.matchAll({ type: "window", includeUncontrolled: true })
  ).filter((client) => new URL(client.url).origin === url.origin);
  const standalone = await Promise.all(windows.map(isInstalledWindow));
  const appWindow = windows.find((_, index) => standalone[index]);
  if (appWindow) {
    try {
      const navigated = await appWindow.navigate(url.href);
      if (navigated) {
        await navigated.focus();
        return;
      }
    } catch {
      // The app may have closed while handling the tap.
    }
  }
  // Let the browser launch the installed app when no app window is reachable.
  const opened = await self.clients.openWindow(url.href).catch(() => null);
  if (opened) return;
  const fallback = windows.find((client) => client !== appWindow);
  if (fallback) {
    const navigated = await fallback.navigate(url.href).catch(() => null);
    await navigated?.focus().catch(() => {});
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openNotification(event.notification.data?.path));
});
