"""v2.3.0: «Tidy» rebuilds the document from its Markdown and keeps what Markdown does not hold («do not copy» marks,
comments, folds, column widths), each on its own text even when blocks move or the text is repeated."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
ENGINES = ('chromium', 'firefox', 'webkit')
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)

NC = '<span data-nocopy="">%s</span>'
async def setdoc(pg, html):
  await pg.evaluate("""h => { clearBlockSel(); ed.innerHTML = h; History.init(); Dirty.add(state.current); ed.focus(); caretInto(ed.firstChild); after(); }""", html)
async def tidy(pg): await pg.evaluate("document.getElementById('tidyBtn').click()"); await pg.wait_for_timeout(120)
async def html(pg): return await pg.evaluate("ed.innerHTML")
async def marks(pg): return await pg.evaluate("[...ed.querySelectorAll('span[data-nocopy]')].map(x => x.textContent)")
async def copy(pg): return (await pg.evaluate("docMdForCopy()")).strip()

async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); ctx = await b.new_context(viewport={'width': 1400, 'height': 860}); pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(700)

    print('=== «do not copy» marks ===')
    await setdoc(pg, '<p>mi ' + NC % 'clave' + ' va</p><ol><li>uno</li><li>' + NC % 'dos' + '</li><li>tres</li></ol>')
    await tidy(pg)
    check('text and list item stay marked', await marks(pg) == ['clave', 'dos'], await html(pg))
    check('   ...the list keeps its three items', await pg.evaluate("[...ed.querySelectorAll('ol > li')].map(x => x.textContent).join()") == 'uno,dos,tres', await html(pg))
    await pg.keyboard.press('Control+z'); await tidy(pg); await tidy(pg)
    check('   ...also after undoing and tidying twice', await marks(pg) == ['clave', 'dos'], await html(pg))
    await setdoc(pg, '<p>clave publica</p><p><br></p><p><br></p><p><br></p><p>la ' + NC % 'clave' + ' secreta</p>')
    await tidy(pg)
    check('repeated text: the mark stays on its own one', await copy(pg) == 'clave publica\n\nla  secreta' or (await copy(pg)).startswith('clave publica') and await marks(pg) == ['clave'], await html(pg))
    await setdoc(pg, '<p>1. uno<br>' + NC % '2. dos' + '<br>3. tres</p>')
    await tidy(pg)
    check('typed list lines become items and stay marked', await marks(pg) == ['dos'], await html(pg))
    await setdoc(pg, '<p>x</p><p>' + NC % 'un **fuerte** fin' + '</p>')
    await tidy(pg)
    check('typed Markdown inside a mark', 'fuerte' not in await copy(pg) and 'fin' not in await copy(pg), await html(pg))
    await setdoc(pg, '<p>Nombre\tClave</p><p>Ana\t' + NC % 'k1' + '</p><p>' + NC % 'Luis\tk2' + '</p>')
    await tidy(pg)
    c = await copy(pg)
    check('text turned into a table', await pg.evaluate("!!ed.querySelector('table')") and 'k1' not in c and 'k2' not in c and 'Luis' not in c and 'Ana' in c, [c, await html(pg)])
    await setdoc(pg, await pg.evaluate("domFromMd('```js\\nigual()\\n```\\n\\nmedio\\n\\n```js\\nigual()\\n```')"))
    await pg.evaluate("ed.querySelectorAll('.cb')[1].setAttribute('data-nocopy', ''); ed.prepend(...[1, 2, 3].map(() => { const p = document.createElement('p'); p.innerHTML = '<br>'; return p; }))")
    await tidy(pg)
    check('code: the second of two equal blocks stays locked', await pg.evaluate("[...ed.querySelectorAll('.cb')].map(x => x.hasAttribute('data-nocopy'))") == [False, True], await html(pg))

    print('=== comments, folds and widths ===')
    await setdoc(pg, '<p><br></p><p><br></p><p>nota</p><p>otra <span data-cmt="c1" data-cmt-t="{&quot;m&quot;:[]}">nota</span></p>')
    await tidy(pg)
    check('a comment stays on its text', await pg.evaluate("(() => { const s = ed.querySelector('span[data-cmt=\"c1\"]'); return !!s && s.textContent + '/' + s.closest('p').textContent })()") == 'nota/otra nota', await html(pg))
    await setdoc(pg, '<h2>A</h2><p>a</p><h2 data-fold="">B</h2><p>b</p>')
    await tidy(pg)
    check('a fold stays', await pg.evaluate("[...ed.querySelectorAll('h2')].map(x => x.hasAttribute('data-fold'))") == [False, True], await html(pg))
    await setdoc(pg, await pg.evaluate("domFromMd('| a | b |\\n|---|---|\\n| 1 | 2 |')"))
    await pg.evaluate("{ const t = ed.querySelector('table'); t.setAttribute('data-cw', ''); [...t.rows[0].children].forEach((c, i) => { c.setAttribute('data-w', i ? '70.00' : '30.00'); c.style.width = (i ? 70 : 30) + '%'; }); }")
    await tidy(pg)
    check('column widths stay', await pg.evaluate("[...ed.querySelector('table').rows[0].children].map(c => c.getAttribute('data-w'))") == ['30.00', '70.00'], await html(pg))

    print('=== the same marks when the .md is read again ===')
    r = await pg.evaluate("""h => { const d = document.createElement('div'); d.innerHTML = wsApply(wsHtml(wsMdText(h)), wsCapture(h));
      return [[...d.querySelectorAll('span[data-nocopy]')].map(x => x.textContent), [...d.querySelectorAll('li')].map(x => x.textContent), !!d.querySelector('span li')]; }""",
      '<ol><li>uno</li><li>' + NC % 'dos' + '</li><li>tres</li></ol>')
    check('a whole list item: the list is intact', r == [['dos'], ['uno', 'dos', 'tres'], False], r)

    check('no page errors', not errs, errs)
    await b.close()
  print('\n' + ('TODO OK' if not fails else f'{len(fails)} FALLOS: {fails}'))
  sys.exit(1 if fails else 0)
asyncio.run(main())
