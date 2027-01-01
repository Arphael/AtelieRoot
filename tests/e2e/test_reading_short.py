"""v2.2.2 (temporary mode): in reading mode, scrolling by hand with the wheel lights every block that passes the
reading height, also a short title between long paragraphs (before, one wheel step jumped over it and it stayed dim)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
errs = []; fails = []
# the wheel has arrived (2 s at most) and nothing moved or faded for 6 looks in a row (3 s at most)
SETTLED = """async top => { for (let i = 0; i < 40 && scroll.scrollTop === top && top + scroll.clientHeight < scroll.scrollHeight - 1; i++) await new Promise(r => setTimeout(r, 50));
  let last = '', same = 0; for (let i = 0; i < 60 && same < 6; i++){ await new Promise(r => setTimeout(r, 50));
  const now = scroll.scrollTop + '|' + [...ed.children].map(x => getComputedStyle(x).opacity).join(); same = now === last ? same + 1 : 0; last = now; } }"""
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)

async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH)
    pg = await b.new_page(viewport={'width': 1300, 'height': 760})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(700)
    long = ' '.join(['palabra'] * 120)
    html = ''.join('<p>%s %d</p><h3>T%d</h3><p>Corto %d</p>' % (long, i, i, i) for i in range(8))
    await pg.evaluate("""html => { const n = { id: uid(), type: 'doc', name: 'Lectura', mod: Date.now() }; state.tree.push(n); state.docs[n.id] = html; renderTree(); openDoc(n.id); }""", html)
    await pg.evaluate("rdSave({ para: true, guide: true, wpm: 200 })")
    await pg.evaluate("toggleReading(true)"); await pg.wait_for_timeout(300)
    # watch which blocks are ever the current one while the wheel goes down in steps
    await pg.evaluate("""() => { window.__lit = new Set(); new MutationObserver(() => ed.querySelectorAll('[data-rd-cur]').forEach(x => __lit.add(x.textContent))).observe(ed, { attributes: true, subtree: true, attributeFilter: ['data-rd-cur'] }); }""")
    box = await pg.evaluate("(() => { const r = scroll.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    await pg.mouse.move(box[0], box[1])
    for _ in range(270):                                   # smooth scrolling (Windows): small steps, one per frame or so
      await pg.mouse.wheel(0, 40); await pg.wait_for_timeout(30)
    await pg.wait_for_timeout(400)
    lit = await pg.evaluate("[...__lit]")
    want = ['T%d' % i for i in range(7)] + ['Corto %d' % i for i in range(7)]
    missed = [w for w in want if w not in lit]
    check('every short title and line lit up while scrolling down with the wheel', not missed, missed)
    # stop with the reading height in the gap just under a title (nearer to it than to the paragraph below)
    await pg.evaluate("""() => { const h = [...ed.querySelectorAll('h3')][3]; scroll.scrollTop += h.getBoundingClientRect().bottom + 2 - rdLine(); }""")
    await pg.mouse.wheel(0, 1); await pg.wait_for_timeout(500)
    cur = await pg.evaluate("(ed.querySelector('[data-rd-cur]') || {}).textContent")
    geo = await pg.evaluate("(() => { const h = [...ed.querySelectorAll('h3')][3]; return [h.getBoundingClientRect().bottom, h.nextElementSibling.getBoundingClientRect().top, rdLine()]; })()")
    check('stopped in the gap just under a short title, the title is the current block', cur == 'T3', [cur, geo])

    # Ronda 1: short paragraphs in a row and a mouse wheel that moves 100 px per notch, a pause after each one:
    # every paragraph is fully visible (not dimmed) after at least one of the stops
    await pg.evaluate("toggleReading(false)")
    short = ''.join('<p>%s %d</p>' % (long, i) + ''.join('<p>Frase corta %d.%d</p>' % (i, j) for j in range(4)) for i in range(4))
    await pg.evaluate("""html => { const n = { id: uid(), type: 'doc', name: 'Cortos', mod: Date.now() }; state.tree.push(n); state.docs[n.id] = html; renderTree(); openDoc(n.id); scroll.scrollTop = 0; }""", short)
    await pg.evaluate("toggleReading(true)"); await pg.wait_for_timeout(400)
    await pg.mouse.move(box[0], box[1])
    seen = set()
    for _ in range(45):
      top = await pg.evaluate('scroll.scrollTop'); await pg.mouse.wheel(0, 100); await pg.wait_for_timeout(350)
      await pg.evaluate(SETTLED, top)                           # slow machines: the stop counts once the scroll and the fade have ended
      seen |= set(await pg.evaluate("[...ed.children].filter(x => +getComputedStyle(x).opacity > 0.9).map(x => x.textContent)"))
    want = ['Frase corta %d.%d' % (i, j) for i in range(3) for j in range(4)]
    missed = [w for w in want if w not in seen]
    check('with 100 px wheel notches every short paragraph in a row is fully visible at some stop', not missed, missed)

    # Ronda 1: a soft fade at the top and bottom edges of the screen while reading (both modes), none when editing
    mask = "(() => { const s = getComputedStyle(scroll); return s.maskImage || s.webkitMaskImage || ''; })()"
    on = await pg.evaluate(mask)
    await pg.evaluate("rdSave({ para: false }); rdApply()")
    full = await pg.evaluate(mask)
    check('reading mode fades the top and bottom edges (one paragraph and whole document)', 'gradient' in on and 'gradient' in full, [on, full])
    # Ronda 2: the normal view fades too, only on an edge with more text past it (the first line is never hidden)
    await pg.evaluate("toggleReading(false)")
    fade = "(() => { const s = getComputedStyle(scroll); return [s.getPropertyValue('--fade-t').trim(), s.getPropertyValue('--fade-b').trim(), (s.maskImage || s.webkitMaskImage || '').includes('gradient')]; })()"
    await pg.evaluate("scroll.scrollTop = 0"); await pg.wait_for_timeout(150)
    top = await pg.evaluate(fade)
    await pg.evaluate("scroll.scrollTop = 600"); await pg.wait_for_timeout(150)
    mid = await pg.evaluate(fade)
    await pg.evaluate("scroll.scrollTop = scroll.scrollHeight"); await pg.wait_for_timeout(150)
    end = await pg.evaluate(fade)
    check('normal view: at the top only the bottom edge fades, in the middle both, at the end only the top', top == ['0px', '40px', True] and mid == ['40px', '40px', True] and end == ['40px', '0px', True], [top, mid, end])
    check('no page errors', not errs, errs)
    await b.close()
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)

asyncio.run(main())
