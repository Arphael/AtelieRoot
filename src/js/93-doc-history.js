"use strict";
/* ====== 93. Historial de cada documento ====== */
// A small history per document. A version is the text that was on disk just before a change (Workspace.text already has
// it, so no copy is kept in memory): the first change after opening the document and then at most one every 10 minutes,
// also before taking a change made by another program. One file per document, .atelieroot/history/<path of the .md>.json;
// in temporary mode, 'hist:<id>' in this browser. Files are read only to add a version or while the window is open.
// A failure here is only logged: it never stops saving a document.
const HV_GAP = 10 * 60000, HV_MAX = 20, HV_NAMED = 10, HV_DAYS = 30, HV_BYTES = 1024 * 1024, HV_DIR = '.atelieroot/history/';
const HV = { last: new Map(), q: Promise.resolve(), view: null, ign: new WeakSet() };     // last: id -> when its last version was kept
function hvQ(fn){ const r = HV.q.then(fn); HV.q = r.catch(e => { console.warn('history:', e); }); return r; }

/* ---- where it is stored ---- */
// 'notas/plan.md' -> '.atelieroot/history/notas/plan.md.json' (several folders: after the label of its folder)
function hvPath(p, be){ const i = be.multi ? p.indexOf('/') + 1 : 0; return p.slice(0, i) + HV_DIR + p.slice(i) + '.json'; }
const hvValid = j => (j && Array.isArray(j.items) ? j.items : []).filter(x => x && typeof x.md === 'string' && typeof x.at === 'number').sort((a, b) => a.at - b.at);
function hvStore(n){
  if (!Workspace.active){
    const k = 'hist:' + n.id;
    return { load: async () => hvValid(await DB.get(k)), save: items => items.length ? DB.set(k, { v: 1, items }) : hvDbDel(k) };
  }
  return n.path ? hvFile(hvPath(n.path, Workspace.be), Workspace.be) : null;
}
function hvFile(file, be){
  return {
    async load(){ const r = await be.read(file, true); if (!r) return []; try { return hvValid(JSON.parse(r.text)); } catch(_){ return []; } },
    async save(items){
      if (!items.length){ try { await be.remove(file, false); } catch(e){ if (e.code !== 'missing') throw e; } return; }
      await hvIgnore(file.slice(0, file.indexOf(HV_DIR)), be);
      await be.write(file, JSON.stringify({ v: 1, items }));
    },
  };
}
const hvDbDel = k => DB.open().then(db => new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }));
// the history does not go to git (other lines of the file stay)
async function hvIgnore(prefix, be){
  const part = be.multi ? be.parts[be.partOf(prefix.slice(0, -1))].be : be;
  if (HV.ign.has(part)) return; HV.ign.add(part);
  const f = '.atelieroot/.gitignore', r = await part.read(f, true), text = r ? r.text : 'trash/\n';
  if (!/^\/?history\/?\s*$/m.test(text)) await part.write(f, text + (text && !text.endsWith('\n') ? '\n' : '') + 'history/\n');
}

/* ---- limits ---- */
const hvSize = items => new Blob([JSON.stringify(items)]).size;
// unnamed versions go first, oldest first; the newest one and the named ones stay
function hvTrim(items){
  const old = Date.now() - HV_DAYS * 86400000;
  let out = items.filter((x, i) => x.name || i === items.length - 1 || x.at >= old);
  while (out.length > HV_MAX || (out.length > 1 && hvSize(out) > HV_BYTES)){
    const i = out.findIndex((x, k) => !x.name && k < out.length - 1); if (i < 0) break;
    out.splice(i, 1);
  }
  return out;
}
const hvSame = (a, md, ex) => !!a && a.md === md && JSON.stringify(a.ex || null) === JSON.stringify(ex || null);
async function hvAdd(store, md, ex, why, name){
  if (!store || !md.trim()) return false;
  const items = await store.load(), last = items[items.length - 1];
  if (hvSame(last, md, ex)){                                         // nothing new since the last one: only its name can change
    if (!name || last.name === name) return false;
    last.name = name; await store.save(items); return true;
  }
  items.push(Object.assign({ at: Math.max(Date.now(), last ? last.at + 1 : 0), md, why }, ex ? { ex } : {}, name ? { name } : {}));
  await store.save(hvTrim(items)); return true;
}
const hvDue = id => Date.now() - (HV.last.get(id) || 0) >= HV_GAP;
function hvKeep(n, md, ex, why){                                      // automatic versions: at most one every HV_GAP
  if (!hvDue(n.id)) return HV.q;
  const store = hvStore(n); if (!store) return HV.q;
  HV.last.set(n.id, Date.now()); md = md.replace(/\r\n?/g, '\n');          // Windows line ends are not a change
  return hvQ(() => hvAdd(store, md, ex, why)).catch(() => {});
}

/* ---- when a version is kept ---- */
const hvPersist = wsPersist;
wsPersist = async () => {
  const W = Workspace; let was = [];
  if (W.active){ stash(); was = wsUnsaved().filter(n => hvDue(n.id) && W.text[n.path] !== undefined).map(n => ({ n, md: W.text[n.path], ex: W.extras[n.id] })); }
  await hvPersist();
  for (const x of was) if (x.n.path && W.text[x.n.path] !== undefined && W.text[x.n.path] !== x.md) await hvKeep(x.n, x.md, x.ex, 'edit');
};
const hvAdopt = wsAdoptDisk;                                          // another program changed the file
wsAdoptDisk = (n, disk) => { const md = Workspace.text[n.path], ex = Workspace.extras[n.id]; hvAdopt(n, disk); if (md !== undefined && md !== disk.text) hvKeep(n, md, ex, 'outside'); };
const hvPutDoc = IDB.putDoc, hvDelDoc = IDB.delDoc;                   // temporary mode
IDB.putDoc = async (id, html, mod, rev) => {
  const base = Sync.docs[id], r = await hvPutDoc(id, html, mod, rev);
  if (r && r.ok && base && base.html !== html && hvDue(id)){ const md = wsMdText(base.html); if (md !== wsMdText(html)) hvKeep({ id }, md, wsCapture(base.html), 'edit'); }
  return r;
};
IDB.delDoc = async (id, rev) => { await hvDelDoc(id, rev); hvQ(() => hvDbDel('hist:' + id)).catch(() => {}); };
const hvOpenDoc = openDoc;
openDoc = id => { if (id !== state.current) HV.last.delete(id); return hvOpenDoc(id); };

/* ---- the history follows its document ---- */
const hvSyncTree = wsSyncTree;
wsSyncTree = async () => {
  const before = new Map(); for (const [id, r] of (Workspace.nodes || new Map())) if (r.type === 'doc' && r.path) before.set(id, r.path);
  await hvSyncTree();
  const be = Workspace.be, moved = [];
  walk(state.tree, n => { const from = before.get(n.id); if (n.type === 'doc' && n.path && from && from !== n.path) moved.push([from, n.path]); });
  if (moved.length) await hvQ(() => hvFollow(moved, be)).catch(() => {});
};
async function hvFollow(moved, be){
  const have = new Set((await be.list(true)).filter(e => e.t === 'f').map(e => e.p)), read = [];
  for (const [from, to] of moved){ const a = hvPath(from, be); if (have.has(a)) read.push([from, to, a, await hvFile(a, be).load()]); }     // all read first: two documents may swap names
  for (const [, , a] of read) await hvFile(a, be).save([]);
  for (const [from, to, , items] of read){
    // links to images point to the folder the document is in now (90-images.js copies the ones it uses)
    const x = imgAssetsOf(from, be).rel, y = imgAssetsOf(to, be).rel;
    if (x !== y) items.forEach(i => { i.md = i.md.split('](' + x).join('](' + y).split('src="' + x).join('src="' + y); });
    const dest = hvFile(hvPath(to, be), be), there = await dest.load();
    await dest.save(hvTrim(there.concat(items).sort((p, q) => p.at - q.at)));
  }
}

/* ---- cleaning: files nobody changed in 30 days (named versions stay while the document, or its copy in the trash, exists) ---- */
async function hvSweep(){
  const W = Workspace, be = W.be; if (!W.active) return;
  const old = Date.now() - HV_DAYS * 86400000, docs = new Set(), trash = new Set();
  walk(state.tree, n => { if (n.type === 'doc' && n.path) docs.add(hvPath(n.path, be)); });
  (state.trash || []).forEach(t => walk([t.node], n => trash.add(wsSafeName(n.name, true) + '.md.json')));
  for (const e of await be.list(true)){
    if (e.t !== 'f' || e.m >= old || !e.p.includes(HV_DIR) || !e.p.endsWith('.json')) continue;
    const f = hvFile(e.p, be), named = docs.has(e.p) || trash.has(wsBase(e.p)) ? (await f.load()).filter(x => x.name) : [];
    await f.save(named);
  }
}
const hvLoadWs = wsLoad;
wsLoad = async be => { const r = await hvLoadWs(be); HV.last.clear(); setTimeout(() => { if (Workspace.be === be) hvQ(hvSweep).catch(() => {}); }, 8000); return r; };

/* ---- comparing two texts by lines ---- */
// [' ' same, '-' only in a, '+' only in b]; ka, kb: what is compared, if it is not the text itself. Equal lines at both ends are taken out first; if what is left is too big for
// the table, it is shown as replaced instead of blocking the page.
function hvDiff(a, b, ka = a, kb = b){
  let s = 0, ea = a.length, eb = b.length; const out = [];
  while (s < ea && s < eb && ka[s] === kb[s]) out.push([' ', b[s++]]);
  while (ea > s && eb > s && ka[ea - 1] === kb[eb - 1]){ ea--; eb--; }
  const n = ea - s, m = eb - s;
  if (n * m > 4e6 || !n || !m){ for (let i = s; i < ea; i++) out.push(['-', a[i]]); for (let j = s; j < eb; j++) out.push(['+', b[j]]); }
  else {
    const w = m + 1, t = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = ka[s + i] === kb[s + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m){
      if (i < n && j < m && ka[s + i] === kb[s + j]){ out.push([' ', b[s + j]]); i++; j++; }
      else if (i < n && (j >= m || t[(i + 1) * w + j] >= t[i * w + j + 1])) out.push(['-', a[s + i++]]);
      else out.push(['+', b[s + j++]]);
    }
  }
  for (let j = eb; j < b.length; j++) out.push([' ', b[j]]);
  return out;
}
// what is compared: the number of a list item does not count (taking one out renumbers the rest), except in code
function hvKeys(lines){ let code = false; return lines.map(s => { if (/^\s*(```|~~~)/.test(s)){ code = !code; return s; } return code ? s : s.replace(/^(\s*)\d+([.)]\s)/, '$1#$2'); }); }
const hvLines = x => x.replace(/\n$/, '').split('\n');
function hvPaintDiff(box, d, parts){
  const near = new Uint8Array(d.length);
  d.forEach((x, i) => { if (x[0] !== ' ') for (let k = Math.max(0, i - 3); k <= Math.min(d.length - 1, i + 3); k++) near[k] = 1; });
  box.textContent = '';
  const row = (cls, sign, text) => { const r = document.createElement('div'), g = document.createElement('span'), t = document.createElement('span'); r.className = 'hv-l ' + cls; g.className = 'hv-g'; g.textContent = sign; t.className = 'hv-t'; t.textContent = text.replace(/(data:[\w/+.-]+;base64,)[\w+/=]{40,}/g, '$1…'); r.append(g, t); box.appendChild(r); return r; };
  if (!d.some(x => x[0] !== ' ')){ row('hv-skip', '', T('hist.same')); }
  const all = !d.some(x => x[0] !== ' '); let shown = 0, first = true;
  for (let i = 0; i < d.length; i++){
    if (shown >= 2000){ row('hv-skip', '', T('hist.more', { n: d.length - i })); break; }
    if (!all && !near[i]){ let k = i; while (k < d.length && !near[k]) k++; row('hv-skip', '', T('hist.skip', { n: k - i })); i = k - 1; continue; }
    const r = row(d[i][0] === '-' ? 'hv-del' : d[i][0] === '+' ? 'hv-add' : '', d[i][0] === '-' ? '−' : d[i][0], d[i][1]); r.dataset.d = d[i][0]; shown++;
    if (parts && parts.link.has(i)){ r.dataset.i = i; r.setAttribute('role', 'checkbox'); r.setAttribute('aria-checked', 'false'); r.tabIndex = first ? 0 : -1; first = false; }
  }
}

/* ---- restoring only some lines ---- */
// Which changed lines go together, { link: index in d -> Set of indexes }: a line and its new text (they share words),
// a code block whose fence changed, a table whose heading changed (half of one would break the document).
function hvParts(d){
  const link = new Map(), blank = x => !x[1].trim();
  d.forEach((x, i) => { if (x[0] !== ' ' && !blank(x)) link.set(i, new Set([i])); });
  const join = (i, j) => { const a = link.get(i), b = link.get(j); if (!a || !b || a === b) return; b.forEach(k => { a.add(k); link.set(k, a); }); };
  const fence = s => /^\s*(```|~~~)/.test(s), sep = s => /^\s*\|[\s:|-]+\|?\s*$/.test(s) && s.includes('-');
  for (const side of ['-', '+']){
    const idx = d.map((x, i) => i).filter(i => d[i][0] === ' ' || d[i][0] === side);
    const whole = (from, to, key) => { const c = idx.slice(from, to + 1).filter(i => link.has(i)); if (c.length && key.some(k => link.has(idx[k]))) c.forEach(i => join(c[0], i)); };
    for (let k = 0; k < idx.length; k++){
      const s = d[idx[k]][1]; let e = k;
      if (fence(s)){ e++; while (e < idx.length - 1 && !fence(d[idx[e]][1])) e++; e = Math.min(e, idx.length - 1); whole(k, e, [k, e]); }
      else if (/^\s*\|/.test(s)){ while (e < idx.length - 1 && /^\s*\|/.test(d[idx[e + 1]][1])) e++; whole(k, e, [k, ...idx.map((_, i) => i).slice(k, e + 1).filter(i => sep(d[idx[i]][1]))]); }
      k = e;
    }
  }
  const words = s => new Set(s.replace(/^\s*\d+[.)]\s/, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
  const like = (a, b) => { const x = words(a), y = words(b); let n = 0; x.forEach(w => { if (y.has(w)) n++; }); return n / Math.max(1, x.size, y.size); };
  for (let i = 0; i < d.length; i++){
    if (d[i][0] === ' ') continue;
    let e = i; while (e < d.length && (d[e][0] !== ' ' || blank(d[e]))) e++;        // blank lines in between do not separate a paragraph from its new text
    const of = c => { const r = []; for (let k = i; k < e; k++) if (d[k][0] === c && link.has(k)) r.push(k); return r; }, del = of('-'), add = of('+');
    let from = 0;
    if (del.length * add.length <= 40000) for (const x of del){
      let best = -1, top = 0.4;
      for (let k = from; k < add.length; k++){ const s = d[x][1], t = d[add[k]][1], v = (fence(s) && fence(t)) || (sep(s) && sep(t)) ? 1 : like(s, t); if (v >= top && (best < 0 || v > top)){ top = v; best = k; } }
      if (best >= 0){ join(x, add[best]); from = best + 1; }
    }
    i = e;
  }
  return { link };
}
// the document now with the ticked lines: red ones come in, green ones go out. Every line keeps the blank lines it had
// around in its own text, so a paragraph stays a paragraph and a list item stays in its list.
function hvBuild(a, b, d, pick){
  const gaps = t => { const up = [], down = []; let n = 0; t.forEach((s, i) => { up[i] = n; n = s.trim() ? 0 : n + 1; }); n = 0; for (let i = t.length - 1; i >= 0; i--){ down[i] = n; n = t[i].trim() ? 0 : n + 1; } return { up, down }; };
  const ga = gaps(a), gb = gaps(b), out = []; let i = 0, j = 0, last = null;
  d.forEach(([c, s], k) => {
    const g = c === '-' ? { up: ga.up[i], down: ga.down[i] } : { up: gb.up[j], down: gb.down[j] };
    if (c !== '+') i++; if (c !== '-') j++;
    if (!s.trim() || (c === '-' && !pick.has(k)) || (c === '+' && pick.has(k))) return;
    if (last) for (let n = Math.max(last.down, g.up); n > 0; n--) out.push('');
    out.push(s); last = g;
  });
  return out.join('\n') + '\n';
}
// puts Markdown in the editor touching only the blocks that change: the others are the same elements, with their
// comments, «do not copy» marks, folds and widths. In a block that changes, marks go to the same text if it is still there.
function hvMerge(md){
  const t = document.createElement('template'); t.innerHTML = wsHtml(md);
  const key = el => wsMdText(imgUnresolve(el.outerHTML)), olds = [...ed.children], news = [...t.content.children], gone = document.createElement('div'), fresh = [];
  let i = 0, j = 0;
  hvDiff(olds.map(key), news.map(key)).forEach(([c]) => {
    if (c === ' ') news[j++].replaceWith(olds[i++]);
    else if (c === '-') gone.appendChild(olds[i++].cloneNode(true));
    else fresh.push(news[j++]);
  });
  const root = { children: fresh, ownerDocument: document };
  if (fresh.length) wsApplyNoCopy(root, wsCaptureNoCopy(gone));
  wsApplyCmts(fresh.length ? root : { children: [...t.content.children], ownerDocument: document }, wsCaptureCmts(gone));
  const tables = [...gone.querySelectorAll('table[data-cw]')];
  fresh.filter(x => x.tagName === 'TABLE').forEach(y => {
    const k = tables.findIndex(x => x.rows[0].cells.length === y.rows[0].cells.length); if (k < 0) return;
    const [x] = tables.splice(k, 1); y.setAttribute('data-cw', '');
    [...x.rows[0].cells].forEach((c, n) => { const v = c.getAttribute('data-w'), q = y.rows[0].cells[n]; if (v){ q.setAttribute('data-w', v); q.style.width = v + '%'; } });
  });
  ed.replaceChildren(...t.content.childNodes);
}

/* ---- the window ---- */
const hvNow = () => { stash(); const h = state.docs[state.current] || ''; return { md: wsMdText(h), ex: wsCapture(h) }; };
const hvWhen = at => new Date(at).toLocaleString(I18n.lang, { dateStyle: 'medium', timeStyle: 'short' });
async function openHistory(){
  const n = findNode(state.current); if (!n || n.type !== 'doc') return;
  if (Workspace.active && !n.path) await wsSaveNow();                 // a new document: it needs its file first
  const store = hvStore(n); if (!store){ toast(T('hist.failed')); return; }
  let items; try { items = await hvQ(() => store.load()); } catch(_){ toast(T('hist.failed')); return; }
  if (state.current !== n.id) return;
  const btn = (k, cls) => '<button type="button" class="btn' + (cls || '') + '" data-hv="' + k + '">' + esc(T('hist.' + k)) + '</button>';
  card.innerHTML = '<div id="hvWrap"><h2></h2><div class="hv-main"><div class="hv-side"><div class="hv-list" role="listbox"></div></div>' +
    '<div class="hv-view"><div class="hv-cmp"><span class="tl-seg" role="group"><button type="button" data-hv="cur">' + esc(T('hist.cur')) + '</button><button type="button" data-hv="prev">' + esc(T('hist.prev')) + '</button></span><span class="hv-key"></span></div><div id="hvDiff" tabindex="0"></div></div></div>' +
    '<div class="hv-ask" hidden></div><div class="btns hv-btns">' + btn('new') + btn('delall') + '<span class="hv-gap"></span>' + btn('name') + btn('del') + btn('copy') + btn('restore', ' primary') + btn('close') + '</div></div>';
  card.querySelector('h2').textContent = T('hist.title', { name: n.name });
  card.querySelector('.hv-list').setAttribute('aria-label', T('hvBtn.aria')); card.querySelector('.tl-seg').setAttribute('aria-label', T('hist.compare'));
  HV.view = { n, store, items: items.reverse(), sel: 0, prev: false, now: hvNow().md };
  veil.classList.add('show'); hvPaint();
  (card.querySelector('.hv-row') || card.querySelector('[data-hv="new"]')).focus();
}
function hvPaint(){
  const V = HV.view, list = card.querySelector('.hv-list'); if (!V || !list) return;
  V.sel = Math.max(0, Math.min(V.sel, V.items.length - 1));
  list.textContent = '';
  V.items.forEach((x, i) => {
    const b = document.createElement('button'), t = document.createElement('span'), w = document.createElement('span');
    b.type = 'button'; b.className = 'hv-row' + (i === V.sel ? ' on' : ''); b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(i === V.sel));
    t.className = 'hv-n'; t.textContent = x.name || hvWhen(x.at);
    w.className = 'hv-w'; w.textContent = (x.name ? hvWhen(x.at) + ' · ' : '') + T({ edit: 'hist.why-edit', outside: 'hist.why-outside', restore: 'hist.why-restore' }[x.why] || 'hist.why-manual');
    b.append(t, w); b.onclick = () => { V.sel = i; hvAsk(null); hvPaint(); card.querySelectorAll('.hv-row')[i].focus(); };
    list.appendChild(b);
  });
  if (!V.items.length){ const e = document.createElement('div'); e.className = 'hv-empty'; e.textContent = T('hist.empty'); list.appendChild(e); }
  const x = V.items[V.sel], before = V.items[V.sel + 1], q = k => card.querySelector('[data-hv="' + k + '"]');
  if (!before) V.prev = false;
  ['name', 'del', 'copy', 'restore', 'delall', 'cur'].forEach(k => { q(k).disabled = !x; }); q('prev').disabled = !before;
  q('cur').setAttribute('aria-pressed', String(!V.prev)); q('prev').setAttribute('aria-pressed', String(V.prev));
  card.querySelector('.hv-key').textContent = x ? T(V.prev ? 'hist.key-prev' : 'hist.key-cur') : '';
  const box = card.querySelector('#hvDiff');
  V.pick = new Set(); V.d = null; V.parts = null; box.textContent = '';
  if (x){
    V.a = hvLines(V.prev ? before.md : x.md); V.b = hvLines(V.prev ? x.md : V.now); V.d = hvDiff(V.a, V.b, hvKeys(V.a), hvKeys(V.b));
    V.parts = V.prev ? null : hvParts(V.d);                            // lines are restored into the document now, so only when comparing with it
    hvPaintDiff(box, V.d, V.parts); box.scrollTop = 0;
  }
  hvPickPaint();
}
function hvPickPaint(){
  const V = HV.view; card.querySelectorAll('#hvDiff [data-i]').forEach(r => r.setAttribute('aria-checked', String(V.pick.has(+r.dataset.i))));
  const n = V.parts ? new Set([...V.pick].map(i => V.parts.link.get(i))).size : 0;
  card.querySelector('[data-hv="restore"]').textContent = n ? T('hist.restore-n', { n }) : T('hist.restore');
}
function hvPick(r){
  const V = HV.view, set = V.parts && V.parts.link.get(+r.dataset.i); if (!set) return;
  const on = !V.pick.has(+r.dataset.i); set.forEach(i => { if (on) V.pick.add(i); else V.pick.delete(i); });
  hvPickPaint();
}
// a question or a name, in the same window: ask = { text, input, ok }
function hvAsk(ask){
  const box = card.querySelector('.hv-ask'), btns = card.querySelector('.hv-btns'); if (!box) return;
  box.hidden = !ask; btns.hidden = !!ask; box.textContent = ''; if (!ask) return;
  const l = document.createElement('label'); l.textContent = ask.text; box.appendChild(l);
  let inp = null;
  if (ask.input !== undefined){ inp = document.createElement('input'); inp.id = 'hvName'; inp.maxLength = 80; inp.value = ask.input; l.htmlFor = 'hvName'; box.appendChild(inp); }
  const mk = (k, key, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + cls; b.dataset.hv = k; b.textContent = T(key); box.appendChild(b); return b; };
  mk('no', 'btn.cancel', '').onclick = () => { hvAsk(null); hvFocus(); };
  const go = () => { const v = inp ? inp.value.trim() : ''; hvAsk(null); ask.ok(v); };
  const yes = mk('yes', ask.yes || 'btn.ok', ' primary'); yes.onclick = go;
  if (inp){ inp.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); go(); } }; inp.focus(); inp.select(); } else yes.focus();
}
const hvFocus = () => { const r = card.querySelector('.hv-row.on') || card.querySelector('[data-hv="new"]'); if (r) r.focus(); };
// every change reads the file again (another tab may have written it) and paints the result; at: the version to select
async function hvChange(fn, at){
  const V = HV.view; if (!V) return;
  try {
    const items = await hvQ(async () => { await fn(V.store); return V.store.load(); });
    if (HV.view !== V) return;
    V.items = items.reverse(); const i = V.items.findIndex(x => x.at === at); if (i >= 0) V.sel = i; else if (at === 'new') V.sel = 0;
    hvPaint(); hvFocus();
  } catch(_){ toast(T('hist.failed')); }
}
// named versions are never dropped on their own, so they have their own limits
function hvNameOk(items, name){
  if (!name) return true;
  const named = items.filter(x => x.name);
  if (named.length > HV_NAMED || hvSize(named) > HV_BYTES){ toast(T('hist.too-many', { n: HV_NAMED })); return false; }
  return true;
}
const HV_ACT = {
  cur: V => { V.prev = false; hvPaint(); },
  prev: V => { V.prev = true; hvPaint(); },
  close: () => hvClose(),
  // the words selected with the mouse, or the ticked lines of this version, or all of it
  copy: V => {
    const s = getSelection(), box = card.querySelector('#hvDiff'), words = s.rangeCount && !s.isCollapsed && box.contains(s.anchorNode) && box.contains(s.focusNode) ? s.toString().trim() : '';
    const lines = [...V.pick].sort((a, b) => a - b).filter(i => V.d[i][0] === '-').map(i => V.d[i][1]);
    copyText(words || (lines.length ? lines.join('\n') : V.items[V.sel].md)); toast(T(words || lines.length ? 'hist.copied-part' : 'hist.copied'));
  },
  new: V => hvAsk({ text: T('hist.ask-new'), input: '', ok: name => {
    const c = hvNow();
    hvChange(async st => {
      const items = await st.load(), same = hvSame(items[items.length - 1], c.md, c.ex);
      if (same && !name){ toast(T('hist.already')); return; }
      if (!c.md.trim() || !hvNameOk(items.filter((x, i) => !(same && i === items.length - 1)).concat({ md: c.md, ex: c.ex, name }), name)) return;
      await hvAdd(st, c.md, c.ex, 'manual', name); HV.last.set(V.n.id, Date.now());
    }, 'new');
  } }),
  name: V => { const at = V.items[V.sel].at; hvAsk({ text: T('hist.ask-name'), input: V.items[V.sel].name || '', ok: name => hvChange(async st => {
    const items = await st.load(), x = items.find(i => i.at === at); if (!x) return;
    const was = x.name; if (name) x.name = name; else delete x.name;
    if (!was && !hvNameOk(items, name)) return;
    await st.save(items);
  }, at) }); },
  del: V => { const at = V.items[V.sel].at; hvAsk({ text: T('hist.ask-del'), yes: 'hist.del', ok: () => hvChange(async st => st.save((await st.load()).filter(i => i.at !== at))) }); },
  delall: () => hvAsk({ text: T('hist.ask-delall'), yes: 'hist.delall', ok: () => hvChange(st => st.save([])) }),
  restore: async V => {
    const x = V.items[V.sel], c = hvNow(), part = V.pick.size ? hvBuild(V.a, V.b, V.d, V.pick) : null;
    if (c.md !== V.now){ V.now = c.md; hvPaint(); toast(T('hist.changed')); return; }                  // what is on screen is not the document any more
    try { await hvQ(() => hvAdd(V.store, c.md, c.ex, 'restore')); } catch(_){ toast(T('hist.failed')); return; }      // the text now is kept first
    if (HV.view !== V || state.current !== V.n.id) return;
    hvClose();
    History.snap(true); History.mark();
    const y = scroll.scrollTop;
    if (part !== null) hvMerge(part); else ed.innerHTML = wsApply(wsHtml(x.md), x.ex);
    after(); renumberLists(true); hlAll(true); cmOnOpen(); History.snap(true);
    scroll.scrollTop = y; ed.focus({ preventScroll: true });
    toast(part !== null ? T('hist.restored-part') : T('hist.restored', { when: hvWhen(x.at) }));
  },
};
function hvClose(){ veil.classList.remove('show'); ed.focus({ preventScroll: true }); }
card.addEventListener('click', e => {
  const r = HV.view && e.target.closest('#hvDiff [data-i]'); if (r){ if (getSelection().isCollapsed) hvPick(r); return; }      // dragging over the text selects words
  const b = e.target.closest('#hvWrap [data-hv]'); if (b && HV.view && HV_ACT[b.dataset.hv]) HV_ACT[b.dataset.hv](HV.view);
});
document.addEventListener('keydown', e => {
  if (!HV.view || !card.querySelector('#hvWrap')) return;
  if (e.key === 'Escape'){ e.preventDefault(); e.stopImmediatePropagation(); if (!card.querySelector('.hv-ask').hidden){ hvAsk(null); hvFocus(); } else hvClose(); }
  else if (e.target.closest('#hvDiff [data-i]')){
    const all = [...card.querySelectorAll('#hvDiff [data-i]')], i = all.indexOf(e.target), to = all[i + (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)];
    if (e.key === ' ' || e.key === 'Enter'){ e.preventDefault(); hvPick(e.target); }
    else if (e.key.startsWith('Arrow') && to && to !== e.target){ e.preventDefault(); e.target.tabIndex = -1; to.tabIndex = 0; to.focus(); }
  }
  else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.closest('.hv-row')){
    e.preventDefault(); const r = card.querySelectorAll('.hv-row')[HV.view.sel + (e.key === 'ArrowDown' ? 1 : -1)]; if (r) r.click();
  }
}, true);
// closed in any way (button, Escape, click outside, another dialog): the versions leave the memory
new MutationObserver(() => {
  if (!HV.view) return;
  const w = card.querySelector('#hvWrap');
  if (!w || !veil.classList.contains('show')){ HV.view = null; if (w) w.remove(); }
}).observe(veil, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
$('#hvBtn').addEventListener('mousedown', e => e.preventDefault());
$('#hvBtn').onclick = () => openHistory();
COMMANDS.push({ g: 'pal.g.document', t: 'pal.history', run: () => openHistory() });
