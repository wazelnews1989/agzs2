// Сводки АГЗС — фоновый помощник: показывает уведомления, даже когда приложение закрыто.
const params = new URL(self.location).searchParams;
const API = params.get("api");
const DEV = params.get("dev");
const TOK = params.get("tok");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("push", e => {
  e.waitUntil((async () => {
    // Сразу показываем уведомление: Safari отключает уведомления сайту, если push пришёл, а показа не было.
    await self.registration.showNotification("Сводки АГЗС", { body: "Загружаю…", tag: "agzs-wait", icon: "icon.png", silent: true });
    let msgs = [];
    try {
      const ctl = new AbortController(); setTimeout(() => ctl.abort(), 15000);
      const r = await fetch(API, { method: "POST", body: JSON.stringify({ a: "inbox", dev: DEV, tok: TOK }), signal: ctl.signal });
      const j = await r.json();
      if (j && j.ok && Array.isArray(j.data)) msgs = j.data;
    } catch (err) {}
    const waiting = await self.registration.getNotifications({ tag: "agzs-wait" });
    if (!msgs.length) {
      const others = (await self.registration.getNotifications()).filter(n => n.tag !== "agzs-wait");
      if (others.length) { waiting.forEach(n => n.close()); return; }
      msgs = [{ id: "x", title: "Сводки АГЗС", body: "Есть новости. Откройте приложение." }];
    }
    for (const m of msgs) {
      await self.registration.showNotification(m.title, {
        body: m.body,
        tag: "agzs-" + m.id,
        icon: "icon.png",
        vibrate: m.urgent ? [300, 150, 300, 150, 300] : [200],
        requireInteraction: !!m.urgent,
        data: { url: self.registration.scope },
      });
    }
    waiting.forEach(n => n.close());
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || self.registration.scope;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of list) {
      if (c.url.startsWith(self.registration.scope) && "focus" in c) { c.postMessage("refresh"); return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});

// Быстрое открытие: страницу и картинки отдаём из памяти телефона сразу, а свежие версии скачиваем фоном.
// Новую версию приложения страница замечает сама (version.json) и перезагружается на неё.
const SHELL = "agzs-shell-v1";
const STATIC = /\.(?:png|jpg|jpeg|svg|js|json|webp)$/i;
async function fromNet(req, key, cache){
  const r = await fetch(req, { cache: "no-cache" });
  if (r && r.ok) await cache.put(key, r.clone());
  return r;
}
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || /(?:version\.json|sw\.js)$/.test(url.pathname)) return;
  const isPage = req.mode === "navigate", isStatic = STATIC.test(url.pathname);
  if (!isPage && !isStatic) return;
  const key = url.origin + url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(SHELL);
    if (isPage && url.searchParams.has("v")) return fromNet(req, key, cache).catch(() => cache.match(key));   // переход на новую версию
    const hit = await cache.match(key);
    const net = fromNet(req, key, cache);
    if (hit){ e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  })());
});
