"""v2.3.0: Alt+Up/Down moves one step at a time (a paragraph goes through a list item by item, an item changes place with
its neighbour); Ctrl+Alt+Up/Down moves the whole block. Shift+Alt keeps duplicating (test_shortcuts.py)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
ENGINES = ('chromium', 'webkit')
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)

async def setdoc(pg, html, text, at=1):
  await pg.evaluate("""([h, t, at]) => { clearBlockSel(); ed.innerHTML = h; ed.focus(); after(); History.init();
    const w = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes(t)) break;
    const r = document.createRange(); r.setStart(n, n.data.indexOf(t) + at); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }""", [html, text, at])
# what is on the page, with the real numbers: 1.uno|P:x|2.dos
SHOW = """() => [...ed.children].map(b => /^[OU]L$/.test(b.tagName) ? [...b.children].map((li, i) => (b.tagName === 'OL' ? (b.start + i) + '.' : '-') + li.firstChild.textContent).join('|') : b.tagName + ':' + b.textContent).join('|') + ' #' + ed.querySelectorAll(':scope > ol, :scope > ul').length"""
async def show(pg): return await pg.evaluate(SHOW)
async def caret(pg): return await pg.evaluate("(() => { const s = getSelection(); return s.anchorNode ? s.anchorNode.textContent + '@' + s.anchorOffset : '' })()")

OL = '<p>parr</p><ol><li>uno</li><li>dos</li><li>tres</li></ol><p>fin</p>'
async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); pg = await b.new_page(viewport={'width': 1400, 'height': 860})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(700)

    async def walk(name, key, steps):
      for i, want in enumerate(steps):
        await pg.keyboard.press(key); await pg.wait_for_timeout(40)
        got = await show(pg); check(f'{name}, step {i + 1}', got == want, [got, want])

    print('=== a paragraph through a list ===')
    await setdoc(pg, OL, 'parr', 2)
    DOWN = ['1.uno|P:parr|2.dos|3.tres|P:fin #2', '1.uno|2.dos|P:parr|3.tres|P:fin #2', '1.uno|2.dos|3.tres|P:parr|P:fin #1']
    await walk('Alt+Down', 'Alt+ArrowDown', DOWN)
    check('   ...the cursor stays in its place', await caret(pg) == 'parr@2', await caret(pg))
    await walk('Alt+Up back', 'Alt+ArrowUp', [DOWN[1], DOWN[0], 'P:parr|1.uno|2.dos|3.tres|P:fin #1'])
    await walk('Alt+Down again', 'Alt+ArrowDown', DOWN[:2])
    await walk('Ctrl+Z, one step each', 'Control+z', [DOWN[0], 'P:parr|1.uno|2.dos|3.tres|P:fin #1'])
    await setdoc(pg, OL, 'parr'); await pg.keyboard.press('Alt+ArrowDown')
    md = await pg.evaluate("docMd()")
    again = await pg.evaluate("(() => { const d = document.createElement('div'); d.innerHTML = domFromMd(docMd()); return [...d.children].map(x => x.tagName + (x.start || '')).join() })()")
    check('the .md keeps the paragraph between the items and the numbers', again == 'OL1,P,OL2,P', [md, again])
    await setdoc(pg, '<p>parr</p><ul><li>a<ul><li>sub</li></ul></li><li>b</li></ul>', 'parr')
    await walk('bullets, an item takes its sublevel', 'Alt+ArrowDown', ['-a|P:parr|-b #2', '-a|-b|P:parr #1'])
    check('   ...sublevel still under its item', await pg.evaluate("ed.querySelector('ul > li > ul > li').textContent") == 'sub')
    await setdoc(pg, '<ol><li>x</li><li>y</li></ol><p>parr</p><ol><li>uno</li><li>dos</li></ol>', 'parr')
    await walk('between two separate lists each keeps its numbers', 'Alt+ArrowDown', ['1.x|2.y|1.uno|P:parr|2.dos #3', '1.x|2.y|1.uno|2.dos|P:parr #2'])
    await setdoc(pg, '<p data-quote="">cita</p><ul><li>a</li><li>b</li></ul>', 'cita')
    await walk('a quote too', 'Alt+ArrowDown', ['-a|P:cita|-b #2'])
    await setdoc(pg, '<h2>tit</h2><ul><li>a</li><li>b</li></ul><p>z</p>', 'tit')
    await walk('a heading jumps the list, as before', 'Alt+ArrowDown', ['-a|-b|H2:tit|P:z #1'])

    print('=== an item ===')
    await setdoc(pg, OL, 'uno')
    await walk('Alt+Down moves only the item', 'Alt+ArrowDown', ['P:parr|1.dos|2.uno|3.tres|P:fin #1', 'P:parr|1.dos|2.tres|3.uno|P:fin #1', 'P:parr|1.dos|2.tres|3.uno|P:fin #1'])

    print('=== Ctrl+Alt: the whole block ===')
    await setdoc(pg, OL, 'dos', 1)
    await walk('from an item, the whole list', 'Control+Alt+ArrowDown', ['P:parr|P:fin|1.uno|2.dos|3.tres #1'])
    check('   ...the cursor stays in its item', await caret(pg) == 'dos@1', await caret(pg))
    await walk('   ...and up', 'Control+Alt+ArrowUp', ['P:parr|1.uno|2.dos|3.tres|P:fin #1', '1.uno|2.dos|3.tres|P:parr|P:fin #1'])
    await setdoc(pg, OL, 'parr')
    await walk('a paragraph jumps the whole list', 'Control+Alt+ArrowDown', ['1.uno|2.dos|3.tres|P:parr|P:fin #1'])
    await setdoc(pg, '<p>l1<br>l2</p><p>z</p>', 'l1')
    await walk('a paragraph of several lines moves whole', 'Control+Alt+ArrowDown', ['P:z|P:l1l2 #0'])
    await setdoc(pg, '<table><tbody><tr><th>c1</th></tr><tr><td>c2</td></tr></tbody></table><p>z</p>', 'c1')
    await walk('a table moves whole', 'Control+Alt+ArrowDown', ['P:z|TABLE:c1c2 #0'])

    print('=== green selection ===')
    await setdoc(pg, OL, 'uno'); await pg.evaluate("setBlockSel([ed.querySelector('li')])")
    await walk('Alt+Down moves the selected item', 'Alt+ArrowDown', ['P:parr|1.dos|2.uno|3.tres|P:fin #1'])
    check('   ...and it stays selected', await pg.evaluate("selOrdered().map(x => x.textContent).join()") == 'uno')
    await walk('Ctrl+Alt+Down moves its list', 'Control+Alt+ArrowDown', ['P:parr|P:fin|1.dos|2.uno|3.tres #1'])
    await setdoc(pg, OL, 'uno'); await pg.evaluate("setBlockSel([ed.children[0]])")
    await walk('a selected paragraph goes item by item', 'Alt+ArrowDown', DOWN)
    await setdoc(pg, OL, 'uno'); await pg.evaluate("setBlockSel([ed.children[1]])")
    await walk('a whole selected list moves whole', 'Alt+ArrowDown', ['P:parr|P:fin|1.uno|2.dos|3.tres #1'])
    await setdoc(pg, OL, 'uno'); await pg.evaluate("setBlockSel([ed.children[0]])")
    await walk('Shift+Alt on a green block moves it whole, as before', 'Shift+Alt+ArrowDown', ['1.uno|2.dos|3.tres|P:parr|P:fin #1'])

    check('the shortcut list shows it', await pg.evaluate("KEYS.some(k => k.k === 'Ctrl+Alt+↑ / ↓') && KM_FIXED.has('Ctrl+Alt+ArrowUp') && KM_FIXED.has('Ctrl+Alt+ArrowDown')"))
    check('no page errors', not errs, errs)
    await b.close()
  print('\n' + ('TODO OK' if not fails else f'{len(fails)} FALLOS: {fails}'))
  sys.exit(1 if fails else 0)
asyncio.run(main())
