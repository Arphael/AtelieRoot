"use strict";
/* ====== 37. Selección y movimiento de bloques ====== */
const B = { sel: new Set(), anchor: null };
const blockEls = () => [...ed.children];
// The selection holds blocks (children of the editor) and items of a top-level list; a list with every item selected
// is the list itself. Sublevels travel with their item.
const isListEl = b => !!b && /^[OU]L$/.test(b.tagName);
const isItem = x => x.tagName === 'LI';
const listItems = l => [...l.children].filter(isItem);
const topOf = x => isItem(x) ? x.parentElement : x;
const topsOf = list => [...new Set(list.map(topOf))];
function packItems(list){
  const set = new Set(list), out = [];
  list.forEach(x => {
    const u = isItem(x) && listItems(x.parentElement).every(li => set.has(li)) ? x.parentElement : x;
    if (!out.includes(u)) out.push(u);
  });
  return out;
}
function clearBlockSel(){
  ed.querySelectorAll('[data-bsel]').forEach(x => x.removeAttribute('data-bsel'));
  B.sel.clear(); $('#bbar').classList.remove('show'); hide($('#convMenu'));
}
function setBlockSel(list){
  ed.querySelectorAll('[data-bsel]').forEach(x => x.removeAttribute('data-bsel'));
  list = packItems(list);
  B.sel = new Set(list);
  list.forEach(x => x.setAttribute('data-bsel', ''));
  if (!list.length){ $('#bbar').classList.remove('show'); return; }
  const s = getSelection(); s.removeAllRanges();
  ed.blur();
  paintBbar();
}
const selOrdered = () => withSections(blockEls().flatMap(b => B.sel.has(b) ? [b] : isListEl(b) ? listItems(b).filter(li => B.sel.has(li)) : []));
function paintBbar(){
  const list = selOrdered();
  if (!list.length){ $('#bbar').classList.remove('show'); return; }
  const n = list.length, one = n === 1 ? '-1' : '';
  $('#bbN').textContent = T((list.every(isItem) ? 'bb.items' : 'bb.blocks') + one, { n });
  $('#bbar [data-b="nocopy"]').textContent = T(ncAllMarked(list) ? 'bb.nocopy-off' : 'bb.nocopy');
  const bb = $('#bbar');
  bb.classList.add('show');
  const r = list[0].getBoundingClientRect(), sr = scroll.getBoundingClientRect();
  const w = bb.offsetWidth;
  bb.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  bb.style.top = Math.max(sr.top + 6, r.top - bb.offsetHeight - 8) + 'px';
}
scroll.addEventListener('scroll', () => { if (B.sel.size) paintBbar(); });
// operaciones sobre la selección
function blockOp(fn){
  const list = selOrdered();
  ed.querySelectorAll('[data-bsel]').forEach(x => x.removeAttribute('data-bsel'));
  History.mark();
  // lists are followed by their items: next to another list they may become one
  const keep = (fn(list) || list).flatMap(x => isListEl(x) ? listItems(x) : [x]);
  ensureBlocks(); after(); History.snap(true);
  const alive = keep.filter(x => x.isConnected && ed.contains(x));
  if (alive.length) setBlockSel(alive);
  else {
    clearBlockSel();
    if (afterDel && afterDel.isConnected){ ed.focus({ preventScroll: true }); caretInto(afterDel, true); }
    else { ed.focus({ preventScroll: true }); caretInto(ed.firstElementChild); }
    afterDel = null;
  }
}
function moveBlocks(list, dir){
  if (!list.length) return;
  if (dir < 0){
    let prev = list[0].previousElementSibling;
    while (prev && prev.hasAttribute('data-hid')) prev = prev.previousElementSibling;
    if (prev) prev.before(...list);
  } else {
    const next = list[list.length - 1].nextElementSibling;
    if (next) sectionEnd(next).after(...list);
  }
}
// one step: items change place with their neighbour, paragraphs go through a list item by item; whole: complete blocks
function moveSelection(list, dir, whole){
  if (!whole && list.every(isItem) && topsOf(list).length === 1){
    const near = dir < 0 ? list[0].previousElementSibling : list[list.length - 1].nextElementSibling;
    if (!near) toast(T(dir < 0 ? 'msg.first-item' : 'msg.last-item'));
    else if (dir < 0) near.before(...list); else near.after(...list);
  } else if (whole || !stepThroughList(list, dir)) moveBlocks(topsOf(list), dir);
}
// copies of the selected blocks; items go inside a list like theirs, with their number
function cloneBlocks(list){
  const out = []; let from = null, wrap = null;
  list.forEach(x => {
    const c = x.cloneNode(true); c.removeAttribute('data-bsel');
    if (!isItem(x)){ from = null; out.push(c); return; }
    const l = x.parentElement;
    if (l !== from){
      from = l; wrap = l.cloneNode(false); wrap.removeAttribute('data-cont');
      if (l.tagName === 'OL') setOlStart(wrap, l.start + listItems(l).indexOf(x));
      out.push(wrap);
    }
    wrap.appendChild(c);
  });
  return out;
}
// Markdown of the selection to the clipboard. strip: without what is marked «do not copy» (cut keeps it).
// Returns false, and leaves the clipboard alone, when everything is marked.
function copyBlocks(list, strip){
  const host = document.createElement('div');
  host.append(...cloneBlocks(list));
  if (strip && ncMarks(host).length){
    stripNoCopy(host);
    if (!mdFromDom(host).trim()){ toast(T('msg.nc-all')); return false; }
  }
  copyText(withFills(tidyMd(mdFromDom(host))));
  return true;
}
function duplicateBlocks(list){
  const last = list[list.length - 1];
  if (list.every(isItem) && topsOf(list).length === 1){
    const c = list.map(x => { const k = x.cloneNode(true); k.removeAttribute('data-bsel'); return k; });
    last.after(...c); renumberLists(false); return c;
  }
  const c = cloneBlocks(list);
  topOf(last).after(...c);
  return c;
}
// the selected items become a list of their own (the rest of the list stays above and below)
function isolateItems(list){
  return cutLists(list).map(x => {
    if (!Array.isArray(x)) return x;
    const l = x[0].parentElement, items = listItems(l), a = items.indexOf(x[0]), z = items.indexOf(x[x.length - 1]);
    const part = from => {
      const p = l.cloneNode(false);
      if (l.tagName === 'OL'){ setOlStart(p, l.start + from); p.setAttribute('data-cont', ''); }
      return p;
    };
    let mine = l;
    if (z < items.length - 1){ const tail = part(z + 1); tail.append(...items.slice(z + 1)); l.after(tail); }
    if (a > 0){ mine = part(a); mine.append(...x); l.after(mine); }
    return mine;
  });
}
// blocks as they are, items in groups of the same list
function cutLists(list){
  const out = [];
  list.forEach(x => {
    const g = out[out.length - 1];
    if (!isItem(x)) out.push(x);
    else if (Array.isArray(g) && g[0].parentElement === x.parentElement) g.push(x);
    else out.push([x]);
  });
  return out;
}
let afterDel = null;
function deleteBlocks(list){
  const next = list[list.length - 1].nextElementSibling || list[0].previousElementSibling;
  afterDel = next;
  list.forEach(x => x.remove());
  renumberLists(false);
  if (!ed.children.length) ed.innerHTML = '<p><br></p>';
  return [];
}
function convertBlocks(list, kind){
  if (kind === 'ul' || kind === 'ol' || kind === 'task'){
    const r = document.createRange();
    r.setStartBefore(list[0].firstChild || list[0]); r.setEndAfter(list[list.length - 1].lastChild || list[list.length - 1]);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    toggleList(kind); return [];
  }
  list.forEach(x => {
    let inner;
    if (x.tagName === 'UL' || x.tagName === 'OL') inner = [...x.querySelectorAll('li')].map(li => { const c = li.cloneNode(true); c.querySelectorAll('ul,ol').forEach(u => u.remove()); return c.innerHTML; }).join('<br>');
    else if (x.classList.contains('cb')){
      const lock = x.hasAttribute('data-nocopy');                  // locked code is still locked as text
      inner = esc((x.querySelector(SRC) || x).innerText.replace(/\n+$/, '')).split('\n').map(l => lock && l.trim() ? '<span data-nocopy="">' + l + '</span>' : l).join('<br>');
    }
    else if (x.tagName === 'TABLE' || x.tagName === 'HR') return;
    else inner = x.innerHTML || '<br>';
    const tag = kind === 'quote' ? 'p' : kind;
    const el = document.createElement(tag);
    if (kind === 'quote') el.setAttribute('data-quote', '');
    el.innerHTML = inner;
    x.replaceWith(el);
  });
  return [];
}
$('#bbar').addEventListener('mousedown', e => e.preventDefault());
$('#bbar').addEventListener('click', e => {
  const b = e.target.closest('[data-b]'); if (!b) return;
  e.stopPropagation();
  const a = b.dataset.b;
  if (a === 'up') blockOp(l => { moveSelection(l, -1); });
  if (a === 'down') blockOp(l => { moveSelection(l, 1); });
  if (a === 'dup') blockOp(duplicateBlocks);
  if (a === 'copy' && copyBlocks(selOrdered(), true)) toast(T('msg.blocks-copied'));
  if (a === 'nocopy') toggleNoCopyBlocks();
  if (a === 'del'){ blockOp(deleteBlocks); toast(T('msg.blocks-deleted')); }
  if (a === 'conv') popup($('#convMenu'), b);
});
$('#convMenu').addEventListener('mousedown', e => e.preventDefault());
$('#convMenu').addEventListener('click', e => {
  e.stopPropagation();
  const c = e.target.closest('[data-c]'); if (!c) return;
  hide($('#convMenu'));
  blockOp(l => convertBlocks(isolateItems(l), c.dataset.c));
  clearBlockSel();
});
document.addEventListener('keydown', e => {
  if (!B.sel.size || veil.classList.contains('show')) return;
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape'){ e.preventDefault(); clearBlockSel(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace'){ e.preventDefault(); blockOp(deleteBlocks); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')){ e.preventDefault(); blockOp(l => { moveSelection(l, e.key === 'ArrowUp' ? -1 : 1, mod || e.shiftKey); }); return; }
  if (mod && e.key.toLowerCase() === 'c'){ e.preventDefault(); if (copyBlocks(selOrdered(), true)) toast(T('msg.blocks-copied')); return; }
  if (mod && e.key.toLowerCase() === 'x'){ e.preventDefault(); copyBlocks(selOrdered()); blockOp(deleteBlocks); toast(T('msg.blocks-cut')); return; }
  if (mod && e.key.toLowerCase() === 'd'){ e.preventDefault(); $('#bbar [data-b="dup"]').click(); return; }
  if (e.key === 'Enter'){ e.preventDefault(); const l = selOrdered(); clearBlockSel(); ed.focus({ preventScroll: true }); caretInto(l[l.length - 1], true); return; }
  // moverse por la página no deshace la selección: las flechas y Av Pág/Re Pág desplazan; con Mayús + ↑/↓ la selección crece
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown'){ e.preventDefault(); if (e.shiftKey) extendBlockSel(e.key === 'ArrowUp' ? -1 : 1); else scroll.scrollBy({ top: (e.key === 'ArrowUp' ? -1 : 1) * 70 }); return; }
  if (e.key === 'PageUp' || e.key === 'PageDown'){ e.preventDefault(); scroll.scrollBy({ top: (e.key === 'PageUp' ? -1 : 1) * scroll.clientHeight * 0.9 }); return; }
  if (e.key === 'Home' || e.key === 'End'){ e.preventDefault(); scroll.scrollTo({ top: e.key === 'Home' ? 0 : scroll.scrollHeight }); return; }
  if (e.key.startsWith('Arrow') || e.key.length === 1) clearBlockSel();
}, true);
// Alt+↑/↓ con el cursor: mueve la línea, el punto de lista o el bloque donde está el cursor; con Ctrl, el bloque completo
ed.addEventListener('keydown', e => {
  if (!e.altKey || e.shiftKey) return;
  if (e.ctrlKey || e.metaKey){
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown'){ e.preventDefault(); moveCaretBlock(e.key === 'ArrowUp' ? -1 : 1); }
    return;
  }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tableRect()){ e.preventDefault(); tableAction(e.key === 'ArrowLeft' ? 'mvL' : 'mvR'); return; }   // dentro de una tabla, mueve columnas
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  e.preventDefault();
  moveCaretUnit(e.key === 'ArrowUp' ? -1 : 1);
});
// selección con rectángulo desde el margen. El punto de partida se ancla al DOCUMENTO, no a la pantalla: se puede desplazar la página
// durante el arrastre (con la rueda o llevando el ratón al borde) y los bloques de antes siguen seleccionados.
const band = $('#band');
let bandStart = null, bandRaf = 0;
scroll.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  if (e.target.closest('.ed') || e.target.closest('#tableBar,#findBar,#bhandle,#fbtn,.menu,.pane-head')) return;
  if (!(e.target === scroll || e.target.classList.contains('wrapc'))) return;
  if (e.offsetX > scroll.clientWidth) return; // barra de desplazamiento
  e.preventDefault();
  bandStart = { x: e.clientX, y: e.clientY, st: scroll.scrollTop, mx: e.clientX, my: e.clientY, moved: false };
});
function bandUpdate(){
  if (!bandStart || !bandStart.moved) return;
  const sr = scroll.getBoundingClientRect();
  const startY = bandStart.y - (scroll.scrollTop - bandStart.st);          // dónde está ahora, en pantalla, el punto donde empezó el arrastre
  const x1 = Math.min(bandStart.x, bandStart.mx), x2 = Math.max(bandStart.x, bandStart.mx);
  const y1 = Math.min(startY, bandStart.my), y2 = Math.max(startY, bandStart.my);
  const dy1 = Math.max(y1, sr.top), dy2 = Math.min(y2, sr.bottom);
  Object.assign(band.style, { display: 'block', left: x1 + 'px', top: dy1 + 'px', width: (x2 - x1) + 'px', height: Math.max(0, dy2 - dy1) + 'px' });
  const inBand = b => { const r = b.getBoundingClientRect(); return r.height > 0 && r.bottom >= y1 && r.top <= y2; };
  const hit = packItems(blockEls().filter(inBand).flatMap(b => { const its = isListEl(b) ? listItems(b).filter(inBand) : []; return its.length ? its : [b]; }));   // part of a list: those items
  ed.querySelectorAll('[data-bsel]').forEach(x => x.removeAttribute('data-bsel'));
  hit.forEach(x => x.setAttribute('data-bsel', ''));
  B.sel = new Set(hit);
}
function bandAuto(){                                                        // se desplaza sola al acercar el ratón al borde de arriba o de abajo
  if (bandRaf || !bandStart) return;
  const step = () => {
    bandRaf = 0;
    if (!bandStart || !bandStart.moved) return;
    const sr = scroll.getBoundingClientRect(), y = bandStart.my, zone = 48;
    let v = 0;
    if (y < sr.top + zone) v = -Math.ceil((sr.top + zone - y) / 4);
    else if (y > sr.bottom - zone) v = Math.ceil((y - (sr.bottom - zone)) / 4);
    if (v){ scroll.scrollTop += v; bandUpdate(); }
    bandRaf = requestAnimationFrame(step);
  };
  bandRaf = requestAnimationFrame(step);
}
addEventListener('mousemove', e => {
  if (!bandStart) return;
  bandStart.mx = e.clientX; bandStart.my = e.clientY;
  if (!bandStart.moved && Math.abs(e.clientX - bandStart.x) + Math.abs(e.clientY - bandStart.y) < 6) return;
  bandStart.moved = true;
  bandUpdate(); bandAuto();
});
scroll.addEventListener('scroll', () => { if (bandStart && bandStart.moved) bandUpdate(); });
// clic bajo el último bloque (como Notion): si no es un párrafo vacío, aparece uno y el cursor va ahí
function clickBelowEnd(y){
  const last = ed.lastElementChild;
  if (!last || y <= last.getBoundingClientRect().bottom || document.body.classList.contains('reading')) return false;
  const empty = last.tagName === 'P' && !last.textContent.replace(/​/g, '').trim() && !last.querySelector('img,[data-cmt]');
  if (!empty){ const p = document.createElement('p'); p.innerHTML = '<br>'; ed.appendChild(p); }
  ed.focus({ preventScroll: true });
  caretInto(ed.lastElementChild, true);
  return true;
}
function bandEnd(){
  if (!bandStart) return;
  const moved = bandStart.moved, y = bandStart.y;
  bandStart = null; band.style.display = 'none'; cancelAnimationFrame(bandRaf); bandRaf = 0;
  if (moved && B.sel.size) setBlockSel(selOrdered());
  else if (!moved){ clearBlockSel(); clickBelowEnd(y); }
}
addEventListener('mouseup', bandEnd);
addEventListener('blur', bandEnd);
ed.addEventListener('mousedown', e => {
  if (B.sel.size) clearBlockSel();
  if (e.button === 0 && e.target === ed && clickBelowEnd(e.clientY)) e.preventDefault();
});
// asa ⋮⋮: aparece junto al bloque bajo el ratón
const handle = $('#bhandle'), bline = $('#bline');
let hBlock = null, hItem = null, drag = null;
function blockAtY(y){
  const list = blockEls();
  for (const b of list){ if (b.hasAttribute('data-hid')) continue; const r = b.getBoundingClientRect(); if (y >= r.top - 6 && y <= r.bottom + 6) return b; }
  return null;
}
// the item of a top-level list at that height (in the gap between two, the one above)
function itemAtY(b, y){ return isListEl(b) ? listItems(b).filter(li => li.getBoundingClientRect().top <= y).pop() || listItems(b)[0] || null : null; }
function placeHandle(b, item){
  const u = item || b, r = u.getBoundingClientRect(), sr = scroll.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(u).lineHeight) || 24;
  handle.style.left = (b.getBoundingClientRect().left - sr.left + scroll.scrollLeft - 26) + 'px';
  handle.style.top = (r.top - sr.top + scroll.scrollTop + Math.max(0, (Math.min(lh, r.height) - 24) / 2)) + 'px';
  handle.classList.add('show');
}
scroll.addEventListener('mousemove', e => {
  if (drag || bandStart || innerWidth <= 600) return;
  if (e.target === handle) return;
  const er = ed.getBoundingClientRect();
  if (e.clientX < er.left - 60 || e.clientX > er.right + 20){ handle.classList.remove('show'); hBlock = null; return; }
  const b = blockAtY(e.clientY);
  if (!b){ handle.classList.remove('show'); hBlock = null; return; }
  const it = itemAtY(b, e.clientY);
  if (b !== hBlock || it !== hItem){ hBlock = b; hItem = it; placeHandle(b, it); }
});
scroll.addEventListener('mouseleave', () => { if (!drag) handle.classList.remove('show'); });
handle.addEventListener('mousedown', e => {
  if (!hBlock) return;
  e.preventDefault(); e.stopPropagation();
  drag = { y: e.clientY, moved: false, blocks: topsOf([...B.sel]).includes(hBlock) ? topsOf(selOrdered()) : withSections([hBlock]), target: undefined, shift: e.shiftKey };
});
addEventListener('mousemove', e => {
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientY - drag.y) < 5) return;
  if (!drag.moved){ drag.moved = true; document.body.classList.add('bdrag'); drag.blocks.forEach(x => x.style.opacity = '.45'); }
  const list = blockEls().filter(x => !drag.blocks.includes(x) && !x.hasAttribute('data-hid'));
  let before = null;
  for (const b of list){ const r = b.getBoundingClientRect(); if (e.clientY < r.top + r.height / 2){ before = b; break; } }
  drag.target = before;
  const sr = scroll.getBoundingClientRect(), er = ed.getBoundingClientRect();
  let y;
  if (before) y = before.getBoundingClientRect().top - 7;
  else { const last = list[list.length - 1]; y = last ? last.getBoundingClientRect().bottom + 5 : er.top; }
  Object.assign(bline.style, { display: 'block', left: (er.left - sr.left + scroll.scrollLeft) + 'px', width: er.width + 'px', top: (y - sr.top + scroll.scrollTop) + 'px' });
  if (e.clientY < sr.top + 40) scroll.scrollTop -= 12;
  else if (e.clientY > sr.bottom - 40) scroll.scrollTop += 12;
});
addEventListener('mouseup', () => {
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove('bdrag'); bline.style.display = 'none';
  d.blocks.forEach(x => x.style.opacity = '');
  if (!d.moved){
    // clic en el asa: selecciona el bloque o el punto de lista (otro clic en el mismo punto: la lista entera); con Shift amplía la selección
    const u = hItem && hItem.parentElement === hBlock ? hItem : hBlock;
    if (d.shift && B.anchor && B.anchor.isConnected){
      const same = isItem(u) && isItem(B.anchor) && B.anchor.parentElement === hBlock;
      const all = same ? listItems(hBlock) : blockEls(), a = all.indexOf(same ? B.anchor : topOf(B.anchor)), b = all.indexOf(same ? u : hBlock);
      setBlockSel(all.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else {
      const again = isItem(u) && B.sel.size === 1 && B.sel.has(u);
      B.anchor = again ? hBlock : u; setBlockSel([B.anchor]);
    }
    return;
  }
  ed.querySelectorAll('[data-bsel]').forEach(x => x.removeAttribute('data-bsel'));
  History.mark();
  if (d.target) d.blocks.forEach(x => d.target.before(x));
  else d.blocks.forEach(x => ed.appendChild(x));
  after(); History.snap(true);
  setBlockSel(d.blocks);
  if (hBlock) placeHandle(hBlock, hItem && hItem.parentElement === hBlock ? hItem : null);
});

