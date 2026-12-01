/* Web version: IndexedDB storage behind the same backend interface the Mac app gives (window.__lxBackend) */
(() => {
  const NAME = "lexicon-web"; let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { const d = r.result; for (const s of ["docs", "assets", "kv"]) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const req = (store, mode, fn) => open().then(d => new Promise((res, rej) => { const t = d.transaction(store, mode); const q = fn(t.objectStore(store)); t.oncomplete = () => res(q && "result" in q ? q.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }));
  const B = {web: true, docs: {},
    load: () => open().then(d => new Promise((res, rej) => { const o = {}; const c = d.transaction("docs").objectStore("docs").openCursor();
      c.onsuccess = () => { const cur = c.result; if (cur) { o[cur.key] = cur.value; cur.continue(); } else res(o); }; c.onerror = () => rej(c.error); })),
    put: (p, v) => { req("docs", "readwrite", s => s.put(v, p)).catch(e => console.warn("idb put", e)); },
    del: p => { req("docs", "readwrite", s => s.delete(p)).catch(() => {}); },
    assetPut: async (id, type, bytes) => { const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); await req("assets", "readwrite", s => s.put({type, bytes: u8.slice().buffer}, id)); return true; },
    assetGet: async id => { const v = await req("assets", "readonly", s => s.get(id)); return v ? {type: v.type, bytes: new Uint8Array(v.bytes)} : null; },
    assetList: async () => (await req("assets", "readonly", s => s.getAllKeys())).map(id => ({id, contentType: "", sizeBytes: 0})),
    assetDel: async id => { await req("assets", "readwrite", s => s.delete(id)); return true; },
    saveFile: async (name, bytes) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes])); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true; },
    getKey: () => "",
    onToken: sess => { req("kv", "readwrite", s => s.put(sess ? {t: sess.access_token, u: sess.user.id} : null, "auth")).catch(() => {}); },
    onSignOut: async () => { for (const s of ["docs", "assets", "kv"]) await req(s, "readwrite", st => st.clear()).catch(() => {}); location.reload(); }
  };
  window.__lxBackend = B;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(e => console.warn("sw", e));
})();
