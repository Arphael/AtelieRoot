"use strict";
/* ====== 76. Carpeta de trabajo: núcleo ====== */
// Con una carpeta abierta, los archivos del disco son la verdad:
//   · carpetas del disco = carpetas de AtelieRoot · cada «.md» = un documento · el nombre del archivo = el nombre del documento;
//   · lo que Markdown no puede guardar (orden, carpetas abiertas, anchos de columna, pliegues, valores de los marcadores, papelera)
//     va en <carpeta>/.atelieroot/state.json y lo eliminado en <carpeta>/.atelieroot/trash/;
//   · el árbol de AtelieRoot (state.tree) se SINCRONIZA con el disco de forma declarativa: después de cada cambio se compara
//     con lo último que se sabe del disco y se crean, renombran, mueven o mandan a la papelera los archivos que haga falta.
//     Así no hay que tocar cada sitio de la aplicación donde cambia el árbol.
//   · los cambios hechos fuera (VS Code, git…) se detectan y se recargan; si el mismo documento cambió en los dos
//     sitios, no se pierde nada: tu versión pasa a una copia.
const WS_META = '.atelieroot/state.json', WS_TRASH = '.atelieroot/trash';

/* ---- ayudantes: nombres, rutas, ids ---- */
const wsHash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
const wsBase = p => p.slice(p.lastIndexOf('/') + 1);
const wsDir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
const wsJoin = (d, n) => d ? d + '/' + n : n;
const wsNoExt = n => n.replace(/\.(md|markdown)$/i, '');
const wsClock = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
/** Nombre válido en Windows, macOS y Linux (sin / \ : * ? " < > |, sin punto inicial ni espacios/puntos al final, sin nombres reservados). */
function wsSafeName(name, isDoc){
  let n = String(name == null ? '' : name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!n) n = T(isDoc ? 'name.untitled' : 'name.folder');
  n = n.replace(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?=\.|$)/i, '$1_');     // also «con.x»: Windows looks at the part before the first dot
  return n.slice(0, 120);
}
async function wsPool(items, n, fn){ let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length){ const k = i++; await fn(items[k], k); } })); }

/* ---- .md ↔ HTML interno (con lo que Markdown no guarda: anchos de columna y pliegues) ---- */
const wsHtml = md => domFromMd(tidyMd(md));
function wsMdText(html){
  const d = document.createElement('div'); d.innerHTML = html || '<p><br></p>';
  d.querySelectorAll('.cb-hl code').forEach(c => { c.textContent = ''; });          // el color del código no es contenido
  const md = mdFromDom(d).replace(/\s+$/, '');
  return md ? md + '\n' : '';
}
const wsIsHead = el => /^H[1-6]$/.test(el.tagName);
// comments (86-comments.js): block index, text offsets inside the block, the quoted text and the thread
function wsCaptureCmts(root){
  const out = [], blocks = [...root.children];
  root.querySelectorAll('span[data-cmt]').forEach(sp => {
    let b = sp; while (b.parentNode && b.parentNode !== root) b = b.parentNode;
    const r = document.createRange(); r.setStart(b, 0); r.setEndBefore(sp);
    const q = sp.textContent;
    out.push({ id: sp.getAttribute('data-cmt'), b: blocks.indexOf(b), s: r.toString().length, q: q, t: sp.getAttribute('data-cmt-t') || '{}' });
  });
  return out;
}
// text offsets -> a range inside el (it starts in the node that holds its first character: starting at the end of the
// previous one, a mark on a whole list item or cell would split the list or the row)
function wsRangeAt(el, start, end){
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, pos = 0, r = null;
  while ((n = w.nextNode())){
    const len = n.nodeValue.length;
    if (!r && start < pos + len){ r = document.createRange(); r.setStart(n, start - pos); }
    if (r && end <= pos + len){ r.setEnd(n, end - pos); return r; }
    pos += len;
  }
  return null;
}
function wsApplyCmts(root, list){
  const blocks = [...root.children];
  list.forEach(c => {
    const sp = root.ownerDocument.createElement('span'); sp.setAttribute('data-cmt', c.id); sp.setAttribute('data-cmt-t', c.t);
    try { if (JSON.parse(c.t).r) sp.setAttribute('data-cmt-r', ''); } catch(_){}
    let r = null;
    const b = blocks[c.b];
    if (c.q && b && b.textContent.substr(c.s, c.q.length) === c.q) r = wsRangeAt(b, c.s, c.s + c.q.length);
    if (!r && c.q) for (const x of blocks){ const i = x.textContent.indexOf(c.q); if (i >= 0 && !(x.classList && x.classList.contains('cb'))){ r = wsRangeAt(x, i, i + c.q.length); if (r) break; } }
    if (r){
      try { sp.appendChild(r.extractContents()); r.insertNode(sp); return; } catch(_){}
    }
    sp.setAttribute('data-cmt-o', '');                                   // the text is gone (edited outside): the comment stays, without text
    const host = blocks.length ? blocks[blocks.length - 1] : root;
    host.appendChild(sp);
  });
}
// «do not copy» marks (87-no-copy.js): block index, offset and the text; if the text is gone the mark goes too
function wsCaptureNoCopy(root){
  const blocks = [...root.children];
  const code = blocks.map((b, i) => b.matches('.cb[data-nocopy]') ? { b: i, cb: 1, q: wsCodeText(b) } : null).filter(Boolean);     // a code block, whole
  return [...root.querySelectorAll('span[data-nocopy]')].map(sp => {
    let b = sp; while (b.parentNode && b.parentNode !== root) b = b.parentNode;
    const r = root.ownerDocument.createRange(); r.setStart(b, 0); r.setEndBefore(sp);
    return { b: blocks.indexOf(b), s: r.toString().length, q: sp.textContent };
  }).filter(x => x.q).concat(code);
}
const wsCodeText = cb => { const s = cb.querySelector(SRC); return s ? s.textContent.replace(/\n+$/, '') : ''; };
function wsApplyNoCopy(root, list){
  const blocks = [...root.children];
  list.forEach(c => {
    if (c.cb){
      const is = x => !!x && x.classList.contains('cb') && wsCodeText(x) === c.q, x = is(blocks[c.b]) ? blocks[c.b] : blocks.find(is);
      if (x) x.setAttribute('data-nocopy', '');
      return;
    }
    let r = null; const b = blocks[c.b];
    if (b && b.textContent.substr(c.s, c.q.length) === c.q) r = wsRangeAt(b, c.s, c.s + c.q.length);
    if (!r) for (const x of blocks){ const i = x.textContent.indexOf(c.q); if (i >= 0){ r = wsRangeAt(x, i, i + c.q.length); if (r) break; } }
    if (!r) return;
    try { const sp = root.ownerDocument.createElement('span'); sp.setAttribute('data-nocopy', ''); sp.appendChild(r.extractContents()); r.insertNode(sp); } catch(_){}
  });
}
function wsCapture(html){
  if (!/data-cw|data-fold|data-cmt|data-nocopy/.test(html || '')) return null;
  const t = document.createElement('template'); t.innerHTML = html; const root = t.content;
  const tw = [...root.querySelectorAll('table')].map(tb => tb.hasAttribute('data-cw') && tb.rows[0] ? [...tb.rows[0].children].map(c => parseFloat(c.getAttribute('data-w')) || 0) : null);
  const folds = [...root.children].filter(wsIsHead).map((h, i) => h.hasAttribute('data-fold') ? i : -1).filter(i => i >= 0);
  const hasTw = tw.some(Boolean), cmts = wsCaptureCmts(root), nc = wsCaptureNoCopy(root);
  return hasTw || folds.length || cmts.length || nc.length ? Object.assign({}, hasTw ? { tw } : {}, folds.length ? { folds } : {}, cmts.length ? { cmts } : {}, nc.length ? { nocopy: nc } : {}) : null;
}
function wsApply(html, ex){
  if (!ex) return html;
  const t = document.createElement('template'); t.innerHTML = html; const root = t.content;
  if (ex.tw){
    const tbs = [...root.querySelectorAll('table')];
    ex.tw.forEach((arr, i) => {
      const tb = tbs[i]; if (!arr || !tb || !tb.rows[0]) return;
      arr.forEach((v, j) => { const c = tb.rows[0].children[j]; if (c && v){ c.setAttribute('data-w', v.toFixed(2)); c.style.width = v.toFixed(2) + '%'; } });
      tb.setAttribute('data-cw', '');
    });
  }
  if (ex.folds){ const heads = [...root.children].filter(wsIsHead); ex.folds.forEach(i => { if (heads[i]) heads[i].setAttribute('data-fold', ''); }); }
  if (ex.cmts) wsApplyCmts(root, ex.cmts);
  if (ex.nocopy) wsApplyNoCopy(root, ex.nocopy);
  const d = document.createElement('div'); d.appendChild(root); return d.innerHTML;
}

/* ---- estado de la carpeta abierta ---- */
const Workspace = {
  active: false, be: null, kind: '', name: '', startId: null,
  known: {},         // ruta → { t:'f'|'d', m, s }  lo último que sabemos del disco
  text: {},          // ruta → texto del .md tal como está en el disco (si no cambió, no se reescribe)
  saved: {},         // id → html con el que coincide el disco
  extras: {},        // id → { tw, folds }
  nodes: new Map(),  // id → { path, type, parentId, node }  árbol de la última sincronización
  trashIds: new Set(), trashInfo: new Map(), idUsed: new Set(),     // trashInfo: entrada → { nodeId, type, base } (para devolver lo que no es .md al restaurar)
  metaJson: '', q: Promise.resolve(), stopWatch: null, refreshT: 0,
  status: 'off', msg: '', lastOk: 0, errT: 0, lastToast: {},
};
const WS_LABEL = { off: 'ws.off', ok: 'ws.ok', saving: 'ws.saving', error: 'msg.save-error', denied: 'ws.denied', offline: 'ws.offline' };
function wsStatus(s, msg){
  const W = Workspace; W.status = s; W.msg = msg || '';
  const text = s === 'ok' && W.name ? '📁 ' + W.name + ' ✓' : (s === 'off' ? '' : '📁 ') + T(WS_LABEL[s]);
  const title = msg || (s === 'ok' ? T('ws.tip-ok', { name: W.name }) : s === 'off' ? T('ws.tip-off') : T('ws.tip'));
  document.querySelectorAll('.ws-chip').forEach(el => { el.textContent = text; el.dataset.ws = s; el.title = title; });
}
document.addEventListener('langchange', () => wsStatus(Workspace.status, Workspace.msgKey ? T(Workspace.msgKey) : Workspace.msg));
function wsToastOnce(key, text){ const W = Workspace, now = Date.now(); if (W.lastToast[key] && now - W.lastToast[key] < 60000) return; W.lastToast[key] = now; toast(text); }
function wsFail(e){
  const W = Workspace, code = (e && e.code) || 'io';
  console.error('carpeta:', e);
  W.msgKey = '';
  if (code === 'denied'){ wsStatus('denied', T('ws.denied-tip')); W.msgKey = 'ws.denied-tip'; wsToastOnce('denied', T('ws.denied-toast')); return; }
  if (code === 'offline'){ wsStatus('offline', T('ws.offline-tip')); W.msgKey = 'ws.offline-tip'; wsToastOnce('offline', T('ws.offline-toast')); }
  else { wsStatus('error', (e && e.message) || T('ws.save-failed')); wsToastOnce('error', T('ws.save-failed-in', { why: (e && e.message) || code })); }
  clearTimeout(W.errT); W.errT = setTimeout(() => wsSchedule(true), 5000);                  // se reintenta
}

/* ---- carga: del disco al estado de AtelieRoot ---- */
const wsIdFor = p => { const W = Workspace; let id = 'w' + wsHash(p); while (W.idUsed.has(id)) id += 'x'; W.idUsed.add(id); return id; };
async function wsReadMeta(be){
  try { const r = await be.read(WS_META, true); if (!r) return {}; const j = JSON.parse(r.text); Workspace.metaJson = r.text; return (j && typeof j === 'object') ? j : {}; }
  catch(e){ if (e && e.code && e.code !== 'missing') console.warn('No se pudo leer .atelieroot/state.json:', e.message); return {}; }
}
const wsLite = n => { const o = { id: n.id, type: n.type, name: n.name }; if (n.children) o.children = n.children.map(wsLite); return o; };
const wsRevive = o => { const n = { id: o.id, type: o.type, name: o.name }; if (o.type === 'folder'){ n.children = (o.children || []).map(wsRevive); n.open = false; } return n; };

// Opening a large folder: converting thousands of documents to HTML up front is the slowest part, so
// state.docs and Workspace.saved get each document's HTML the first time anything reads it, both from the
// same Markdown (so "changed?" comparisons stay exact); the rest is converted in small idle chunks.
// W.lazy: ids nobody has read or written in state.docs yet. Those are unchanged, so saving skips them;
// any access to state.docs[id] (read, write, delete) removes the id first.
function wsLazy(src){
  const W = Workspace, cache = new Map(), lazy = new Set(src.keys());
  const htmlOf = id => { let h = cache.get(id); if (h === undefined){ const s = src.get(id); h = wsHtml(s.text); if (s.ex) h = wsApply(h, s.ex); cache.set(id, h); } return h; };
  const wrap = (obj, onUse) => {
    const todo = new Set(src.keys());
    const fill = (t, k) => { if (typeof k !== 'string' || !todo.has(k)) return; todo.delete(k); t[k] = htmlOf(k); };
    return new Proxy(obj, {
      get(t, k, r){ fill(t, k); onUse(k); return Reflect.get(t, k, r); },
      getOwnPropertyDescriptor(t, k){ fill(t, k); onUse(k); return Reflect.getOwnPropertyDescriptor(t, k); },
      has(t, k){ return todo.has(k) || Reflect.has(t, k); },
      ownKeys(t){ return [...new Set([...Reflect.ownKeys(t), ...todo])]; },
      set(t, k, v, r){ todo.delete(k); onUse(k); return Reflect.set(t, k, v, r); },
      deleteProperty(t, k){ todo.delete(k); onUse(k); return Reflect.deleteProperty(t, k); },
    });
  };
  state.docs = wrap(state.docs, k => lazy.delete(k));
  W.saved = wrap(W.saved, () => {});
  W.lazy = lazy;
  const ids = [...lazy]; let i = 0;
  const step = () => {
    if (W.lazy !== lazy) return;                                                      // another folder was opened
    const end = Math.min(ids.length, i + 150);
    for (; i < end; i++) if (lazy.has(ids[i])){ void W.saved[ids[i]]; void state.docs[ids[i]]; }
    if (i < ids.length) setTimeout(step, 0);
  };
  setTimeout(step, 300);
}
async function wsLoad(be){
  const W = Workspace;
  Object.assign(W, { be, kind: be.kind, name: be.name || T('name.folder'), known: {}, text: {}, saved: {}, extras: {}, nodes: new Map(), trashIds: new Set(), trashInfo: new Map(), idUsed: new Set(), metaJson: '', startId: null, lazy: null });
  if (be.migrateHidden){ try { await be.migrateHidden(); } catch(e){ console.warn('No se pudo migrar .atelierroot/', e); } }   // the servers do it themselves
  const entries = (await be.list(false)).filter(e => e.t === 'd' || wsIsMd(e.p));
  entries.sort((a, b) => a.p.localeCompare(b.p, 'es', { numeric: true, sensitivity: 'base' }));
  const meta = await wsReadMeta(be);
  // contenido de todos los documentos: en lotes de 500 si el backend sabe leer varios a la vez (servidor y app de escritorio), si no de 8 en 8
  const reads = {}, files = entries.filter(e => e.t === 'f');
  if (be.readMany){
    const batches = []; for (let i = 0; i < files.length; i += 500) batches.push(files.slice(i, i + 500));
    await wsPool(batches, 4, async batch => {
      let res; try { res = await be.readMany(batch.map(e => e.p)); } catch(err){ console.warn('No se pudieron leer', batch.length, 'archivos', err.message); return; }
      batch.forEach((e, k) => { const r = res[k]; if (r && !r.error) reads[e.p] = r; else console.warn('No se pudo leer', e.p, r && r.error); });
    });
  } else await wsPool(files, 8, async e => { try { reads[e.p] = await be.read(e.p); } catch(err){ console.warn('No se pudo leer', e.p, err.message); } });
  const ok = entries.filter(e => e.t === 'd' || reads[e.p]);
  // árbol
  const idOf = {}, pathOf = {};
  ok.forEach(e => { const id = wsIdFor(e.p); idOf[e.p] = id; pathOf[id] = e.p; });
  const orderIdx = {}; Object.keys(meta.order || {}).forEach(dir => (meta.order[dir] || []).forEach((name, i) => { orderIdx[wsJoin(dir, name)] = i; }));
  let tail = 1e6; const nodes = {};
  ok.forEach(e => {
    const isDir = e.t === 'd', id = idOf[e.p], parentPath = wsDir(e.p);
    nodes[id] = { id, type: isDir ? 'folder' : 'doc', name: isDir ? wsBase(e.p) : wsNoExt(wsBase(e.p)), parent: parentPath ? (idOf[parentPath] || null) : null, ord: orderIdx[e.p] !== undefined ? orderIdx[e.p] : ++tail };
  });
  state.tree = []; state.docs = {}; state.trash = []; state.fills = {}; state.current = null; Dirty.clear();
  applyMeta({ v: 2, nodes, trash: [], fills: {}, lastBackup: 0 });
  const openSet = new Set(meta.open || []);
  walk(state.tree, n => { n.path = pathOf[n.id]; if (n.type === 'folder'){ n.open = openSet.has(n.path); W.known[n.path] = { t: 'd', m: 0, s: 0 }; } });
  // documentos
  // the Markdown -> HTML conversion of each document waits until something reads it (see wsLazy)
  const src = new Map();
  walk(state.tree, n => {
    if (n.type !== 'doc') return;
    const r = reads[n.path], ex = meta.extras && meta.extras[n.path];
    if (ex) W.extras[n.id] = ex;
    src.set(n.id, { text: r.text, ex }); W.text[n.path] = r.text; W.known[n.path] = { t: 'f', m: r.m, s: r.s }; n.mod = r.m;
    if (meta.fills && meta.fills[n.path]) state.fills[n.id] = meta.fills[n.path];
  });
  wsLazy(src);
  // papelera (lo eliminado vive en .atelieroot/trash)
  for (const t of (meta.trash || [])){
    if (!t || !t.node) continue;
    const docPaths = t.docPaths || {};
    for (const docId of (t.docIds || [])){
      try { const r = await be.read(WS_TRASH + '/' + t.id + '/' + docPaths[docId]); state.docs[docId] = wsHtml(r.text); W.saved[docId] = state.docs[docId]; }
      catch(_){ state.docs[docId] = '<p><br></p>'; W.saved[docId] = state.docs[docId]; }
    }
    state.trash.push({ id: t.id, node: wsRevive(t.node), docIds: t.docIds || [], docPaths, parentId: t.parentPath !== undefined && t.parentPath !== null && idOf[t.parentPath] ? idOf[t.parentPath] : null, at: t.at || Date.now() });
    W.trashIds.add(t.id); W.trashInfo.set(t.id, { nodeId: t.node.id, type: t.node.type, base: t.base || wsSafeName(t.node.name, t.node.type === 'doc') });
  }
  const td = trashDaysPlan();
  if (td){ const old = state.trash.filter(t => Date.now() - t.at >= td * 86400000); old.forEach(t => purgeDocs(t.docIds)); state.trash = state.trash.filter(t => !old.includes(t)); }
  // documento con el que se empieza
  const cur = meta.current && ok.some(e => e.p === meta.current) ? idOf[meta.current] : null;
  W.startId = cur || lastModifiedDoc() || firstDoc();
  if (!W.startId){                                                        // carpeta vacía: un primer documento para empezar a escribir
    const d = { id: uid(), type: 'doc', name: T('name.first-doc'), mod: Date.now() };
    state.tree.push(d); state.docs[d.id] = SEED_HTML; W.startId = d.id;
  }
  wsSnapshot();
}
/** Devuelve true si pudo mover de vuelta todo lo que no es .md de una carpeta restaurada (entonces la copia de la papelera ya no hace falta). */
async function wsRestoreExtras(entryId, base, destRoot){
  const be = Workspace.be, root = WS_TRASH + '/' + entryId + '/' + base + '/'; let ok = true;
  try {
    const all = (await be.list(true)).filter(e => e.t === 'f' && e.p.startsWith(root) && !wsIsMd(e.p));
    for (const e of all){
      const rel = e.p.slice(root.length), target = destRoot + '/' + rel;
      try { await be.move(e.p, target); } catch(err){ if (err.code !== 'exists') ok = false; }
    }
  } catch(_){ ok = false; }
  return ok;
}
function wsSnapshot(){
  const m = new Map(); walk(state.tree, (n, p) => m.set(n.id, { path: n.path, type: n.type, parentId: p ? p.id : null, node: n }));
  Workspace.nodes = m;
}
function wsForget(path){ for (const map of [Workspace.known, Workspace.text]) Object.keys(map).forEach(k => { if (k === path || k.startsWith(path + '/')) delete map[k]; }); }
function wsRebase(from, to, node){
  const re = k => k === from ? to : (k.startsWith(from + '/') ? to + k.slice(from.length) : null);
  for (const map of [Workspace.known, Workspace.text]){
    const moves = Object.keys(map).map(k => [k, re(k)]).filter(x => x[1] !== null), vals = moves.map(([k]) => map[k]);
    moves.forEach(([k]) => delete map[k]); moves.forEach(([, nk], i) => { map[nk] = vals[i]; });
  }
  const fix = x => { if (x.path){ const nk = re(x.path); if (nk !== null) x.path = nk; } (x.children || []).forEach(fix); };
  fix(node); node.path = to;
}

/* ---- sincronización del árbol con el disco ---- */
async function wsSyncTree(){
  const W = Workspace, be = W.be, cur = new Map(); walk(state.tree, n => cur.set(n.id, n));
  // 1) lo que desapareció del árbol (eliminado) pasa a .atelieroot/trash: así nada se borra de verdad
  const gone = [...W.nodes].filter(([id]) => !cur.has(id)), goneSet = new Set(gone.map(g => g[0]));
  for (const [id, rec] of gone){ if (rec.parentId && goneSet.has(rec.parentId)) continue; await wsTrashOnDisk(id, rec); }
  // 2) crear, renombrar y mover lo demás
  W.renamed = false;
  await wsPlace(state.tree, '');
  if (W.renamed){ renderTree(); setPath(); W.renamed = false; }
  // 3) copias de la papelera que ya no hacen falta (restauradas o borradas para siempre)
  // Decided with the state of NOW, not the snapshot taken when this pass started: an entry restored while this
  // pass was running is out of state.trash but not yet in that snapshot, and taking it for "deleted for good"
  // would delete the copy with the files AtelieRoot does not show (images, PDF...) inside.
  for (const id of [...W.trashIds]){
    if ((state.trash || []).some(t => t.id === id)) continue;
    const info = W.trashInfo.get(id), back = info ? findNode(info.nodeId) : null;
    if (back && !back.path) continue;                                                  // restored but not on disk yet: the next pass brings its files back
    let keep = false;
    if (back && info.type === 'folder') keep = !(await wsRestoreExtras(id, info.base, back.path));   // restaurada: lo que AtelieRoot no muestra (imágenes, PDF…) vuelve con ella
    if (keep) continue;
    try { await be.remove(WS_TRASH + '/' + id, true); } catch(e){ if (e.code !== 'missing') throw e; }
    W.trashIds.delete(id); W.trashInfo.delete(id);
  }
  wsSnapshot();
}
async function wsTrashOnDisk(id, rec){
  const W = Workspace, be = W.be, entry = (state.trash || []).find(t => t.node && t.node.id === id);
  const entryId = entry ? entry.id : 'x' + uid(), top = rec.path;
  const docPaths = {}, prefix = top ? wsDir(top) : '';
  walk([rec.node], x => { if (x.type === 'doc') docPaths[x.id] = x.path ? (prefix ? x.path.slice(prefix.length + 1) : x.path) : x.id + '.md'; });
  if (top && W.known[top] !== undefined){
    try { await be.move(top, WS_TRASH + '/' + entryId + '/' + wsBase(top)); }
    catch(e){ if (e.code !== 'missing') throw e; }
    wsForget(top);
  }
  for (const docId of Object.keys(docPaths)){                                          // el contenido más reciente (lo que aún no estaba en el disco)
    if (state.docs[docId] === undefined) continue;
    await be.write(WS_TRASH + '/' + entryId + '/' + docPaths[docId], wsMdText(state.docs[docId]));
  }
  if (entry) entry.docPaths = docPaths;
  W.trashIds.add(entryId); W.trashInfo.set(entryId, { nodeId: id, type: rec.type, base: top ? wsBase(top) : wsSafeName(rec.node.name, rec.type === 'doc') });
  walk([rec.node], x => { delete x.path; });
}
async function wsPlace(nodes, parentDir){
  const W = Workspace, taken = new Set();
  const nameOf = n => wsSafeName(n.name, n.type === 'doc') + (n.type === 'doc' ? '.md' : '');
  const stays = n => n.path && wsDir(n.path) === parentDir && wsBase(n.path) === nameOf(n);
  const ordered = [...nodes].sort((a, b) => (stays(b) ? 1 : 0) - (stays(a) ? 1 : 0));    // los que ya tienen su nombre en el disco conservan su sitio
  for (const n of ordered){
    const isDoc = n.type === 'doc', ext = isDoc ? '.md' : '', base = wsSafeName(n.name, isDoc);
    const busy = c => taken.has(c.toLowerCase()) || (W.known[wsJoin(parentDir, c)] !== undefined && wsJoin(parentDir, c) !== n.path);
    let cand = base + ext, k = 2;
    while (busy(cand)) cand = base + ' (' + (k++) + ')' + ext;
    let dest = wsJoin(parentDir, cand);
    if (cand !== nameOf(n) || base !== n.name){ n.name = cand.slice(0, cand.length - ext.length); W.renamed = true; }
    taken.add(cand.toLowerCase());
    if (!n.path) await wsCreate(n, dest);
    else if (n.path !== dest){
      for (let tries = 0; ; tries++){
        try { await wsMoveNode(n, dest); break; }
        catch(e){ if (e.code !== 'exists' || tries > 20) throw e; cand = base + ' (' + (k++) + ')' + ext; n.name = cand.slice(0, cand.length - ext.length); W.renamed = true; dest = wsJoin(parentDir, cand); taken.add(cand.toLowerCase()); }
      }
    }
    if (n.type === 'folder') await wsPlace(n.children || [], n.path);
  }
}
async function wsCreate(n, dest){
  const W = Workspace;
  if (n.type === 'folder'){ await W.be.mkdir(dest); W.known[dest] = { t: 'd', m: 0, s: 0 }; }
  else {
    const html = state.docs[n.id] !== undefined ? state.docs[n.id] : '<p><br></p>', md = wsMdText(html), r = await W.be.write(dest, md);
    W.known[dest] = { t: 'f', m: r.m, s: r.s }; W.text[dest] = md; W.saved[n.id] = html; const ex = wsCapture(html); if (ex) W.extras[n.id] = ex; else delete W.extras[n.id];
    if (state.docs[n.id] === undefined) state.docs[n.id] = html;
  }
  n.path = dest;
}
async function wsMoveNode(n, dest){
  const from = n.path, be = Workspace.be;
  try { await be.move(from, dest); }
  catch(e){
    if (e.code === 'exists' && from.toLowerCase() === dest.toLowerCase()){            // solo cambia mayúsculas/minúsculas en un sistema que no distingue: se pasa por un nombre temporal
      const tmp = wsJoin(wsDir(dest), '__atelieroot_tmp_' + uid() + (n.type === 'doc' ? '.md' : ''));
      await be.move(from, tmp); await be.move(tmp, dest);
    } else throw e;
  }
  wsRebase(from, dest, n);
}

/* ---- documentos: del editor al disco ---- */
function wsAdoptDisk(n, disk){
  const W = Workspace, html = wsApply(wsHtml(disk.text), W.extras[n.id]);
  state.docs[n.id] = html; W.saved[n.id] = html; W.text[n.path] = disk.text; W.known[n.path] = { t: 'f', m: disk.m, s: disk.s }; Dirty.delete(n.id); n.mod = disk.m;
  refreshEditorsFor(n.id);
}
function wsCopyNode(n, html, label){                       // una copia al lado, para que ninguna versión se pierda
  const cid = uid(); state.docs[cid] = html;
  placeNode({ id: cid, type: 'doc', name: n.name + ' (' + label + ' ' + wsClock() + ')', mod: Date.now() }, n, 'after');
  renderTree(); return cid;
}
async function wsFlushDocs(){
  const W = Workspace, be = W.be; let again = false; const docs = [];
  walk(state.tree, n => { if (n.type === 'doc' && n.path) docs.push(n); });
  for (const n of docs){
    if (W.lazy && W.lazy.has(n.id)) continue;                                          // never read since the folder opened: unchanged
    const html = state.docs[n.id];
    if (html === undefined || html === W.saved[n.id]) continue;
    const md = wsMdText(html);
    if (md === wsMdText(W.saved[n.id])){                                                   // cambió el HTML pero no el Markdown: no hay nada que escribir,
      W.saved[n.id] = html; const ex = wsCapture(html); if (ex) W.extras[n.id] = ex; else delete W.extras[n.id];   // pero pliegues y comentarios van a state.json
      continue;
    }
    try {
      const k = W.known[n.path], r = await be.write(n.path, md, k && k.m);
      W.known[n.path] = { t: 'f', m: r.m, s: r.s }; W.text[n.path] = md; W.saved[n.id] = html;
      const ex = wsCapture(html); if (ex) W.extras[n.id] = ex; else delete W.extras[n.id];
      n.mod = r.m;
    } catch(e){
      if (e.code === 'missing'){ delete W.known[n.path]; n.path = undefined; again = true; continue; }       // lo borraron fuera: se vuelve a crear en la siguiente vuelta
      if (e.code !== 'conflict') throw e;
      let disk; try { disk = await be.read(n.path); } catch(e2){ if (e2.code === 'missing'){ n.path = undefined; again = true; continue; } throw e2; }
      if (disk.text === md){ W.known[n.path] = { t: 'f', m: disk.m, s: disk.s }; W.text[n.path] = md; W.saved[n.id] = html; continue; }
      wsCopyNode(n, html, T('conflict.mine')); wsAdoptDisk(n, disk); again = true;
      toast(T('msg.disk-conflict-mine', { name: n.name }));
    }
  }
  return again;
}
function wsTreeMeta(){
  const order = {}, open = []; const rec = (nodes, dir) => { order[dir] = nodes.filter(n => n.path).map(n => wsBase(n.path)); nodes.forEach(n => { if (n.type === 'folder' && n.path){ if (n.open) open.push(n.path); rec(n.children || [], n.path); } }); };
  rec(state.tree, '');
  const W = Workspace, fills = {}, extras = {};
  walk(state.tree, n => { if (n.type !== 'doc' || !n.path) return; if (state.fills && state.fills[n.id] && Object.keys(state.fills[n.id]).length) fills[n.path] = state.fills[n.id]; if (W.extras[n.id]) extras[n.path] = W.extras[n.id]; });
  const trash = (state.trash || []).map(t => { const pn = t.parentId ? findNode(t.parentId) : null; return { id: t.id, at: t.at, parentPath: pn && pn.path ? pn.path : null, node: wsLite(t.node), docIds: t.docIds || [], docPaths: t.docPaths || {}, base: (Workspace.trashInfo.get(t.id) || {}).base }; });
  const cn = state.current ? findNode(state.current) : null;
  return { v: 1, order, open, fills, extras, trash, current: cn && cn.path ? cn.path : null };
}
async function wsWriteMeta(){
  const W = Workspace, json = JSON.stringify(wsTreeMeta(), null, 1) + '\n';
  if (json === W.metaJson) return;
  if (!W.metaJson){ try { await W.be.write('.atelieroot/.gitignore', 'trash/\n'); } catch(_){} }     // lo eliminado no debe acabar en git
  await W.be.write(WS_META, json); W.metaJson = json;
}

/* ---- guardar: cola, reintentos y diario de seguridad ---- */
async function wsPersistOnce(){ await wsSyncTree(); const again = await wsFlushDocs(); await wsWriteMeta(); return again; }
async function wsPersist(){
  const W = Workspace; if (!W.active) return;
  try {
    stash(); wsStatus('saving');
    for (let pass = 0; pass < 4; pass++){ if (!(await wsPersistOnce())) break; }
    wsStatus('ok'); W.lastOk = Date.now(); flag(T('msg.saved')); wsJournalClear();
  } catch(e){ wsFail(e); }
}
function wsSchedule(now){ const W = Workspace; if (!W.active) return Promise.resolve(); W.q = W.q.then(wsPersist); return W.q; }
const wsJKey = () => 'atelieroot.wj.' + wsHash(Workspace.kind + '|' + Workspace.name);
const wsUnsaved = () => { const out = []; walk(state.tree, n => { if (n.type === 'doc' && n.path && !(Workspace.lazy && Workspace.lazy.has(n.id))){ const h = state.docs[n.id]; if (h !== undefined && h !== Workspace.saved[n.id]) out.push(n); } }); return out; };
function wsJournalWrite(){                                  // al cerrar u ocultar la pestaña: lo que aún no llegó al disco se anota de forma síncrona
  try {
    const j = {}; wsUnsaved().forEach(n => { const h = state.docs[n.id]; if (h.length < 1500000) j[n.path] = { md: wsMdText(h), base: wsHash(Workspace.text[n.path] || '') }; });
    if (Object.keys(j).length) localStorage.setItem(wsJKey(), JSON.stringify(j)); else localStorage.removeItem(wsJKey());
  } catch(_){}
}
function wsJournalClear(){ try { if (!wsUnsaved().length) localStorage.removeItem(wsJKey()); } catch(_){} }
function wsRecover(){                                       // si la pestaña se cerró antes de guardar, se recupera lo anotado
  let n = 0;
  try {
    const j = JSON.parse(localStorage.getItem(wsJKey()) || '{}'); localStorage.removeItem(wsJKey());
    Object.keys(j).forEach(p => {
      let node = null; walk(state.tree, x => { if (x.path === p) node = x; });
      if (!node) return;
      const html = wsHtml(j[p].md);
      if (wsHash(Workspace.text[p] || '') === j[p].base){ state.docs[node.id] = html; Dirty.add(node.id); }       // el disco no cambió desde entonces: es lo más nuevo
      else wsCopyNode(node, html, 'recuperado');
      n++;
    });
  } catch(_){}
  if (n){ setTimeout(() => toast(T('msg.recovered-close')), 700); wsSchedule(true); }
}
async function wsSaveNow(){ clearTimeout(persistT); await wsSchedule(true); }                // «Guardar ahora»
function wsFlush(){ if (!Workspace.active) return; stash(); saveUi(); wsJournalWrite(); wsSchedule(true); }

/* ---- cambios hechos fuera de AtelieRoot ---- */
async function wsRefreshOnce(){
  const W = Workspace, be = W.be; if (!W.active) return;
  stash();
  const list = (await be.list(false)).filter(e => e.t === 'd' || wsIsMd(e.p)), now = {}; list.forEach(e => { now[e.p] = e; });
  const added = list.filter(e => !W.known[e.p]).sort((a, b) => a.p.split('/').length - b.p.split('/').length || a.p.localeCompare(b.p, 'es', { numeric: true }));
  const changed = list.filter(e => e.t === 'f' && W.known[e.p] && (W.known[e.p].m !== e.m || W.known[e.p].s !== e.s));
  const removed = Object.keys(W.known).filter(p => !now[p] && (wsIsMd(p) || W.known[p].t === 'd')).sort((a, b) => a.length - b.length);
  if (!added.length && !changed.length && !removed.length) return;
  let treeChanged = false, nodeAt = p => { let r = null; walk(state.tree, n => { if (n.path === p) r = n; }); return r; };
  // 1) cambió el contenido de un documento
  for (const e of changed){
    const n = nodeAt(e.p); if (!n) continue;
    let disk; try { disk = await be.read(e.p); } catch(_){ continue; }
    if (disk.text === W.text[e.p]){ W.known[e.p] = { t: 'f', m: disk.m, s: disk.s }; continue; }
    if (state.docs[n.id] !== W.saved[n.id] && wsMdText(state.docs[n.id]) !== wsMdText(W.saved[n.id])){
      wsCopyNode(n, wsHtml(disk.text), T('conflict.disk'));                                  // yo también lo había cambiado: la versión del disco pasa a una copia
      W.known[e.p] = { t: 'f', m: disk.m, s: disk.s }; W.text[e.p] = disk.text; treeChanged = true;
      toast(T('msg.disk-conflict-disk', { name: n.name }));
    } else { wsAdoptDisk(n, disk); }
  }
  // 2) archivos y carpetas nuevos
  for (const e of added){
    if (W.known[e.p]) continue;
    const parent = wsDir(e.p) ? nodeAt(wsDir(e.p)) : null; if (wsDir(e.p) && !parent) continue;
    const host = parent ? (parent.children = parent.children || []) : state.tree;
    if (e.t === 'd'){ host.push({ id: wsIdFor(e.p), type: 'folder', name: wsBase(e.p), open: false, children: [], path: e.p }); W.known[e.p] = { t: 'd', m: 0, s: 0 }; treeChanged = true; continue; }
    let r; try { r = await be.read(e.p); } catch(_){ continue; }
    const id = wsIdFor(e.p), html = wsHtml(r.text);
    host.push({ id, type: 'doc', name: wsNoExt(wsBase(e.p)), mod: r.m, path: e.p });
    state.docs[id] = html; W.saved[id] = html; W.text[e.p] = r.text; W.known[e.p] = { t: 'f', m: r.m, s: r.s }; treeChanged = true;
  }
  // 3) archivos y carpetas que desaparecieron
  for (const p of removed){
    if (!W.known[p]) continue;
    const n = nodeAt(p); if (!n){ wsForget(p); continue; }
    let unsaved = false; walk([n], x => { if (x.type === 'doc' && state.docs[x.id] !== undefined && state.docs[x.id] !== W.saved[x.id] && wsMdText(state.docs[x.id]) !== wsMdText(W.saved[x.id])) unsaved = true; });
    if (unsaved){ walk([n], x => { delete x.path; }); wsForget(p); treeChanged = true; continue; }       // tenía cambios sin guardar: se vuelve a crear
    const gone = removeNode(n.id); const ids = []; walk([gone], x => { if (x.type === 'doc') ids.push(x.id); }); purgeDocs(ids); wsForget(p); treeChanged = true;
  }
  if (treeChanged){ wsSnapshot(); afterTreeChange(); wsSchedule(true); }
  else wsSnapshot();
}
function wsRefreshSoon(ms){
  const W = Workspace; if (!W.active) return;
  clearTimeout(W.refreshT);
  W.refreshT = setTimeout(() => { W.q = W.q.then(() => wsRefreshOnce()).catch(e => { if (e && e.code === 'offline') wsFail(e); else console.warn('refresco:', e); }); }, ms === undefined ? 250 : ms);
}
function wsStartWatching(){
  const W = Workspace; wsStopWatching();
  const trig = () => wsRefreshSoon(200);
  const stop = W.be.watch(trig);
  const onVis = () => { if (document.hidden) wsFlush(); else trig(); };
  document.addEventListener('visibilitychange', onVis); addEventListener('focus', trig); addEventListener('pagehide', wsFlush);
  W.stopWatch = () => { stop(); document.removeEventListener('visibilitychange', onVis); removeEventListener('focus', trig); removeEventListener('pagehide', wsFlush); };
}
function wsStopWatching(){ const W = Workspace; if (W.stopWatch){ W.stopWatch(); W.stopWatch = null; } }
