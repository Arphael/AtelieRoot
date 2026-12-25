"use strict";
/* ====== 57. Mover toda la selección con Alt+↑/↓ ====== */
function moveTopBlocks(tops, dir, whole){
  const group = withSections(tops);
  if (!whole && stepCaretBlocks(group, dir)) return;
  const ref = dir < 0 ? group[0].previousElementSibling : group[group.length - 1].nextElementSibling;
  if (!ref) return toast(T(dir < 0 ? 'msg.at-top' : 'msg.at-bottom'));
  const pt = capSel();
  History.mark();
  moveBlocks(group, dir);
  restoreMapped(pt, new Map());
  after(); History.snap(true); ensureCaretVisible();
}

/* ====== 58. Ordenar ====== */
// texto con forma de tabla (líneas con | o tabulaciones, aunque no lleven fila separadora) → tabla
const isTableLineBlock = b => b.tagName === 'P' && !b.hasAttribute('data-quote') && /[|\t]/.test(b.textContent);
function tablesFromText(){
  let count = 0;
  const kids = [...ed.children];
  let i = 0;
  while (i < kids.length){
    if (!isTableLineBlock(kids[i])){ i++; continue; }
    const run = [];
    let j = i;
    while (j < kids.length && isTableLineBlock(kids[j])){ run.push(kids[j]); j++; }
    const lines = linesOfBlocks(run);
    const t = lines.length >= 2 ? detectTable(lines, true) : null;
    if (t){
      const built = tableMdFromDetected(t);
      const nodes = [...document.createRange().createContextualFragment(domFromMd(built.md)).childNodes];
      nodes.forEach(n => run[0].before(n));
      run.forEach(b => b.remove());
      if (!nodes[nodes.length - 1].nextElementSibling){ const p = document.createElement('p'); p.innerHTML = '<br>'; nodes[nodes.length - 1].after(p); }
      count++;
    }
    i = j;
  }
  return count;
}
// What Markdown does not hold («do not copy», comments, folds, column widths) goes from the old document to the tidied
// one. Text is followed character by character without spaces: tidying only takes characters away ("1.", "**", "|"...),
// so repeated text does not move a mark to another place.
function keepMarks(old){
  const chars = root => {
    const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => closestFrom(n, '.cb') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let n;
    while ((n = w.nextNode())) for (let i = 0; i < n.length; i++) if (!/[\s\u200b]/.test(n.data[i])) out.push({ n, i, ch: n.data[i] });
    return out;
  };
  // the same element in both: same content, and the same turn among the equal ones
  const pairs = (sel, key, fn) => {
    const group = root => { const m = new Map(); root.querySelectorAll(sel).forEach(x => { const k = key(x).replace(/\s/g, ''); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; };
    const now = group(ed);
    group(old).forEach((list, k) => list.forEach((x, i) => { const y = (now.get(k) || [])[i]; if (y) fn(x, y); }));
  };
  pairs('.cb', wsCodeText, (x, y) => y.toggleAttribute('data-nocopy', x.hasAttribute('data-nocopy')));
  pairs('h1,h2,h3,h4,h5,h6', x => x.tagName + x.textContent, (x, y) => y.toggleAttribute('data-fold', x.hasAttribute('data-fold')));
  pairs('table', x => x.textContent, (x, y) => {
    if (!x.hasAttribute('data-cw') || !x.rows[0] || !y.rows[0]) return;
    y.setAttribute('data-cw', '');
    [...x.rows[0].cells].forEach((c, i) => { const d = y.rows[0].cells[i], v = c.getAttribute('data-w'); if (d && v){ d.setAttribute('data-w', v); d.style.width = v + '%'; } });
  });
  const cmts = wsCaptureCmts(old), cmtEls = [...old.querySelectorAll('span[data-cmt]')];
  if (!cmts.length && !old.querySelector('span[data-nocopy]')) return;
  const a = chars(old), b = chars(ed), pieces = [], ends = new Map(); let i = 0;
  b.forEach(c => {
    let j = i; const max = Math.min(a.length, i + 400);
    while (j < max && a[j].ch !== c.ch) j++;
    if (j === max) return;                                             // a character that was not there
    i = j + 1;
    const was = a[j].n, sp = closestFrom(was, 'span[data-nocopy]'), last = pieces[pieces.length - 1];
    if (sp){ if (last && last.sp === sp && last.n === c.n) last.e = c.i + 1; else pieces.push({ n: c.n, s: c.i, e: c.i + 1, sp }); }
    for (let x = closestFrom(was, 'span[data-cmt]'); x; x = closestFrom(x.parentNode, 'span[data-cmt]')){ if (ends.has(x)) ends.get(x)[1] = c; else ends.set(x, [c, c]); }
  });
  const blocks = [...ed.children];
  cmtEls.forEach((x, k) => {
    const at = ends.get(x); if (!at) return;
    const top = blocks.findIndex(t => t.contains(at[0].n)); if (top < 0 || !blocks[top].contains(at[1].n)) return;
    const r = document.createRange(); r.setStart(blocks[top], 0); r.setEnd(at[0].n, at[0].i);
    const s = r.toString().length; r.setStart(at[0].n, at[0].i); r.setEnd(at[1].n, at[1].i + 1);
    Object.assign(cmts[k], { b: top, s, q: r.toString() });
  });
  ncMark(pieces.reverse());                                            // from the end: a text node is cut without moving what is left
  wsApplyCmts(ed, cmts);
}
function tidyDocument(){
  History.mark(); History.snap(true);
  const y = scroll.scrollTop;
  const old = ed.cloneNode(true);
  const tables = tablesFromText();                                   // antes del paso por Markdown: así no se pierden tabulaciones ni columnas vacías
  ed.innerHTML = domFromMd(docMd());                                 // espaciado, viñetas (también •), numeración y tablas de Markdown
  mergeAdjacentLists();
  renumberLists(true);
  keepMarks(old);
  scroll.scrollTop = y;
  after(); History.snap(true);
  toast(tables ? T(tables === 1 ? 'msg.tidied-tables-1' : 'msg.tidied-tables', { n: tables }) : T('msg.tidied'));
}

/* ====== 59. Subniveles de la enumeración en Markdown (1. · a. · i. · A.) ====== */
function toAlpha(n){ let s = ''; while (n > 0){ n--; s = String.fromCharCode(97 + n % 26) + s; n = Math.floor(n / 26); } return s; }
function fromAlpha(s){ let n = 0; for (const ch of s.toLowerCase()) n = n * 26 + (ch.charCodeAt(0) - 96); return n; }
function toRoman(n){
  const m = [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']];
  let s = ''; for (const [v, r] of m){ while (n >= v){ s += r; n -= v; } } return s;
}
function fromRoman(s){
  const v = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 }; let n = 0; s = s.toLowerCase();
  for (let i = 0; i < s.length; i++){ const a = v[s[i]], b = v[s[i + 1]] || 0; n += a < b ? -a : a; }
  return n;
}
// nivel de estilo de una lista numerada: cuenta las numeradas que la contienen (0 = 1,2,3 · 1 = a,b,c · 2 = i,ii,iii · 3 = A,B,C · y vuelta a empezar)
function olLevelOf(list){ let n = 0; for (let p = list.parentElement; p; p = p.parentElement) if (p.tagName === 'OL') n++; return n % 4; }
function olMarker(level, n){
  if (n < 1) return n + '.';
  if (level === 1) return toAlpha(n) + '.';
  if (level === 2) return toRoman(n) + '.';
  if (level === 3) return toAlpha(n).toUpperCase() + '.';
  return n + '.';
}

