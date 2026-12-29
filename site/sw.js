importScripts("config.js");
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
// Sempre busca a versão nova; a cópia guardada só serve para abrir o aplicativo sem internet. Os dados vêm de outro endereço e nunca são guardados.
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open("telas");
    try {
      const r = await fetch(e.request);
      if (r.ok) e.waitUntil(c.put(u.pathname, r.clone()));
      return r;
    } catch { return await c.match(u.pathname) || Response.error(); }
  })());
});
self.addEventListener("push", e => e.waitUntil((async () => {
  let n = { titulo: "TRILHUS", corpo: "Você tem um novo aviso. Toque para entrar e ver." };
  try {
    const s = await (await (await caches.open("acesso")).match("sessao"))?.text();
    const r = await fetch(self.API_TRANSPORTE.replace(/\/$/, "") + "/api/avisos", { headers: { "x-sessao": s || "" } });
    if (r.ok) n = (await r.json()).find(x => !x.lida) || n;
  } catch { /* mostra o aviso genérico */ }
  await self.registration.showNotification(n.titulo, { body: n.corpo, icon: "icone-192.png", tag: "aviso-" + (n.id || "geral"), data: n.titulo === "Seu ônibus saiu" ? "#onibus-" + n.usuario : "#avisos" });
  for (const c of await self.clients.matchAll()) c.postMessage("aviso"); // atualiza o sininho de quem está com a tela aberta
})()));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(self.registration.scope + (e.notification.data || "#avisos")));
});
