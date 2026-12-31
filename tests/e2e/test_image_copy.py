"""v2.4: an image is copied as it looks: turned, flipped, cropped and with the size chosen in the document (button in
its bar, Ctrl+C with the image selected, right click). Pasted in AtelieRoot it also keeps its alignment."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
ENGINES = ('chromium',)      # reads the clipboard back
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)[:500]))
  if not cond: fails.append(name)
# 80x40, left half red, right half blue
SEED = """async () => { const c = document.createElement('canvas'); c.width = 80; c.height = 40; const x = c.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(0, 0, 40, 40); x.fillStyle = '#00f'; x.fillRect(40, 0, 40, 40);
  const n = { id: uid(), type: 'doc', name: 'Img', mod: Date.now() }; state.tree.push(n); state.docs[n.id] = '<p>antes</p><p>después</p>'; renderTree(); openDoc(n.id);
  const r = document.createRange(); r.selectNodeContents(ed.firstChild); r.collapse(false);
  await insertImages([new File([await new Promise(z => c.toBlob(z, 'image/png'))], 'a.png', { type: 'image/png' })], r); }"""
CLIP = """async () => { const it = (await navigator.clipboard.read())[0]; const png = await it.getType('image/png'), b = await createImageBitmap(png), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0);
  const px = (i, j) => { const d = x.getImageData(i, j, 1, 1).data; return d[0] > 128 ? 'r' : d[2] > 128 ? 'b' : '?'; };
  return { w: b.width, h: b.height, a: px(2, 2), z: px(b.width - 3, b.height - 3), types: [...it.types] }; }"""
CLEAR = "navigator.clipboard.writeText('nada')"
async def until(fn, secs=5):
  for _ in range(int(secs * 10)):
    if await fn(): return True
    await asyncio.sleep(0.1)
  return False
async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); ctx = await b.new_context(viewport={'width': 1300, 'height': 760}); await ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    pg = await ctx.new_page(); pg.set_default_timeout(5000); pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(600); await pg.evaluate(SEED); await pg.wait_for_selector('#ed img')
    copied = lambda: pg.evaluate("navigator.clipboard.read().then(x => x[0].types.includes('image/png'))")
    async def key():
      await pg.evaluate(CLEAR); await pg.click('#ed img'); await pg.keyboard.press('ControlOrMeta+c'); await until(copied); return await pg.evaluate(CLIP)
    c = await key()
    check('Ctrl+C with the image selected copies the image', [c['w'], c['h'], c['a'], c['z']] == [80, 40, 'r', 'b'], c)
    check('   ...and it stays selected', await pg.evaluate("document.getElementById('imgSel').classList.contains('show')"))
    await pg.click('#imgBar [data-im="w50"]'); c = await key()
    check('at 50 %: the copy is half the size', [c['w'], c['h'], c['a'], c['z']] == [40, 20, 'r', 'b'], c)
    old = await pg.evaluate("ed.querySelector('img').dataset.mdSrc"); await pg.click('#imgBar [data-im="rot-r"]'); await until(lambda: pg.evaluate("s => ed.querySelector('img').dataset.mdSrc !== s", old)); await pg.wait_for_timeout(150); c = await key()
    check('turned too: 20x40, red on top', [c['w'], c['h'], c['a'], c['z']] == [20, 40, 'r', 'b'], c)
    await pg.click('#ed img'); old = await pg.evaluate("ed.querySelector('img').dataset.mdSrc"); await pg.click('#imgBar [data-im="flip-v"]'); await until(lambda: pg.evaluate("s => ed.querySelector('img').dataset.mdSrc !== s", old)); await pg.wait_for_timeout(150)
    await pg.click('#ed img'); await pg.click('#imgBar [data-im="center"]'); await pg.evaluate(CLEAR); await pg.click('#imgBar [data-im="copy"]'); await until(copied); c = await pg.evaluate(CLIP)
    check('the button of the bar: turned, flipped and at its size', [c['w'], c['h'], c['a'], c['z']] == [20, 40, 'b', 'r'], c)
    check('the document does not change by copying', await pg.evaluate("ed.querySelectorAll('img').length === 1 && ed.querySelector('img').getAttribute('width') === '20'"), await pg.evaluate("ed.innerHTML"))
    await pg.keyboard.press('Escape'); await pg.evaluate("(() => { const r = document.createRange(); r.selectNodeContents(ed.lastElementChild); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); ed.focus(); })()")
    await pg.keyboard.press('ControlOrMeta+v'); ok = await until(lambda: pg.evaluate("ed.querySelectorAll('img[data-md-src]').length === 2"))
    im = await pg.evaluate("(async () => { const i = [...ed.querySelectorAll('img')].pop(); await i.decode(); return [i.naturalWidth, i.naturalHeight, i.getAttribute('align')]; })()")
    check('pasted in AtelieRoot: a new image, same look and alignment', ok and im == [20, 40, 'center'], im)
    await pg.evaluate(CLEAR); await pg.evaluate("copyImage(ed.querySelector('img'))"); await until(copied); c = await pg.evaluate(CLIP)
    check('right click -> «Copy image» copies the same', [c['w'], c['h'], c['a']] == [20, 40, 'b'], c)
    check('no page errors', not errs, errs)
    await b.close()
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)
asyncio.run(main())
