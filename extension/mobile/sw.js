// 共有メニューから届いた文を、端末の中で受け取る(サーバーには送らない)。それ以外の通信には触らない
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const share = new URL("share", self.registration.scope).href;
  if (e.request.method === "POST" && e.request.url === share) e.respondWith(receive(e.request));
});

async function receive(request) {
  let text = "";
  try {
    const form = await request.formData();
    const file = form.get("file");
    text = file instanceof File && file.size ? await file.text() : String(form.get("text") || form.get("title") || "");
  } catch {
    // 読めなければ空で渡し、ページで知らせる
  }
  const cache = await caches.open("loc-share");
  await cache.put(new URL("shared-text", self.registration.scope).href, new Response(text));
  return Response.redirect(new URL("./?shared=1", self.registration.scope).href, 303);
}
