"""v2.4: the folder indicator is once in the window, on the right next to «Saved»; on a phone (no status bar) the
one in the tools panel is a button that opens the folder options."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine
errs = []; fails = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)
async def main():
  async with async_playwright() as p:
    b = await engine(p).launch(**LAUNCH); pg = await b.new_page(viewport={'width': 1300, 'height': 760})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(700)
    await pg.evaluate("Workspace.name = 'Atelier'; wsStatus('ok'); flag(T('msg.saved'))")
    check('one indicator only', await pg.evaluate("document.querySelectorAll('.ws-chip').length") == 1)
    check('   ...not in the sidebar', await pg.evaluate("!document.querySelector('#side .ws-chip')"))
    pos = "(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return { chip: [r('#wsState').left, r('#wsState').right], saved: [r('#saved').left, r('#saved').right], ver: r('#ver').right, bar: r('#status').right }; })()"
    g = await pg.evaluate(pos)
    check('it is on the right, just before «Saved»', 0 <= g['saved'][0] - g['chip'][1] <= 20 and g['chip'][0] > 900, g)
    await pg.evaluate("document.getElementById('path').textContent = 'carpeta larga / '.repeat(60)")
    g = await pg.evaluate(pos)
    check('a very long path does not push it out', g['ver'] <= g['bar'] and 0 <= g['saved'][0] - g['chip'][1] <= 20, g)
    check('   ...nor makes it wrap', await pg.evaluate("document.getElementById('path').getBoundingClientRect().height") < 24)
    await pg.set_viewport_size({'width': 480, 'height': 800}); await pg.wait_for_timeout(200)
    await pg.evaluate("openTools()"); await pg.wait_for_timeout(250)
    check('phone: the panel shows it as a button', await pg.evaluate("[...document.querySelectorAll('#toolsFoot button')].some(x => x.textContent.includes('Atelier'))"))
    if await pg.evaluate("!!document.querySelector('#toolsFoot button')"): await pg.click('#toolsFoot button')
    check('   ...that opens the folder options', await pg.evaluate("veil.classList.contains('show') && !document.body.classList.contains('tools-open')"))
    check('no page errors', not errs, errs)
    await b.close()
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)
asyncio.run(main())
