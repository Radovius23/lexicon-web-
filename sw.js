/* Web version service worker: photos (/_blob/<id>) from the local cache or the private bucket, and the app itself offline */
const U = "https://iccmbdlumzazqirrqsaj.supabase.co", K = "sb_publishable_tdcj6WhDxn_t6Hji6I7TRA_uFxRW6Mj", CACHE = "lexicon-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
const open = () => new Promise((res, rej) => { const r = indexedDB.open("lexicon-web", 1); r.onupgradeneeded = () => { const d = r.result; for (const s of ["docs", "assets", "kv"]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const get = (st, k) => open().then(d => new Promise((res, rej) => { const q = d.transaction(st).objectStore(st).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
const put = (st, k, v) => open().then(d => new Promise((res, rej) => { const t = d.transaction(st, "readwrite"); t.objectStore(st).put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }));
async function blob(id) {
  const a = await get("assets", id).catch(() => null); if (a) return new Response(a.bytes, {headers: {"content-type": a.type || "application/octet-stream"}});
  const au = await get("kv", "auth").catch(() => null); if (!au) return new Response("not signed in", {status: 401});
  const r = await fetch(U + "/storage/v1/object/authenticated/assets/" + au.u + "/" + id, {headers: {Authorization: "Bearer " + au.t, apikey: K}});
  if (!r.ok) return new Response("not found", {status: 404});
  const type = r.headers.get("content-type") || "application/octet-stream", buf = await r.arrayBuffer(); put("assets", id, {type, bytes: buf}).catch(() => {});
  return new Response(buf, {headers: {"content-type": type}});
}
self.addEventListener("fetch", e => { const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  const i = u.pathname.indexOf("/_blob/"); if (i >= 0) { e.respondWith(blob(u.pathname.slice(i + 7).replace(/[^0-9a-zA-Z_-]/g, ""))); return; }
  /* the app: network first (always the newest version), cache when offline */
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, {ignoreSearch: true}).then(r => r || new Response("offline", {status: 503})))); });
