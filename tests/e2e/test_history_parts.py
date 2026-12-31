"""v2.4: restoring only some lines of a version. The rest of the document stays as it is, with its comments and
«do not copy» marks; whole code blocks and tables go together; Ctrl+Z undoes it."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio, json
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + repr(extra)[:900]))
  if not cond: fails.append(name)
SEED = """async ([old, now]) => { const n = { id: uid(), type: 'doc', name: 'H', mod: Date.now() }; state.tree.push(n); state.docs[n.id] = wsHtml(now); renderTree(); openDoc(n.id);
  await DB.set('hist:' + n.id, { v: 1, items: [{ at: Date.now() - 9e6, md: old, why: 'edit' }] }); HV.last.set(n.id, Date.now()); }"""
MD = "wsMdText(imgUnresolve(ed.innerHTML))"
async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); pg = await b.new_page(viewport={'width': 1536, 'height': 800}); pg.set_default_timeout(5000)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(600)
    async def start(old, now, prep=None):
      await pg.evaluate(SEED, [old, now])
      if prep: await pg.evaluate(prep)
      await pg.evaluate("openHistory()"); await pg.wait_for_selector('#hvDiff .hv-l')
    row = lambda sign, text: pg.locator(f'#hvDiff [data-d="{sign}"]').filter(has_text=text).first
    async def restore(): await pg.click('[data-hv="restore"]'); await pg.wait_for_function("!veil.classList.contains('show')"); return await pg.evaluate(MD)

    old = '# Plan\n\nPrimer párrafo viejo\n\nPárrafo que se borró\n\nEntrega el lunes a las diez\n\nFin\n'
    now = '# Plan\n\nPrimer párrafo nuevo\n\nEntrega el viernes a las diez\n\nAñadido después\n\nFin\n'
    mark = "(() => { const sp = document.createElement('span'); sp.setAttribute('data-nocopy', ''); const p = [...ed.children].find(x => x.textContent === 'Añadido después'); sp.append(...p.childNodes); p.append(sp); const h = ed.querySelector('h1'), c = document.createElement('span'); c.setAttribute('data-cmt', 'c1'); c.setAttribute('data-cmt-t', JSON.stringify({ items: [{ d: 1, t: 'ojo' }] })); c.append(...h.childNodes); h.append(c); Dirty.add(state.current); after(); History.snap(true); })()"
    print('=== one paragraph ===')
    await start(old, now, mark)
    label = await pg.inner_text('[data-hv="restore"]')
    await row('-', 'Párrafo que se borró').click()
    check('ticking a line changes the button', await pg.inner_text('[data-hv="restore"]') != label and '1' in await pg.inner_text('[data-hv="restore"]'), await pg.inner_text('[data-hv="restore"]'))
    check('   ...only that line is ticked', await pg.evaluate("document.querySelectorAll('#hvDiff [aria-checked=\"true\"]').length") == 1)
    md = await restore()
    check('only that paragraph comes back, in its place and as a paragraph', md == now.replace('Entrega', 'Párrafo que se borró\n\nEntrega', 1), md)
    check('   ...«do not copy» and comments of the rest stay', await pg.evaluate("!!ed.querySelector('span[data-nocopy]') && ed.querySelector('span[data-nocopy]').textContent === 'Añadido después' && !!ed.querySelector('h1 span[data-cmt=\"c1\"]')"), await pg.evaluate("ed.innerHTML"))
    await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(150)
    check('   ...Ctrl+Z undoes it', await pg.evaluate(MD) == now, await pg.evaluate(MD))

    print('=== a changed line is swapped, not repeated ===')
    await start(old, now); await row('-', 'lunes').click()
    check('its new text is ticked with it', await row('+', 'viernes').get_attribute('aria-checked') == 'true')
    md = await restore(); check('   ...and only it changes', md == now.replace('viernes', 'lunes'), md)
    await start(old, now); await row('+', 'Añadido').click(); md = await restore()
    check('ticking only a green line takes it out', md == now.replace('Añadido después\n\n', ''), md)
    await start(old, now); await row('-', 'lunes').click(); await row('-', 'lunes').click(); await row('-', 'viejo').focus(); await pg.keyboard.press('Space')
    md = await restore(); check('unticking, and the keyboard', md == now.replace('nuevo', 'viejo'), md)

    print('=== lists, code and tables ===')
    await start('- uno\n- dos\n- tres\n- cuatro\n', '- uno\n- cuatro\n\nfin\n'); await row('-', 'dos').click(); md = await restore()
    check('one item of a list', md == '- uno\n- dos\n- cuatro\n\nfin\n', md)
    await start('1. uno\n2. dos\n3. tres\n', '1. uno\n2. tres\n'); await row('-', 'dos').click(); md = await restore()
    check('one item of a numbered list, numbers right', md == '1. uno\n2. dos\n3. tres\n', md)
    await start('1. uno\n2. dos\n3. tres\n4. cuatro\n', '1. uno\n2. tres\n3. cuatro\n'); check('   ...only the deleted item is marked as changed', await pg.locator('#hvDiff [data-i]').count() == 1, await pg.inner_text('#hvDiff')); await pg.keyboard.press('Escape')
    gaps = 'a\n\n```py\nx = 1\n\n\n\ny = 2\n```\n\nb\n'; await pg.evaluate(SEED, [gaps, gaps]); got = await pg.evaluate(MD); check('blank lines in a row inside a code block are kept on saving', got == gaps, got)
    code = '```js\nconst a = 1;\n\nfin();\n```'
    await start(f'hola\n\n{code}\n\nadiós\n', 'hola\n\nadiós\n'); await row('-', 'fin();').click(); md = await restore()
    check('a deleted code block comes back whole, with its blank line', md == f'hola\n\n{code}\n\nadiós\n', md)
    await start('```js\na();\nb();\n```\n', '```ts\na();\nc();\n```\n'); await row('-', '```js').click(); md = await restore()
    check('changing a fence never breaks the block', md.count('```') == 2 and md.startswith('```js'), md)
    t1, t2 = '| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n', '| A | B |\n| --- | --- |\n| 1 | 2 |\n'
    await start(t1 + '\nx\n', t2 + '\nx\n'); await row('-', '3').click(); md = await restore()
    norm = await pg.evaluate("m => wsMdText(wsHtml(m))", t1 + '\nx\n')        # numeric columns are aligned on saving
    check('one row of a table', md == norm, md)
    await start(t1 + '\nx\n', 'x\n'); await row('-', '3').click(); md = await restore()
    check('a deleted table comes back whole', md == norm, md)

    print('=== the marks of a line that changes ===')
    await start('dato secreto antiguo aquí\n\nfin\n', 'dato secreto nuevo aquí\n\nfin\n', "(() => { const t = ed.firstElementChild.firstChild, r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 12); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toggleNoCopyRange(); })()")
    await row('-', 'antiguo').click(); md = await restore()
    check('«do not copy» stays on the same text', 'antiguo' in md and await pg.evaluate("(ed.querySelector('span[data-nocopy]') || {}).textContent") == 'dato secreto', await pg.evaluate("ed.innerHTML"))

    print('=== the rest of the window ===')
    await start(old, now); await pg.evaluate("window.__c = []; copyText = t => window.__c.push(t)")
    await row('-', 'Párrafo que').click(); await pg.click('[data-hv="copy"]')
    check('«Copy» with ticked lines copies those', (await pg.evaluate("window.__c.pop()")).strip() == 'Párrafo que se borró')
    await pg.evaluate("(() => { const t = [...document.querySelectorAll('#hvDiff [data-d=\"-\"] .hv-t')].find(x => x.textContent.includes('lunes')).firstChild, i = t.data.indexOf('lunes'), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 5); const s = getSelection(); s.removeAllRanges(); s.addRange(r); })()")
    await pg.click('[data-hv="copy"]'); check('   ...and with some words selected, only those words', await pg.evaluate("window.__c.pop()") == 'lunes')
    await pg.evaluate("ed.lastElementChild.textContent = 'cambió mientras'; Dirty.add(state.current); stash()"); await pg.click('[data-hv="restore"]'); await pg.wait_for_timeout(200)
    check('if the document changed meanwhile, it compares again instead of restoring', await pg.evaluate("veil.classList.contains('show')") and 'cambió mientras' in await pg.inner_text('#hvDiff') and 'Párrafo que' not in await pg.evaluate("ed.innerText"))
    md = await restore(); check('without ticks it restores everything, as before', md == old, md)
    check('no page errors', not errs, errs)
    await b.close()
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)
asyncio.run(main())
