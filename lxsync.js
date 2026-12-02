/* Lexicon cloud sync (Supabase). Shared by the Mac app and the private web version.
   - every record is one row in public.docs (owner, path, data, deleted, updated_at)
   - local first: the app always reads/writes locally; changes are pushed when online
   - pull = rows changed since the last cursor; a change still waiting to be pushed wins
   - photos/files go to the private storage bucket "assets" under <user id>/<asset id> */
(function () {
  const CFG = {url: "https://iccmbdlumzazqirrqsaj.supabase.co", key: "sb_publishable_tdcj6WhDxn_t6Hji6I7TRA_uFxRW6Mj"};
  const P = "lxsync:";
  const lget = (k, d) => { try { const v = localStorage.getItem(P + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lset = (k, v) => { try { if (v === undefined) localStorage.removeItem(P + k); else localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) {} };
  const hash = v => { const s = v === undefined ? "∅" : JSON.stringify(v); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + ":" + s.length; };

  const S = {sb: null, user: null, H: null, state: "off", err: "", last: lget("last", 0), dirty: lget("dirty", {}), aq: lget("aq", {}), known: null,
    busy: false, again: false, timer: 0, ch: null, assetsAt: 0, pendingReload: false};
  const saveDirty = () => lset("dirty", S.dirty), saveAq = () => lset("aq", S.aq);
  let knownT = 0; const saveKnown = () => { clearTimeout(knownT); knownT = setTimeout(() => lset("known", S.known), 400); };

  /* ---------- UI: badge + panel + sign-in ---------- */
  const css = `.lxs-b{position:fixed;right:14px;bottom:14px;z-index:2147482000;display:flex;align-items:center;gap:7px;padding:7px 11px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(18,18,20,.86);color:#eee;font:600 12px -apple-system,system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:0 6px 20px rgba(0,0,0,.35);opacity:.75;transition:opacity .2s}
.lxs-b:hover{opacity:1}.lxs-b i{width:8px;height:8px;border-radius:50%;background:#888;display:block}.lxs-b.ok i{background:#3ecf8e}.lxs-b.sync i{background:#f5b942;animation:lxsP 1s infinite alternate}.lxs-b.err i{background:#ff5d5d}.lxs-b.off i{background:#888}
@keyframes lxsP{to{opacity:.3}}
.lxs-ov{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;background:rgba(0,0,0,.6);font:14px -apple-system,system-ui,sans-serif}
.lxs-ov.gate{background:radial-gradient(ellipse at 50% 30%,#23201b,#0b0a09)}
.lxs-c{width:min(400px,92vw);background:#1b1b1d;color:#eee;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:22px;display:flex;flex-direction:column;gap:11px;box-shadow:0 30px 80px rgba(0,0,0,.6)}
.lxs-c h3{margin:0;font-size:18px}.lxs-c p{margin:0;opacity:.72;line-height:1.45}.lxs-c input{padding:10px 12px;border-radius:10px;border:1px solid #444;background:#0f0f10;color:#eee;font-size:15px}
.lxs-c .row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}.lxs-c button{padding:9px 14px;border-radius:10px;border:1px solid #444;background:#2a2a2d;color:#eee;font-weight:600;cursor:pointer}
.lxs-c button.pri{background:#3ecf8e;border-color:#3ecf8e;color:#08140e}.lxs-c .e{color:#ff8a8a;min-height:1em;font-size:13px}.lxs-c .m{font:12px ui-monospace,Menlo,monospace;opacity:.6}
.lxs-n{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147482500;display:flex;gap:10px;align-items:center;padding:9px 12px 9px 16px;border-radius:12px;background:#1b1b1d;color:#eee;border:1px solid rgba(62,207,142,.5);font:600 13px -apple-system,system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.45)}
.lxs-n button{padding:6px 12px;border-radius:8px;border:0;background:#3ecf8e;color:#08140e;font-weight:700;cursor:pointer}.lxs-n button.x{background:transparent;color:#aaa}
.lxs-n{width:max-content;max-width:calc(100vw - 24px);box-sizing:border-box;flex-wrap:wrap;justify-content:center;top:calc(10px + env(safe-area-inset-top,0px))}
@media (max-width:760px){.lxs-b{top:calc(6px + env(safe-area-inset-top,0px));bottom:auto;right:8px;padding:5px 9px;font-size:11px;opacity:.85}}`;
  function ui() { if (document.getElementById("lxs-css")) return; const st = document.createElement("style"); st.id = "lxs-css"; st.textContent = css; (document.head || document.documentElement).appendChild(st); }
  function badge() { if (!document.body) return; ui(); let b = document.getElementById("lxs-b");
    if (!b) { b = document.createElement("button"); b.id = "lxs-b"; b.className = "lxs-b"; b.type = "button"; b.onclick = panel; document.body.appendChild(b); }
    const L = {ok: "Synced", sync: "Syncing…", err: "Sync problem", off: S.user ? "Offline" : "Sync off"};
    b.className = "lxs-b " + S.state; b.innerHTML = "<i></i>" + (L[S.state] || "") + (Object.keys(S.dirty).length && S.state !== "sync" ? " · " + Object.keys(S.dirty).length : "");
    b.title = S.user ? "Cloud sync · " + (S.user.email || "") + (S.err ? "\n" + S.err : "") : "Sign in to sync with your other devices"; }
  function setState(s, e) { S.state = s; S.err = e ? String(e.message || e) : ""; if (s === "ok") { S.last = Date.now(); lset("last", S.last); } badge(); }
  function ov(html, gate) { ui(); const d = document.createElement("div"); d.className = "lxs-ov" + (gate ? " gate" : ""); d.innerHTML = '<div class="lxs-c">' + html + "</div>"; document.body.appendChild(d); if (!gate) d.addEventListener("click", e => { if (e.target === d) d.remove(); }); return d; }
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  function signInForm(gate) { return new Promise(res => {
    const d = ov('<h3>' + (gate ? "Lexicon" : "Sync with your devices") + '</h3><p>' + (gate ? "Private. Sign in with your Supabase account." : "Sign in once — your dictionary and journal will stay the same on the Mac, the web and your phone.") + '</p>' +
      '<form class="lxs-f" style="display:flex;flex-direction:column;gap:10px"><input name="email" type="email" autocomplete="username" placeholder="Email" required><input name="password" type="password" autocomplete="current-password" placeholder="Password" required>' +
      '<div class="e"></div><div class="row">' + (gate ? "" : '<button type="button" class="x">Not now</button>') + '<button class="pri">Sign in</button></div></form>', gate);
    const f = d.querySelector("form"), er = d.querySelector(".e"); setTimeout(() => f.email.focus(), 30);
    const x = d.querySelector(".x"); if (x) x.onclick = () => { d.remove(); res(false); };
    f.onsubmit = async ev => { ev.preventDefault(); er.textContent = ""; const btn = f.querySelector(".pri"); btn.disabled = true; btn.textContent = "Signing in…";
      try { const {data, error} = await S.sb.auth.signInWithPassword({email: f.email.value.trim(), password: f.password.value}); if (error) throw error; d.remove(); await onUser(data.user); res(true); }
      catch (e) { er.textContent = /fetch|network/i.test(String(e.message)) ? "No connection to the sync server" : (e.message || "Could not sign in"); btn.disabled = false; btn.textContent = "Sign in"; } };
  }); }
  function panel() { if (!S.user) { signInForm(false); return; }
    const n = Object.keys(S.dirty).length, a = Object.keys(S.aq).length;
    const d = ov('<h3>Cloud sync</h3><p>Signed in as <b>' + esc(S.user.email) + '</b></p><p class="m">' + (S.last ? "Last sync: " + new Date(S.last).toLocaleString() : "Not synced yet") + "<br>Waiting to upload: " + n + " records, " + a + " files" + (S.err ? "<br>⚠ " + esc(S.err) : "") + "</p>" +
      '<div class="row"><button class="so">Sign out</button><button class="x">Close</button><button class="pri now">Sync now</button></div>');
    d.querySelector(".x").onclick = () => d.remove(); d.querySelector(".now").onclick = () => { d.remove(); run(); };
    d.querySelector(".so").onclick = async () => { d.remove(); await signOut(); }; }
  function notifyRemote() { if (document.hidden) { S.pendingReload = true; return; }
    if (document.getElementById("lxs-n")) return; const n = document.createElement("div"); n.id = "lxs-n"; n.className = "lxs-n";
    n.innerHTML = "<span>☁ Updated on another device</span><button>Refresh</button><button class=\"x\">Later</button>"; document.body.appendChild(n);
    n.querySelector("button").onclick = () => location.reload(); n.querySelector(".x").onclick = () => n.remove(); }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { if (S.pendingReload && !Object.keys(S.dirty).length) { location.reload(); return; } kick(300); } });
  window.addEventListener("online", () => kick(300)); window.addEventListener("offline", () => setState("off"));
  window.addEventListener("focus", () => kick(500));

  /* ---------- engine ---------- */
  function kick(ms) { clearTimeout(S.timer); S.timer = setTimeout(run, ms == null ? 1200 : ms); }
  function mark(path) { S.dirty[path] = Date.now(); saveDirty(); if (S.user) kick(); else badge(); }
  function markAsset(id) { S.aq[id] = 1; saveAq(); if (S.user) kick(); }
  async function run() { if (!S.user || !S.sb) { badge(); return; } if (!navigator.onLine) { setState("off"); return; }
    if (S.busy) { S.again = true; return; } S.busy = true; setState("sync");
    try { await push(); await pull(); await pushAssets(); if (S.H.pullAssets && Date.now() - S.assetsAt > 10 * 60e3) { S.assetsAt = Date.now(); await pullAssets(); } setState("ok"); }
    catch (e) { console.warn("[sync]", e); setState(navigator.onLine ? "err" : "off", e); }
    S.busy = false; if (S.again) { S.again = false; kick(400); } }
  async function push() { const H = S.H; const keys = Object.keys(S.dirty); let i = 0;
    while (i < keys.length) { const rows = [], stamp = {}; let size = 0;
      while (i < keys.length && rows.length < 200 && size < 3e6) { const p = keys[i++]; stamp[p] = S.dirty[p]; const has = H.docs.has(p); const data = has ? H.docs.get(p) : null; size += has ? JSON.stringify(data).length : 10; rows.push({owner: S.user.id, path: p, data, deleted: !has}); }
      const {error} = await S.sb.from("docs").upsert(rows, {onConflict: "owner,path"}); if (error) throw error;
      for (const r of rows) { if (S.dirty[r.path] === stamp[r.path]) delete S.dirty[r.path]; S.known[r.path] = hash(r.deleted ? undefined : r.data); }
      saveDirty(); saveKnown(); badge(); } }
  async function pull() { const H = S.H; const cur = lget("cursor", ""); const from = cur ? new Date(new Date(cur).getTime() - 15e3).toISOString() : ""; let off = 0, max = cur, changed = 0;
    for (;;) { let q = S.sb.from("docs").select("path,data,deleted,updated_at").order("updated_at", {ascending: true}).order("path", {ascending: true}).range(off, off + 499);
      if (from) q = q.gte("updated_at", from); const {data, error} = await q; if (error) throw error;
      for (const r of data) { if (!max || r.updated_at > max) max = r.updated_at; if (S.dirty[r.path]) continue;
        const h = hash(r.deleted ? undefined : r.data); const lh = hash(H.docs.has(r.path) ? H.docs.get(r.path) : undefined);
        if (h !== lh) { if (r.deleted) { H.docs.delete(r.path); await H.persist(r.path, undefined); } else { H.docs.set(r.path, r.data); await H.persist(r.path, r.data); } changed++; }
        S.known[r.path] = h; }
      if (data.length < 500) break; off += 500; }
    if (max) lset("cursor", max); saveKnown(); if (changed && S.ready) { if (H.onRemote) H.onRemote(changed); else notifyRemote(); } return changed; }
  async function pushAssets() { const ids = Object.keys(S.aq); for (const id of ids) { const a = await S.H.assets.get(id).catch(() => null);
      if (a && a.bytes) { const {error} = await S.sb.storage.from("assets").upload(S.user.id + "/" + id, new Blob([a.bytes], {type: a.type || "application/octet-stream"}), {upsert: true, contentType: a.type || "application/octet-stream"}); if (error && !/exists/i.test(error.message)) throw error; }
      delete S.aq[id]; saveAq(); badge(); } }
  async function remoteAssets() { const out = new Set(); for (let off = 0; ; off += 1000) { const {data, error} = await S.sb.storage.from("assets").list(S.user.id, {limit: 1000, offset: off}); if (error) throw error; for (const o of data) if (o.name && !o.name.startsWith(".")) out.add(o.name); if (data.length < 1000) break; } return out; }
  async function pullAssets() { const H = S.H; const local = new Set((await H.assets.list()).map(a => a.id)); const remote = await remoteAssets();
    for (const id of remote) { if (local.has(id) || S.aq[id]) continue; const {data, error} = await S.sb.storage.from("assets").download(S.user.id + "/" + id); if (error) { console.warn("[sync] asset", id, error); continue; }
      await H.assets.put(id, data.type || "application/octet-stream", new Uint8Array(await data.arrayBuffer())); } }
  function live() { if (S.ch) { try { S.sb.removeChannel(S.ch); } catch (e) {} }
    S.ch = S.sb.channel("lx-docs").on("postgres_changes", {event: "*", schema: "public", table: "docs", filter: "owner=eq." + S.user.id}, () => kick(700)).subscribe(); }

  /* first sign-in on this device: what only exists here is uploaded, what is in the cloud wins */
  async function firstSync() { const H = S.H; const remote = new Set(); for (let off = 0; ; off += 1000) { const {data, error} = await S.sb.from("docs").select("path").range(off, off + 999); if (error) throw error; data.forEach(r => remote.add(r.path)); if (data.length < 1000) break; }
    S.dirty = {}; for (const p of H.docs.keys()) if (!remote.has(p)) S.dirty[p] = Date.now(); saveDirty(); S.known = {}; lset("cursor", "");
    let rA = new Set(); try { rA = await remoteAssets(); } catch (e) {} for (const a of await H.assets.list()) if (!rA.has(a.id)) S.aq[a.id] = 1; saveAq();
    await push(); await pull(); lset("synced", S.user.id); }
  async function onUser(u) { if (!u) return; S.user = u; badge();
    if (lget("synced", "") !== u.id) { setState("sync"); try { await firstSync(); setState("ok"); } catch (e) { console.warn("[sync] first", e); setState("err", e); } }
    else if (navigator.onLine) { /* fresh data before the app reads it; give up waiting after 4 s */
      S.busy = true; setState("sync"); const p = push().then(pull).then(() => setState("ok"), e => { console.warn("[sync] start", e); setState("err", e); }).finally(() => { S.busy = false; });
      await Promise.race([p, new Promise(r => setTimeout(r, 4000))]); }
    live(); S.ready = true; kick(1500); if (!S.tick) S.tick = setInterval(() => kick(0), 60e3); }
  async function signOut() { try { await S.sb.auth.signOut(); } catch (e) {} S.user = null; S.ready = false; if (S.ch) try { S.sb.removeChannel(S.ch); } catch (e) {}
    ["cursor", "known", "synced", "dirty", "aq"].forEach(k => lset(k, undefined)); S.dirty = {}; S.aq = {}; S.known = {};
    if (S.H.onSignOut) await S.H.onSignOut(); setState("off"); }

  /* detect changes made while sync was not running (offline edits, imports) */
  function scan() { const H = S.H; const K = S.known; let n = 0;
    for (const [p, v] of H.docs) { const h = hash(v); if (K[p] !== h && !S.dirty[p]) { S.dirty[p] = Date.now(); n++; } }
    for (const p in K) if (!H.docs.has(p) && K[p] !== hash(undefined) && !S.dirty[p]) { S.dirty[p] = Date.now(); n++; }
    if (n) saveDirty(); }

  /* host: {docs: Map, persist(path, data|undefined), assets:{list, get, put}, pullAssets?, onRemote?, onSignOut?, gate?} */
  window.LXSync = {
    mark, markAsset, run: () => run(), get user() { return S.user; }, get state() { return S.state; },
    async init(H) { S.H = H; S.known = lget("known", {});
      if (!window.supabase || !window.supabase.createClient) { console.warn("[sync] supabase lib missing"); return false; }
      S.sb = window.supabase.createClient(CFG.url, CFG.key, {auth: {persistSession: true, autoRefreshToken: true, storageKey: "lxsync-auth"}});
      if (H.onToken) S.sb.auth.onAuthStateChange((ev, sess) => H.onToken(sess));
      const ready = () => new Promise(r => document.body ? r() : document.addEventListener("DOMContentLoaded", r, {once: true}));
      let u = null; try { const {data} = await S.sb.auth.getSession(); u = data && data.session && data.session.user; if (H.onToken) H.onToken(data && data.session); } catch (e) {}
      if (u && lget("synced", "") === u.id) scan();
      await ready(); badge();
      if (u) { await onUser(u); return true; }
      if (H.gate) { await signInForm(true); return true; }
      return false; },
    signIn: () => signInForm(false), signOut
  };
})();
