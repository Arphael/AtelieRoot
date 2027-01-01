import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
# Small screens: every right-hand tool (live Markdown ... language) stays reachable. Formatting goes to «More» first;
# then the right-hand tools go one by one to the Tools panel, but the two copy buttons always stay in the bar.
# On phones (up to 600 px) the whole group goes to the panel: «Copy» is in the header there.
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)
RIGHT = ['#pvBtn', '#phBtn', '#tidyBtn', '#copyMd', '#copyRich', '#exportBtn', '#langBtn', '#themeBtn']
STATE = """r => { const vis = el => el && !el.closest('.ovf') && getComputedStyle(el).display !== 'none';
  return { hidden: r.filter(s => !vis(document.querySelector(s))), tools: vis(document.getElementById('toolsBtn')),
           overflow: bar.scrollWidth > bar.clientWidth + 1 } }"""
async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH)
    for w in (1400, 1100, 760, 390):
      ctx = await b.new_context(viewport={'width': w, 'height': 760}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
      await pg.goto(URL); await pg.wait_for_timeout(900)
      st = await pg.evaluate(STATE, RIGHT)
      check(f'{w}px: the toolbar fits', not st['overflow'], st)
      in_panel = []
      if st['tools']:
        await pg.click('#mTools' if w <= 600 else '#toolsBtn'); await pg.wait_for_timeout(250)
        in_panel = await pg.evaluate("[...document.querySelectorAll('#toolsBody [data-src]')].map(b => b.dataset.src).concat(document.querySelectorAll('#toolsBody .tl-seg').length === 2 ? ['#langBtn', '#themeBtn'] : [])")
      lost = [s for s in st['hidden'] if s not in in_panel]
      check(f'{w}px: every right-hand tool is in the bar or in the panel', not lost, lost)
      if w == 1400: check('1400px: the right-hand group stays in the bar', not st['hidden'], st['hidden'])
      if st['tools'] and w > 600:
        gap = await pg.evaluate("""() => { const vis = [...bar.children].filter(el => !el.classList.contains('ovf') && getComputedStyle(el).display !== 'none' && el.id !== 'toolsBtn');
          const last = vis[vis.length - 1].getBoundingClientRect().right, tb = document.getElementById('toolsBtn').getBoundingClientRect().left;
          const hidden = OVF_ORDER.map(s => bar.querySelector(s)).filter(el => el && el.classList.contains('ovf') && !document.querySelector('.tb-group').contains(el));
          const smallest = Math.min(...hidden.map(el => { el.classList.remove('ovf'); const r = el.getBoundingClientRect().width; el.classList.add('ovf'); return r; }), 999);
          return [Math.round(tb - last), Math.round(smallest)] }""")
        check(f'{w}px: no tool left in «More» that would fit in the free space', gap[0] - 8 <= gap[1] + 4, gap)
      if w == 1100:
        if not await pg.evaluate("document.body.classList.contains('tools-open')"): await pg.click('#toolsBtn')
        await pg.wait_for_timeout(400)
        xs = await pg.evaluate("""async () => { document.getElementById('toolsClose').click(); const xs = [];
          for (let i = 0; i < 6; i++){ await new Promise(r => setTimeout(r, 40)); const cs = getComputedStyle(document.getElementById('tools')); xs.push([new DOMMatrix(cs.transform).m41, cs.visibility]); }
          return xs }""")
        check('1100px: the panel slides out (visible while moving, hidden at the end)', any(v == 'visible' and x > 0 for x, v in xs) and xs[-1][1] == 'hidden', xs)
      if w <= 760:
        check(f'{w}px: the copy buttons stay in the bar (on phones the group goes to the panel)', (set(st['hidden']) >= set(RIGHT) - {'#copyMd'} if w <= 600 else not {'#copyMd', '#copyRich'} & set(st['hidden'])) and st['tools'], st)
        got = await pg.evaluate("() => { document.querySelector('#toolsBody .tl-seg button[data-v=en]').click(); return [document.documentElement.lang, document.getElementById('toolsTitle').textContent, document.body.classList.contains('tools-open')] }")
        check(f'{w}px: language from the panel (live, panel stays open)', got == ['en', 'Tools', True], got)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
        check(f'{w}px: Esc closes the panel', not await pg.evaluate("document.body.classList.contains('tools-open')"))
        await pg.click('#mTools' if w <= 600 else '#toolsBtn'); await pg.wait_for_timeout(200)
        await pg.click('#toolsBody .tl-row[data-src="#pvBtn"]'); await pg.wait_for_timeout(200)
        check(f'{w}px: a panel row runs the real tool and closes the panel', await pg.evaluate("[document.body.classList.contains('tools-open'), document.getElementById('preview').classList.contains('on')]") == [False, True])
        await pg.evaluate("() => { document.getElementById('pvBtn').click(); document.querySelectorAll('.menu.show').forEach(m => m.classList.remove('show')) }")
        more = await pg.evaluate("() => { document.getElementById('moreBtn').click(); const t = [...document.querySelectorAll('#moreMenu button')].map(b => b.lastChild.textContent); document.querySelectorAll('.menu.show').forEach(m => m.classList.remove('show')); return t }")
        bad = [x for x in more if any(k in x for k in ('Find', 'Go to document', 'Split view', 'outline', 'Focus', 'live Markdown', 'placeholders', 'Export', 'theme', 'language'))]
        check(f'{w}px: «More» keeps only formatting and insert tools', not bad, bad)
      await ctx.close()
    # the same window must show the same bar whatever the document: block label and placeholder counter change its width
    for lang in ('es', 'en'):
      ctx = await b.new_context(viewport={'width': 1400, 'height': 760}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
      await pg.goto(URL.replace('lang=es', 'lang=' + lang)); await pg.wait_for_timeout(900)
      bad = []; moved = []
      for w in range(610, 1401, 30):
        await pg.set_viewport_size({'width': w, 'height': 760})
        res = await pg.evaluate("""async () => { const out = [], vis = s => { const el = document.querySelector(s); return !el.closest('.ovf') && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().right <= innerWidth + 1; };
          for (const [html, n] of [['<h1>Título</h1>', ''], ['<p>texto</p>', ''], ['<p>texto</p>', '10/12']]){
            ed.innerHTML = html; caretInto(ed.firstChild); refreshBar(); document.getElementById('phCount').textContent = n; fitBar();
            out.push([vis('#copyMd') && vis('#copyRich'), bar.scrollWidth <= bar.clientWidth + 1, [...bar.querySelectorAll('.tb.ovf')].map(x => x.id || x.dataset.block || x.dataset.fmt || x.dataset.cmd).join()]); }
          return out; }""")
        if not all(r[0] and r[1] for r in res): bad.append((w, res))
        if res[0][2] != res[1][2]: moved.append(w)
      check(f'{lang}: from 610 to 1400 px both copy buttons are always in the bar, for any document', not bad, [x[0] for x in bad])
      check(f'{lang}: going from a heading to a paragraph moves no tool', not moved, moved)
      await ctx.close()
    # opening other documents (or typing) never changes the bar: the same tools in the same place, to the pixel
    for lang in ('es', 'en'):
      ctx = await b.new_context(viewport={'width': 1400, 'height': 760}); pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
      await pg.goto(URL.replace('lang=es', 'lang=' + lang)); await pg.wait_for_timeout(900)
      await pg.evaluate("""() => { window.__ids = [];
        const many = Array.from({ length: 12 }, (_, i) => '[DATO ' + 'ABCDEFGHIJKL'[i] + ']').join(' ');
        [['vacio', '<p><br></p>'], ['titulo', '<h1>Hola</h1><p>texto</p>'], ['un marcador', '<p>[NOMBRE]</p>'], ['doce', '<h3>x</h3><p>' + many + '</p>'],
         ['largo', '<h2>y</h2>' + '<p>linea</p>'.repeat(200)], ['comentario', '<p><span data-cmt="c1" data-cmt-t="{&quot;m&quot;:[]}">nota</span></p>'],
         ['tabla', domFromMd('| a | b |\\n|---|---|\\n| 1 | 2 |')]].forEach(([name, html]) => { const n = { id: uid(), type: 'doc', name, mod: Date.now() }; state.tree.push(n); state.docs[n.id] = html; window.__ids.push(n.id); });
        renderTree(); }""")
      bad = []
      for w in range(620, 1401, 60):
        await pg.set_viewport_size({'width': w, 'height': 760}); await pg.wait_for_timeout(60)
        diff = await pg.evaluate("""async () => { const wait = () => new Promise(r => setTimeout(r, 45));
          const look = () => [...bar.querySelectorAll('.tb')].map(x => { const r = x.getBoundingClientRect(); return (x.id || x.title) + ':' + Math.round(r.left) + '-' + Math.round(r.right); }).join('|');
          const still = async () => { let a = look(), same = 0; for (let i = 0; i < 60 && same < 6; i++){ await wait(); const b = look(); same = a === b ? same + 1 : 0; a = b; } };
          let first = null; const out = []; await still();   // slow machines: the bar has already fitted the new width
          for (const id of window.__ids){ openDoc(id); updatePh(); refreshBar(); await wait(); const now = look(); if (first === null) first = now; else if (now !== first) out.push(findNode(id).name); }
          return out; }""")
        if diff: bad.append((w, diff))
      check(f'{lang}: opening another document moves no tool at any width', not bad, bad)
      fits = await pg.evaluate("(() => { openDoc(window.__ids[3]); updatePh(); const b = document.getElementById('phBtn'); return [b.textContent.trim(), b.scrollWidth <= b.clientWidth]; })()")
      check(f'{lang}: the placeholder counter still shows, inside its button', '0/12' in fits[0] and fits[1], fits)
      await ctx.close()
    check('no page errors', not errs, errs)
    await b.close()
  print('\n' + ('TODO OK' if not fails else f'{len(fails)} FALLOS: {fails}'))
  sys.exit(1 if fails else 0)
asyncio.run(main())
