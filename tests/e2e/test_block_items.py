"""v2.3.0: the green selection works on single list items (handle, rectangle, block menu) and can lock text and code
out of the copies."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
ENGINES = ('chromium',)   # reads the real clipboard
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)

DOC = '<p>antes</p><ol><li>uno<ul><li>sub</li></ul></li><li>dos</li><li>tres</li></ol><p>fin</p>'
async def setdoc(pg, html):
  await pg.evaluate("""h => { clearBlockSel(); ed.innerHTML = h; History.init(); Dirty.add(state.current); ed.focus(); caretInto(ed.firstChild); after(); }""", html)
async def md(pg): return (await pg.evaluate("docMd()")).strip()
async def sel(pg): return await pg.evaluate("selOrdered().map(x => x.tagName + ':' + x.textContent)")
async def handle(pg, js, click=True, shift=False):
  """mouse over the element `js`, then a click on the handle"""
  r = await pg.evaluate("s => { const r = (0, eval)(s).getBoundingClientRect(); return [r.left + 30, r.top + 8] }", js)
  await pg.mouse.move(r[0], r[1]); await pg.mouse.move(r[0] + 2, r[1] + 1)
  h = await pg.evaluate("() => { const r = document.getElementById('bhandle').getBoundingClientRect(); return [r.left + 10, r.top + 12] }")
  if click:
    if shift: await pg.keyboard.down('Shift')
    await pg.mouse.click(*h)
    if shift: await pg.keyboard.up('Shift')
  return h, r
async def bar(pg, b): await pg.click(f'#bbar [data-b="{b}"]'); await pg.wait_for_timeout(120)
async def clip(pg): return (await pg.evaluate("navigator.clipboard.readText()")).replace('\r\n', '\n').strip()
async def setclip(pg): await pg.evaluate("navigator.clipboard.writeText('ANTERIOR')")
LI = "ed.querySelectorAll(':scope > ol > li')[%d]"

async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); ctx = await b.new_context(viewport={'width': 1400, 'height': 860})
    await ctx.grant_permissions(['clipboard-read', 'clipboard-write']); pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(700)

    print('=== handle and rectangle ===')
    await setdoc(pg, DOC)
    h, r = await handle(pg, LI % 1)
    check('the handle is next to the item under the mouse', abs(h[1] - r[1]) < 14, [h, r])
    check('a click on it selects that item only', await sel(pg) == ['LI:dos'], await sel(pg))
    check('   ...and the menu counts items', await pg.inner_text('#bbN') == '1 punto', await pg.inner_text('#bbN'))
    await handle(pg, LI % 1)
    check('a second click selects the whole list', [x[:3] for x in await sel(pg)] == ['OL:'], await sel(pg))
    await handle(pg, LI % 0); await handle(pg, LI % 1, shift=True)
    check('Shift+click extends item by item', await sel(pg) == ['LI:unosub', 'LI:dos'], await sel(pg))
    await pg.keyboard.press('Shift+ArrowDown')
    check('Shift+Down with every item selected is the list', [x[:3] for x in await sel(pg)] == ['OL:'], await sel(pg))
    await pg.keyboard.press('Shift+ArrowDown')
    check('   ...and then the next block', len(await sel(pg)) == 2 and (await sel(pg))[1] == 'P:fin', await sel(pg))
    await setdoc(pg, DOC)
    a = await pg.evaluate("s => { const e = ed.getBoundingClientRect(), r = (0, eval)(s).getBoundingClientRect(); return [e.left - 45, r.top + 3, r.bottom - 3] }", LI % 1)
    await pg.mouse.move(a[0], a[1]); await pg.mouse.down(); await pg.mouse.move(a[0] + 200, a[2], steps=4); await pg.mouse.up()
    check('a rectangle over one item selects that item', await sel(pg) == ['LI:dos'], await sel(pg))
    h, r = await handle(pg, LI % 1, click=False)
    fin = await pg.evaluate("ed.lastElementChild.getBoundingClientRect().bottom")
    await pg.mouse.move(*h); await pg.mouse.down(); await pg.mouse.move(h[0], fin + 20, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(100)
    check('dragging the handle still moves the whole list', await pg.evaluate("[...ed.children].map(x => x.tagName).join()") == 'P,P,OL', await md(pg))

    print('=== block menu on items ===')
    await setdoc(pg, DOC); await handle(pg, LI % 1); await setclip(pg); await bar(pg, 'copy')
    check('Copy: the item with its number', await clip(pg) == '2. dos', await clip(pg))
    await bar(pg, 'dup')
    check('Duplicate: a new item below', await pg.evaluate("[...ed.children[1].children].map(x => x.firstChild.textContent).join()") == 'uno,dos,dos,tres', await md(pg))
    await setdoc(pg, DOC); await handle(pg, LI % 1); await bar(pg, 'del')
    check('Delete: only that item', 'dos' not in await md(pg) and '1. uno' in await md(pg) and '2. tres' in await md(pg), await md(pg))
    await pg.keyboard.press('Control+z')
    check('   ...and Ctrl+Z brings it back', '2. dos' in await md(pg), await md(pg))
    await setdoc(pg, DOC); await handle(pg, LI % 1); await bar(pg, 'conv'); await pg.click('#convMenu [data-c="h2"]'); await pg.wait_for_timeout(120)
    check('Convert: only that item becomes a heading', '## dos' in await md(pg) and '1. uno' in await md(pg) and 'tres' in await md(pg), await md(pg))
    await setdoc(pg, '<ul><li>solo</li></ul><p>x</p>'); await handle(pg, "ed.querySelector('li')"); await bar(pg, 'del')
    check('deleting the only item removes the list', await md(pg) == 'x' and not await pg.evaluate("!!ed.querySelector('ul')"), await md(pg))

    print('=== «do not copy» from the green selection ===')
    await setdoc(pg, DOC); await handle(pg, LI % 1)
    before = await md(pg)
    await bar(pg, 'nocopy')
    marks = "[...ed.querySelectorAll('span[data-nocopy]')].map(x => x.textContent).join('|')"
    check('the menu locks the item', await pg.evaluate(marks) == 'dos', await pg.evaluate("ed.innerHTML"))
    check('   ...the document is the same and the selection stays', await md(pg) == before and await sel(pg) == ['LI:dos'], await sel(pg))
    check('   ...the button now offers to allow it', await pg.inner_text('#bbar [data-b="nocopy"]') == 'Permitir copiar', await pg.inner_text('#bbar'))
    await setclip(pg); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    check('all locked: the clipboard is not touched', await clip(pg) == 'ANTERIOR', await clip(pg))
    await handle(pg, LI % 1); await handle(pg, LI % 1)
    await pg.evaluate("setBlockSel([ed.children[1]])"); await pg.keyboard.press('Control+c'); await pg.wait_for_timeout(100)
    check('Ctrl+C on the list leaves the locked item out', 'dos' not in await clip(pg) and 'uno' in await clip(pg) and 'tres' in await clip(pg), await clip(pg))
    await bar(pg, 'copy')
    check('   ...and so does the Copy button', 'dos' not in await clip(pg) and 'tres' in await clip(pg), await clip(pg))
    await pg.keyboard.press('Control+x'); await pg.wait_for_timeout(100)
    check('cutting keeps it', 'dos' in await clip(pg), await clip(pg))
    await setdoc(pg, DOC); await pg.evaluate("setBlockSel([ed.children[0], ed.children[1]])")
    await pg.keyboard.press('Control+k'); await pg.keyboard.press('n'); await pg.wait_for_timeout(100)
    check('Ctrl+K N locks the green selection', await pg.evaluate(marks) == 'antes|uno|sub|dos|tres', await pg.evaluate(marks))
    await pg.keyboard.press('Control+k'); await pg.keyboard.press('n'); await pg.wait_for_timeout(100)
    check('   ...and again allows it', await pg.evaluate(marks) == '' and len(await sel(pg)) == 2, await pg.evaluate(marks))
    await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(1100)
    check('   ...Ctrl+K alone opens no link dialog here', not await pg.evaluate("veil.classList.contains('show')"))

    print('=== code blocks ===')
    CODE = "domFromMd('hola\\n\\n```js\\nsecreto()\\n```\\n\\nadios')"
    await setdoc(pg, await pg.evaluate(CODE))
    await pg.evaluate("setBlockSel([ed.querySelector('.cb')])"); await bar(pg, 'nocopy')
    check('a code block is locked whole', await pg.evaluate("ed.querySelector('.cb').hasAttribute('data-nocopy')"))
    check('   ...its Markdown does not change', 'secreto()' in await md(pg), await md(pg))
    await pg.evaluate("clearBlockSel(); getSelection().removeAllRanges(); document.getElementById('copyMd').click()"); await pg.wait_for_timeout(150)
    check('   ...«Copy Markdown» leaves it out', 'secreto' not in await clip(pg) and 'hola' in await clip(pg) and 'adios' in await clip(pg), await clip(pg))
    await pg.evaluate("document.getElementById('copyRich').click()"); await pg.wait_for_timeout(200)
    rich = await pg.evaluate("(async () => { const i = (await navigator.clipboard.read())[0]; return await (await i.getType('text/html')).text() })()")
    check('   ...«Formatted» too', 'secreto' not in rich and 'hola' in rich, rich)
    COPY = "() => { const dt = new DataTransfer(), e = new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }); ed.dispatchEvent(e); return [e.defaultPrevented, dt.getData('text/plain')]; }"
    await pg.evaluate("ed.focus(); caretInto(ed.querySelector('.cb'))")
    check('   ...Ctrl+C on one of its lines too', await pg.evaluate(COPY) == [True, ''], await pg.evaluate(COPY))
    await pg.evaluate("{ const r = document.createRange(); r.selectNodeContents(ed.querySelector('.cb').querySelector(SRC)); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }")
    check('   ...and on text selected inside it', await pg.evaluate(COPY) == [True, ''], await pg.evaluate(COPY))
    await pg.evaluate("ed.querySelector('.cb .cb-copy').click()"); await pg.wait_for_timeout(100)
    check('its own copy button still copies it (asked for on purpose)', await clip(pg) == 'secreto()', await clip(pg))
    ex = await pg.evaluate("wsCapture(ed.innerHTML)")
    back = await pg.evaluate("ex => { const d = document.createElement('div'); d.innerHTML = wsApply(wsHtml(docMd()), ex); return !!d.querySelector('.cb[data-nocopy]') }", ex)
    check('the lock is saved and comes back when the .md is read again', back, ex)
    other = await pg.evaluate("ex => { const d = document.createElement('div'); d.innerHTML = wsApply(wsHtml('nuevo\\n\\n' + docMd()), ex); return !!d.querySelector('.cb[data-nocopy]') }", ex)
    check('   ...also when blocks were added above from outside', other, ex)
    html = await pg.evaluate("(() => { const d = document.createElement('div'); d.innerHTML = ed.innerHTML; forOutsideHtml(d); return d.innerHTML })()")
    check('exports keep the code, not the mark', 'nocopy' not in html and 'secreto' in html, html)
    await setdoc(pg, '<p>a <span data-nocopy="">clave</span> b</p>')
    await pg.evaluate("{ const r = document.createRange(); r.selectNodeContents(ed.querySelector('span')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }")
    check('selecting exactly a locked text and copying gives nothing', await pg.evaluate(COPY) == [True, ''], await pg.evaluate(COPY))

    check('no page errors', not errs, errs)
    await b.close()
  print('\n' + ('TODO OK' if not fails else f'{len(fails)} FALLOS: {fails}'))
  sys.exit(1 if fails else 0)
asyncio.run(main())
