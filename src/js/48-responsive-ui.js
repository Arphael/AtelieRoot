"use strict";
/* ====== 32. Barra adaptable: lo que no cabe pasa a «Más» ====== */
// orden en que se esconden: primero lo menos usado
const OVF_ORDER = ['#unlinkBtn','#imgBtn','[data-block="hr"]','[data-fmt="clear"]','[data-fmt="strike"]','#focusBtn','#swBtn','#splitBtn',
  '#outBtn','#inBtn','[data-cmd="redo"]','[data-block="quote"]','[data-block="table"]','#findBtn','[data-block="pre"]','#linkBtn',
  '#hvBtn','[data-block="task"]','[data-fmt="code"]','[data-block="ol"]','[data-block="ul"]','[data-fmt="italic"]','[data-fmt="bold"]','[data-cmd="undo"]','#hBtn','#olBtn'];
// then the right-hand tools, one by one, to the Tools panel; #copyMd and #copyRich are not here: they never leave the bar
const OVF_GROUP = ['#langBtn','#themeBtn','#phBtn','#pvBtn','#tidyBtn','#exportBtn'];
const bar = $('#bar'), moreBtn = $('#moreBtn'), moreMenu = $('#moreMenu');
function fixSeps(){
  const seq = [...bar.querySelectorAll('.tb, .sep')].filter(el => el !== moreBtn);
  const vis = el => !el.classList.contains('ovf') && getComputedStyle(el).display !== 'none';
  seq.filter(el => el.classList.contains('sep')).forEach(s => s.classList.remove('ovf'));
  let prevVisible = null;
  seq.forEach(el => {
    if (el.classList.contains('sep')){
      if (!prevVisible || prevVisible.classList.contains('sep')) el.classList.add('ovf');
      else prevVisible = el;
    } else if (vis(el)) prevVisible = el;
  });
  if (prevVisible && prevVisible.classList.contains('sep')) prevVisible.classList.add('ovf');
}
// tools of the right-hand group (live Markdown ... language) and view tools that do not fit are in the tools panel
// (84-tools-panel.js), so «More» keeps only formatting and insert tools
const toolGroup = bar.querySelector('.tb-group'), toolsBtn = $('#toolsBtn');
const VIEW_TOOLS = ['#findBtn', '#swBtn', '#splitBtn', '#olBtn', '#focusBtn', '#hvBtn'];
const overflowing = () => bar.scrollWidth > bar.clientWidth + 1;
const inPanel = el => toolGroup.contains(el) || VIEW_TOOLS.some(s => el.matches(s));
function fitBar(){
  const phone = innerWidth <= 600;                                 // phones: the whole group in the panel, «Copy» in the header
  const els = (phone ? OVF_ORDER : [...OVF_ORDER, ...OVF_GROUP]).map(s => bar.querySelector(s)).filter(Boolean), out = [];
  const paint = () => {
    toolsBtn.classList.toggle('ovf', !phone && !out.some(inPanel));
    moreBtn.classList.toggle('ovf', !out.some(el => !inPanel(el)));
    fixSeps();
  };
  bar.querySelectorAll('.tb.ovf').forEach(el => el.classList.remove('ovf'));
  toolGroup.classList.toggle('ovf', phone);
  paint();
  for (const el of els){
    if (!overflowing()) break;
    el.classList.add('ovf'); out.push(el); paint();
  }
  // a wide tool that left may have made room for smaller ones: the most used come back first
  for (const el of out.slice(0, -1).reverse()){
    const i = out.indexOf(el);
    el.classList.remove('ovf'); out.splice(i, 1); paint();
    if (overflowing()){ el.classList.add('ovf'); out.splice(i, 0, el); paint(); }
  }
}
let fitRaf = 0;
const scheduleFit = () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fitBar); };
if (window.ResizeObserver) new ResizeObserver(scheduleFit).observe(bar);
// only the width of the bar and the language change what fits: never the document (its block label and placeholder
// counter have a fixed width in 03-toolbar.css)
document.addEventListener('langchange', scheduleFit);
addEventListener('resize', fitBar);
moreMenu.addEventListener('mousedown', e => e.preventDefault());
moreBtn.addEventListener('mousedown', e => e.preventDefault());
moreBtn.onclick = e => {
  e.stopPropagation();
  moreMenu.innerHTML = '';
  // se listan en el orden en que aparecen en la barra
  [...bar.querySelectorAll('.tb.ovf')].filter(el => el !== moreBtn && el !== toolsBtn && !inPanel(el)).forEach(el => {
    const b = document.createElement('button');
    const label = (el.getAttribute('title') || el.getAttribute('aria-label') || el.textContent).trim();
    b.innerHTML = '<span style="display:inline-flex;width:20px;justify-content:center;vertical-align:middle;margin-right:8px;color:var(--ink-dim)"></span><span></span>';
    const icon = el.querySelector('svg');
    if (icon) b.firstChild.appendChild(icon.cloneNode(true));
    else b.firstChild.textContent = el.textContent.trim().slice(0, 2);
    b.lastChild.textContent = label;
    b.onclick = ev => { ev.stopPropagation(); hide(moreMenu); el.click(); };
    moreMenu.appendChild(b);
  });
  popup(moreMenu, moreBtn);
};

/* ====== 33. Pantallas pequeñas ====== */
function setVvh(){ if (window.visualViewport) document.documentElement.style.setProperty('--vvh', visualViewport.height + 'px'); }
if (window.visualViewport){ visualViewport.addEventListener('resize', setVvh); setVvh(); }
const toggleSide = () => {
  if (innerWidth <= 900) document.body.classList.toggle('side-open');
  else $('#side').classList.toggle('off');
  setTimeout(fitBar, 200);
};
$('#sideBtn').onclick = toggleSide;
$('#mSide').onclick = toggleSide;
$('#scrim').onclick = () => document.body.classList.remove('side-open');
$('#mCopy').onclick = () => $('#copyMd').click();
// en pantallas estrechas, abrir un panel cierra el otro
['#olBtn', '#pvBtn'].forEach(sel => $(sel).addEventListener('click', () => {
  if (innerWidth > 900) return;
  if (sel === '#olBtn' && state.outline && state.preview){ state.preview = false; $('#preview').classList.remove('on'); $('#pvBtn').classList.remove('on'); }
  if (sel === '#pvBtn' && state.preview && state.outline){ state.outline = false; $('#outline').classList.remove('on'); $('#olBtn').classList.remove('on'); }
}));

