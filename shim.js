/* Local stand-in for the claude.ai runtime: db / user / assets / downloads / sample, backed by window.__lxBackend */
(() => {
  const B0 = window.__lxBackend; if (!B0) return;
  const clone = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
  const docs = new Map(Object.entries(B0.docs || {}));
  /* cloud sync: every local write is also queued for upload (see lxsync.js) */
  const LX = window.LXSync;
  const B = Object.assign({}, B0, {put: (p, d) => { B0.put(p, d); if (LX) LX.mark(p); }, del: p => { B0.del(p); if (LX) LX.mark(p); },
    assetPut: async (id, t, b) => { const r = await B0.assetPut(id, t, b); if (LX) LX.markAsset(id); return r; }});
  const READY = (async () => {
    if (B0.load) { const o = await B0.load(); for (const k in o) docs.set(k, o[k]); }
    if (!LX) return;
    const host = {docs, persist: (p, d) => d === undefined ? B0.del(p) : B0.put(p, d),
      assets: {list: () => B0.assetList(), put: (id, t, b) => B0.assetPut(id, t, b),
        get: async id => { if (B0.assetGet) return B0.assetGet(id); const r = await fetch("/_blob/" + id); if (!r.ok) return null; return {type: r.headers.get("content-type"), bytes: new Uint8Array(await r.arrayBuffer())}; }},
      pullAssets: !B0.web, gate: !!B0.web, onToken: B0.onToken, onSignOut: B0.onSignOut};
    const p = LX.init(host).catch(e => console.warn("[sync] init", e));
    if (B0.web) await p; else await Promise.race([p, new Promise(r => setTimeout(r, 4500))]);
  })();
  const seg = p => p.split("/").filter(Boolean);
  const snapDoc = (path) => ({id: seg(path).pop(), exists: docs.has(path), data: () => clone(docs.get(path))});
  function doc(path) {
    return {path, id: seg(path).pop(),
      get: async () => { await READY; return snapDoc(path); },
      set: async (d, o) => { await READY; const v = o && o.merge && docs.has(path) ? Object.assign(clone(docs.get(path)), clone(d)) : clone(d); docs.set(path, v); B.put(path, v); },
      update: async d => { await READY; const v = Object.assign(clone(docs.get(path) || {}), clone(d)); docs.set(path, v); B.put(path, v); },
      delete: async () => { await READY; docs.delete(path); B.del(path); },
      collection: n => col(path + "/" + n), onSnapshot: (fn) => { READY.then(() => fn(snapDoc(path))); return () => {}; }};
  }
  function col(path, q) {
    q = q || {w: [], o: null, l: 0};
    const run = () => { const pre = path + "/"; let out = [];
      for (const [k, v] of docs) if (k.startsWith(pre) && !k.slice(pre.length).includes("/")) out.push({id: k.slice(pre.length), v});
      for (const [f, op, val] of q.w) out = out.filter(d => { const x = f === "__name__" ? d.id : (d.v || {})[f]; return op === ">" ? x > val : op === ">=" ? x >= val : op === "<" ? x < val : op === "<=" ? x <= val : op === "==" ? x === val : op === "!=" ? x !== val : true; });
      if (q.o) { const [f, dir] = q.o; out.sort((a, b) => { const x = f === "__name__" ? a.id : (a.v || {})[f], y = f === "__name__" ? b.id : (b.v || {})[f]; return (x > y ? 1 : x < y ? -1 : 0) * (dir === "desc" ? -1 : 1); }); } else out.sort((a, b) => a.id < b.id ? -1 : 1);
      if (q.l) out = out.slice(0, q.l);
      const ds = out.map(d => ({id: d.id, exists: true, data: () => clone(d.v), ref: doc(pre + d.id)})); return {docs: ds, size: ds.length, empty: !ds.length, forEach: f => ds.forEach(f)}; };
    return {path, id: seg(path).pop(), doc: id => doc(path + "/" + (id || Math.random().toString(36).slice(2))),
      where: (f, op, v) => col(path, {w: q.w.concat([[f, op, v]]), o: q.o, l: q.l}), orderBy: (f, dir) => col(path, {w: q.w, o: [f, dir], l: q.l}), limit: n => col(path, {w: q.w, o: q.o, l: n}),
      get: async () => { await READY; return run(); }, onSnapshot: fn => { READY.then(() => fn(run())); return () => {}; }};
  }
  const db = {doc, collection: col};
  const uid = "local";
  const user = {id: async () => uid, me: async () => ({id: uid, name: B.userName || "", guest: false}), isOwner: () => true, canEdit: () => true, can: () => true, profiles: async ids => Object.fromEntries((ids || []).map(i => [i, {id: i, name: ""}])), search: async () => []};
  const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  const assets = {
    upload: async (blob) => { const id = hex(); const buf = new Uint8Array(await blob.arrayBuffer()); const type = blob.type || "application/octet-stream"; await B.assetPut(id, type, buf); return {id, url: "/_blob/" + id, sizeBytes: buf.length, contentType: type}; },
    list: async () => { const as = await B.assetList(); return {assets: as.map(a => Object.assign({url: "/_blob/" + a.id}, a)), usage: {files: as.length, bytes: as.reduce((s, a) => s + (a.sizeBytes || 0), 0), maxFiles: 1e6, maxBytes: 1e12}}; },
    delete: async idOrUrl => { const id = String(idOrUrl).replace(/^.*\/_blob\//, ""); await B.assetDel(id); return {id}; }
  };
  const downloads = {save: async ({filename, data}) => { let bytes; if (typeof data === "string") bytes = new TextEncoder().encode(data); else if (data instanceof Blob) bytes = new Uint8Array(await data.arrayBuffer()); else bytes = new Uint8Array(data.buffer ? data.buffer : data); const ok = await B.saveFile(filename, bytes); if (!ok) throw {code: "declined"}; return {status: "saved"}; }};
  /* Claude via the Anthropic API, only when the user saved an API key (menu: Lexicon → Claude API key…) */
  const key = B.getKey ? B.getKey() : ""; let sample = null;
  if (key) {
    const MODEL = B.model || "claude-sonnet-5-5";
    const b64 = async blob => { const buf = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); };
    const call = async (body, signal) => { let r; try { r = await fetch("https://api.anthropic.com/v1/messages", {method: "POST", signal, headers: {"content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true"}, body: JSON.stringify(body)}); }
      catch (e) { if (e && e.name === "AbortError") throw {code: "cancelled", message: "Cancelled"}; throw {code: "network", message: "No internet connection"}; }
      const j = await r.json().catch(() => ({})); if (!r.ok) throw {code: r.status === 429 ? "rate_limited" : r.status === 401 ? "not_granted" : "error", message: (j.error && j.error.message) || ("HTTP " + r.status)}; return j; };
    sample = async (input, opts = {}) => {
      const msgs = typeof input === "string" ? [{role: "user", content: input}] : input.map(m => ({role: m.role, content: m.content}));
      if (opts.images && opts.images.length) { const last = msgs[msgs.length - 1]; const blocks = []; for (const im of opts.images) blocks.push({type: "image", source: {type: "base64", media_type: im.type || "image/jpeg", data: await b64(im)}}); last.content = blocks.concat(typeof last.content === "string" ? [{type: "text", text: last.content}] : last.content); }
      const tools = (opts.tools || []).map(t => ({name: t.name, description: t.description || "", input_schema: t.inputSchema || {type: "object", properties: {}}}));
      let text = "", res;
      for (let round = 0; round < 10; round++) {
        res = await call(Object.assign({model: MODEL, max_tokens: opts.maxTokens || 8000, messages: msgs}, tools.length ? {tools} : {}), opts.signal);
        const t = (res.content || []).filter(c => c.type === "text").map(c => c.text).join(""); text += (text && t ? "\n" : "") + t;
        if (opts.onText && t) opts.onText({text, delta: t});
        if (res.stop_reason !== "tool_use" || !tools.length) break;
        msgs.push({role: "assistant", content: res.content}); const results = [];
        for (const c of res.content.filter(c => c.type === "tool_use")) { const tool = opts.tools.find(x => x.name === c.name); let out; try { out = tool ? await tool.execute(c.input || {}) : {error: "unknown tool"}; } catch (e) { out = {error: String(e && e.message || e)}; } results.push({type: "tool_result", tool_use_id: c.id, content: typeof out === "string" ? out : JSON.stringify(out ?? null)}); }
        msgs.push({role: "user", content: results});
      }
      return {text, truncated: res && res.stop_reason === "max_tokens"};
    };
    sample.json = async (input, opts) => {
      const add = "\n\nReply with valid JSON only — no prose, no code fences.";
      const inp = typeof input === "string" ? input + add : input.map((m, i, a) => i === a.length - 1 && typeof m.content === "string" ? {role: m.role, content: m.content + add} : m);
      const r = await sample(inp, opts); let t = r.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
      try { return JSON.parse(t); } catch (e) { const m = t.match(/[\[{][\s\S]*[\]}]/); if (m) { try { return JSON.parse(m[0]); } catch (e2) {} } throw {code: "bad_json", message: "Claude returned something that is not JSON", text: r.text}; }
    };
    sample.limits = async () => ({images: {maxCount: 4, maxBytes: 5 * 1024 * 1024, mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"]}});
  }
  const caps = {db, user, assets, downloads, sample};
  window.claude = {use: async name => {
    return caps[name] || null; }};
})();

/* API key dialog, opened from the app menu */
(() => { const B = window.__lxBackend; if (!B || !B.onAskKey) return;
  B.onAskKey(() => { const d = document.createElement("div"); d.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:grid;place-items:center;font:14px system-ui";
    d.innerHTML = '<form style="background:#1c1c1e;color:#eee;padding:22px;border-radius:14px;width:min(460px,90vw);display:flex;flex-direction:column;gap:10px"><b style="font-size:16px">Claude API key</b><span style="opacity:.75">Needed only for the Claude features (generation, analysis, photos). Get a key at console.anthropic.com → API keys. It is stored only on this Mac.</span><input id="lxk" type="password" placeholder="sk-ant-…" style="padding:9px;border-radius:8px;border:1px solid #555;background:#111;color:#eee"><div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" id="lxkx" style="padding:8px 14px">Remove key</button><button type="button" id="lxkc" style="padding:8px 14px">Cancel</button><button style="padding:8px 14px">Save</button></div></form>';
    document.body.append(d); const f = d.querySelector("form"); d.querySelector("#lxk").focus();
    d.querySelector("#lxkc").onclick = () => d.remove(); d.querySelector("#lxkx").onclick = () => B.setKey("").then(() => location.reload());
    f.onsubmit = ev => { ev.preventDefault(); const v = d.querySelector("#lxk").value.trim(); if (v) B.setKey(v).then(() => location.reload()); }; }); })();

/* Touch ID for the journal lock (Mac app only) */
(() => { const B = window.__lxBackend; if (!B || !B.bioAvail) return; let ok = false; try { ok = B.bioAvail(); } catch (e) {} if (!ok) return;
  const seen = new WeakSet(); let viaBio = false;
  const say = m => { try { toast(m); } catch (e) {} };
  const FP = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true" style="vertical-align:-4px;margin-right:6px"><path d="M12 11v3a6 6 0 0 1-1.2 3.6"/><path d="M8.5 9.5A3.5 3.5 0 0 1 15.5 11v2.5a9 9 0 0 1-.9 3.9"/><path d="M6 8a7 7 0 0 1 13 3.5V13"/><path d="M5 12v1a7 7 0 0 1-.8 3.2"/><path d="M18.6 16.6c-.3.9-.7 1.7-1.2 2.4"/><path d="M8 4.6A9 9 0 0 1 20.7 9"/></svg>';
  async function tryBio(f) { const inp = f.querySelector("#jl-pin"); if (!inp) return; let pin = null;
    try { pin = await B.bioGet(); } catch (e) { return; } if (!pin || !f.isConnected) return;
    viaBio = true; inp.value = pin; f.requestSubmit();
    setTimeout(() => { if (viaBio && typeof J !== "undefined" && !J.unlocked) { B.bioClear(); say("The saved PIN no longer fits — type it once and Touch ID will remember the new one"); } viaBio = false; }, 500); }
  function hook() { const f = document.getElementById("jl-form"); if (!f || seen.has(f)) return; seen.add(f);
    const row = f.querySelector(".row"); const has = B.bioHas();
    const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.innerHTML = FP + "Touch ID"; b.title = has ? "Open with Touch ID" : "Type your PIN once — then Touch ID can open the journal"; b.disabled = !has;
    b.onclick = () => tryBio(f); if (row) row.insertBefore(b, row.children[1] || null);
    if (has) setTimeout(() => tryBio(f), 250); }
  new MutationObserver(hook).observe(document.documentElement, {childList: true, subtree: true});
  document.addEventListener("submit", ev => { const f = ev.target; if (!f || f.id !== "jl-form" || viaBio) return; const v = ((f.querySelector("#jl-pin") || {}).value || "").trim();
    setTimeout(() => { if (typeof J !== "undefined" && J.unlocked && v) { const first = !B.bioHas(); B.bioSave(v).then(r => { if (r && first) say("Touch ID is on — next time just touch the sensor"); }); } }, 400); }, true);
})();
