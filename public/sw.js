// Service worker ระบบโคเนื้อ WC — ให้เปิดหน้าที่เคยเปิดได้ตอนไม่มีสัญญาณ
// ข้อมูลบันทึก (POST) ไม่ผ่านที่นี่: หน้าเว็บเก็บคิวเองใน localStorage แล้วส่งเมื่อมีสัญญาณ
const VERSION = "wc-v1";
const STATIC = VERSION + "-static";
const PAGES = VERSION + "-pages";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("wc-") && !k.startsWith(VERSION)).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function pageKey(request) {
  const url = new URL(request.url);
  const rsc = request.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
  url.searchParams.delete("_rsc");
  return (rsc ? "rsc:" : "html:") + url.pathname + url.search;
}

async function networkFirst(request, key) {
  const cache = await caches.open(PAGES);
  try {
    const res = await fetch(request);
    if (res.ok && res.type === "basic") cache.put(key, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(key);
    if (hit) return hit;
    if (request.mode === "navigate") {
      const home = await cache.match("html:/");
      if (home) return home;
      return new Response(
        '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="font-family:sans-serif;padding:24px">' +
          "<h3>ไม่มีสัญญาณอินเทอร์เน็ต</h3><p>หน้านี้ยังไม่เคยเปิดตอนมีสัญญาณ จึงยังไม่มีในเครื่อง ลองกลับไปหน้าที่เคยเปิดแล้ว</p></body>",
        { headers: { "Content-Type": "text/html; charset=utf-8" } }
      );
    }
    throw e;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/auth/")) return; // เข้าสู่ระบบ/ออก ต้องสดเสมอ

  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|woff2?|css|js)$/.test(url.pathname)) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }
  if (url.pathname.startsWith("/_next/")) return;
  // หน้าเว็บ, ข้อมูล RSC ตอนเปลี่ยนหน้า และ API แบบ GET: ใช้ของสดก่อน ไม่มีสัญญาณค่อยใช้ของที่เก็บไว้
  event.respondWith(networkFirst(req, pageKey(req)));
});
