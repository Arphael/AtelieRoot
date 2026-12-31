"""v2.4: an image is selected with a click (a frame around it) and deleted with Delete, Backspace or the bin of its
bar; Ctrl+Z brings it back; without a selected image the keys work in the text as always."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)
PIC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
IMG = f'<img alt="" src="{PIC}" width="60">'
async def newdoc(pg, html):
  await pg.evaluate("html => { const n = { id: uid(), type: 'doc', name: 'Img', mod: Date.now() }; state.tree.push(n); state.docs[n.id] = html; renderTree(); openDoc(n.id); }", html)
  await pg.wait_for_timeout(150)
imgs = lambda pg: pg.evaluate("ed.querySelectorAll('img').length")
shown = lambda pg, sel: pg.evaluate("s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }", sel)

async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); pg = await b.new_page(viewport={'width': 1300, 'height': 760})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(700)

    for key in ('Delete', 'Backspace'):
      await newdoc(pg, f'<p>antes {IMG} después</p><p>fin</p>')
      await pg.click('#ed img')
      check(f'{key}: a click selects the image (frame shown, over the image)', await shown(pg, '#imgSel') and await pg.evaluate("(() => { const a = document.getElementById('imgSel').getBoundingClientRect(), b = ed.querySelector('img').getBoundingClientRect(); return Math.abs(a.left - b.left) < 6 && Math.abs(a.right - b.right) < 6; })()"))
      await pg.keyboard.press(key); await pg.wait_for_timeout(100)
      check('   ...the key deletes only the image', await imgs(pg) == 0 and await pg.evaluate("ed.innerText.replace(/\\s+/g, ' ').trim()") == 'antes después fin', await pg.evaluate("ed.innerHTML"))
      check('   ...frame and tools are gone', not await shown(pg, '#imgSel') and not await shown(pg, '#imgBar'))
      await pg.keyboard.type('X')
      check('   ...the cursor stays where the image was', 'antes X' in await pg.evaluate("ed.innerText"), await pg.evaluate("ed.innerText"))
      await pg.wait_for_timeout(400); await pg.keyboard.press('Control+z'); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(150)
      check('   ...Ctrl+Z brings it back', await imgs(pg) == 1)

    await newdoc(pg, f'<p>uno</p><p><a href="https://example.com">{IMG}</a></p><p>dos</p>')
    await pg.click('#ed img'); await pg.click('#imgBar [data-im="del"]'); await pg.wait_for_timeout(100)
    check('the bin deletes it too, with its empty link; the paragraph stays usable', await imgs(pg) == 0 and await pg.evaluate("ed.querySelectorAll('a').length === 0 && ed.children.length === 3 && !!ed.children[1].querySelector('br')"), await pg.evaluate("ed.innerHTML"))
    check('   ...the button has a name', bool(await pg.evaluate("document.querySelector('#imgBar [data-im=\"del\"]').getAttribute('aria-label')")))

    await newdoc(pg, f'<p>{IMG}{IMG}</p><p>texto</p>')
    await pg.click('#ed img:nth-of-type(2)'); await pg.keyboard.press('Delete')
    check('with two images together, only the selected one goes', await imgs(pg) == 1)

    await newdoc(pg, f'<p>{IMG}</p><p>texto</p>')
    await pg.click('#ed img'); await pg.keyboard.press('Escape')
    check('Escape takes the selection away', not await shown(pg, '#imgSel'))
    await pg.evaluate("(() => { const t = ed.lastElementChild.firstChild, r = document.createRange(); r.setStart(t, 0); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); ed.focus(); })()")
    await pg.keyboard.press('Delete')
    check('without a selected image, Delete works in the text', await imgs(pg) == 1 and 'exto' in await pg.evaluate("ed.innerText") and 'texto' not in await pg.evaluate("ed.innerText"))
    await pg.click('#ed img'); await pg.click('#imgBar [data-im="crop"]'); await pg.keyboard.press('Delete')
    check('while cropping, Delete does not delete the image', await imgs(pg) == 1)
    check('nothing of the selection is written in the document', 'imgSel' not in await pg.evaluate("stash(), state.docs[state.current]"))
    check('no page errors', not errs, errs)
    await b.close()
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)
asyncio.run(main())
