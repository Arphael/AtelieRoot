"""v2.4: small history per document, in .atelieroot/history/ (or in the browser without a folder). Versions are the
text that was on disk before a change; at most one every 10 minutes, 20 per document, 30 days, 1 MB. Real folder
(dev server), two folders (OPFS) and temporary mode."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio, json, shutil, socket, subprocess, tempfile, time
from pathlib import Path
from playwright.async_api import async_playwright
from browser import URL, LAUNCH, engine, BROWSER
ROOT = Path(__file__).resolve().parents[2]
SRC = Path(os.environ.get('ATELIEROOT_APP_DIR', ROOT / 'src'))
fails = []; errs = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)[:600]))
  if not cond: fails.append(name)
def free_port():
  s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p
def start_server(work, port):
  proc = subprocess.Popen(['node', str(ROOT / 'server' / 'atelieroot-server.js'), '--dir', str(work), '--port', str(port), '--app', str(SRC)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=dict(os.environ, ATELIEROOT_NO_REVEAL='1'))
  end = time.time() + 10
  while time.time() < end:
    try: socket.create_connection(('127.0.0.1', port), timeout=0.3).close(); return proc
    except OSError: time.sleep(0.1)
  proc.kill(); raise RuntimeError('server did not start')
async def until(fn, secs=8):
  for _ in range(int(secs * 10)):
    if await fn(): return True
    await asyncio.sleep(0.1)
  return False
DAY = 86400000
FIND = "(name => { let x; walk(state.tree, n => { if (n.name === name) x = n; }); return x; })"
EDIT = "async t => { ed.lastElementChild.textContent = t; Dirty.add(state.current); stash(); await wsSaveNow(); await HV.q; }"
OPEN = "async name => { openDoc(" + FIND + "(name).id); }"

async def folder(p, tmp):
  work = tmp / 'Notas'; (work / 'sub').mkdir(parents=True)
  (work / 'plan.md').write_bytes(('# Plan\r\n\r\nuno\r\n').encode('utf-8')); (work / 'otro.md').write_bytes(('otro\n').encode('utf-8'))
  (work / '.atelieroot').mkdir(); (work / '.atelieroot' / 'state.json').write_bytes(b'{"v":1}\n'); (work / '.atelieroot' / '.gitignore').write_bytes(('trash/\nmio/\n').encode('utf-8'))
  H = work / '.atelieroot' / 'history'
  items = lambda rel='plan.md': json.loads((H / (rel + '.json')).read_text(encoding='utf-8'))['items'] if (H / (rel + '.json')).is_file() else []
  put = lambda its, rel='plan.md': ((H / (rel + '.json')).parent.mkdir(parents=True, exist_ok=True), (H / (rel + '.json')).write_bytes((json.dumps({'v': 1, 'items': its})).encode('utf-8')))
  port = free_port(); srv = start_server(work, port)
  try:
    b = await engine(p).launch(**LAUNCH); pg = await b.new_page(viewport={'width': 1536, 'height': 760}); pg.set_default_timeout(5000)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(f'http://localhost:{port}/?lang=es'); await until(lambda: pg.evaluate("Workspace.active && !!state.current"))
    print('=== when a version is kept ===')
    await pg.evaluate(OPEN, 'plan'); await pg.evaluate("wsSaveNow()"); await asyncio.sleep(0.2)
    check('opening without editing keeps nothing', not H.exists())
    await pg.evaluate(EDIT, 'dos')
    it = items()
    check('the first change keeps the text that was on disk', len(it) == 1 and it[0]['md'] == '# Plan\n\nuno\n' and it[0]['why'] == 'edit', it)
    await pg.evaluate(EDIT, 'tres'); await pg.evaluate(EDIT, 'cuatro')
    check('more changes in the next minutes keep no more', len(items()) == 1, items())
    await pg.evaluate("HV.last.forEach((v, k) => HV.last.set(k, v - 11 * 60000))"); await pg.evaluate(EDIT, 'cinco')
    check('after 10 minutes, the text before this change', [i['md'].strip().split('\n')[-1] for i in items()] == ['uno', 'cuatro'], items())
    check('git ignores the history, and the lines already there stay', (work / '.atelieroot' / '.gitignore').read_text(encoding='utf-8') == 'trash/\nmio/\nhistory/\n')
    await pg.evaluate("HV.last.clear()"); await asyncio.sleep(1.2)
    (work / 'plan.md').write_bytes(('# Plan\n\nde fuera\n').encode('utf-8'))
    ok = await until(lambda: pg.evaluate("ed.innerText.includes('de fuera')")); await pg.evaluate("Workspace.q.then(() => HV.q)")
    check('a change made by another program keeps what was there', ok and items()[-1]['why'] == 'outside' and 'cinco' in items()[-1]['md'], items())

    print('=== limits ===')
    now = int(time.time() * 1000)
    put([{'at': now - (40 - i) * 1000, 'md': f'v{i}\n', 'why': 'edit'} for i in range(30)])
    await pg.evaluate(OPEN, 'otro'); await pg.evaluate(OPEN, 'plan'); await pg.evaluate(EDIT, 'a')
    it = items(); check('20 versions at most, the oldest go first', len(it) == 20 and 'de fuera' in it[-1]['md'] and it[0]['md'] == 'v11\n', [len(it), it[0]])
    put([{'at': now - 31 * DAY, 'md': 'vieja\n', 'why': 'edit'}, {'at': now - 32 * DAY, 'md': 'con nombre\n', 'why': 'manual', 'name': 'Entrega'}, {'at': now - 1000, 'md': 'ayer\n', 'why': 'edit'}])
    await pg.evaluate("HV.last.clear()"); await pg.evaluate(EDIT, 'b')
    mds = [i['md'] for i in items()]
    check('older than 30 days go, except the named ones', 'vieja\n' not in mds and 'con nombre\n' in mds and 'ayer\n' in mds, mds)
    put([{'at': now - 9000 + i, 'md': str(i) + 'x' * 300000, 'why': 'edit'} for i in range(5)])
    await pg.evaluate("HV.last.clear()"); await pg.evaluate(EDIT, 'c')
    size = (H / 'plan.md.json').stat().st_size
    check('1 MB per document at most', size <= 1024 * 1024 + 200 and len(items()) == 4, [size, len(items())])
    (H / 'plan.md.json').write_bytes(('{roto').encode('utf-8')); await pg.evaluate("HV.last.clear()"); await pg.evaluate(EDIT, 'd')
    check('a broken history file never stops saving', '\nd\n' in (work / 'plan.md').read_text(encoding='utf-8') and len(items()) == 1, items())

    print('=== the window ===')
    evil = '<img src=x onerror="window.__pwn=1">'
    put([{'at': now - 3 * DAY, 'md': '# Plan\n\nuno\n', 'why': 'edit'}, {'at': now - 2 * DAY, 'md': '# Plan\n\ndos\n', 'why': 'outside'}, {'at': now - DAY, 'md': '# Plan\n\ntres ' + evil + '\n', 'why': 'manual', 'name': evil}])
    await pg.evaluate("HV.last.set(state.current, Date.now())"); await pg.evaluate(EDIT, 'actual')
    await pg.click('#hvBtn'); await pg.wait_for_selector('#hvWrap .hv-row')
    check('the button opens the list, newest first', await pg.evaluate("[...document.querySelectorAll('.hv-row')].length") == 3 and evil in await pg.evaluate("document.querySelector('.hv-row').innerText"))
    check('names and text are shown as text, never run', not await pg.evaluate("window.__pwn || document.querySelector('#hvWrap img')"))
    rows = "[...document.querySelectorAll('#hvDiff [data-d]')].map(x => x.dataset.d + x.querySelector('.hv-t').textContent)"
    await pg.click('.hv-row >> nth=1')
    d = await pg.evaluate(rows); check('compared with the document now: red and green lines', '-dos' in d and '+actual' in d and ' # Plan' in d, d)
    await pg.click('[data-hv="prev"]')
    d = await pg.evaluate(rows); check('compared with the version before', '-uno' in d and '+dos' in d, d)
    check('where it came from is said', 'fuera' in (await pg.evaluate("document.querySelectorAll('.hv-row')[1].innerText")).lower(), await pg.evaluate("document.querySelectorAll('.hv-row')[1].innerText"))
    await pg.click('[data-hv="name"]'); await pg.fill('#hvName', 'Antes del cambio'); await pg.keyboard.press('Enter'); await pg.evaluate("HV.q")
    check('a version can get a name', any(i.get('name') == 'Antes del cambio' and 'dos' in i['md'] for i in items()), items())
    await pg.click('[data-hv="del"]'); check('deleting asks first', len(items()) == 3)
    await pg.click('[data-hv="yes"]'); await until(lambda: asyncio.sleep(0, len(items()) == 2))
    check('   ...and deletes only that one', len(items()) == 2 and not any('dos' in i['md'] for i in items()), items())
    await pg.click('[data-hv="new"]'); await pg.fill('#hvName', 'Entrega'); await pg.keyboard.press('Enter'); await until(lambda: asyncio.sleep(0, len(items()) == 3))
    check('«Save a version now», with a name', items()[-1].get('name') == 'Entrega' and items()[-1]['why'] == 'manual' and 'actual' in items()[-1]['md'], items())
    await pg.wait_for_function("document.querySelectorAll('.hv-row').length === 3")
    await pg.click('.hv-row >> nth=2'); await pg.click('[data-hv="restore"]')
    await until(lambda: pg.evaluate("ed.innerText.includes('uno')")); await pg.evaluate("wsSaveNow()")
    check('restoring puts the version in the document and on disk', (work / 'plan.md').read_text(encoding='utf-8') == '# Plan\n\nuno\n' and not await pg.evaluate("veil.classList.contains('show')"), (work / 'plan.md').read_text(encoding='utf-8'))
    await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(200)
    check('   ...Ctrl+Z undoes it', 'actual' in await pg.evaluate("ed.innerText"), await pg.evaluate("ed.innerText"))
    await pg.evaluate("wsSaveNow()")
    await pg.evaluate("(() => { const w = document.createTreeWalker(ed.lastElementChild, NodeFilter.SHOW_TEXT), t = w.nextNode(), r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 3); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toggleNoCopyRange(); })()")
    await pg.evaluate("wsSaveNow()"); await pg.evaluate("openHistory()"); await pg.wait_for_selector('#hvWrap .hv-row')
    await pg.click('[data-hv="new"]'); await pg.fill('#hvName', 'Con marcas'); await pg.keyboard.press('Enter'); await until(lambda: asyncio.sleep(0, items()[-1].get('name') == 'Con marcas'))
    await pg.keyboard.press('Escape')
    check('Escape closes it and no version stays in memory', await pg.evaluate("!veil.classList.contains('show') && HV.view === null && !document.querySelector('#hvWrap')"))
    await pg.evaluate("ed.lastElementChild.textContent = 'limpio'; Dirty.add(state.current); stash()"); await pg.evaluate("wsSaveNow()")
    await pg.evaluate("openHistory()"); await pg.wait_for_selector('#hvWrap .hv-row'); await pg.evaluate("[...document.querySelectorAll('.hv-row')].find(r => r.innerText.includes('Con marcas')).click()"); await pg.click('[data-hv="restore"]')
    ok = await until(lambda: pg.evaluate("!!ed.querySelector('span[data-nocopy]')"))
    check('a restored version brings its «do not copy» marks (comments, folds and widths go the same way)', ok, await pg.evaluate("ed.innerHTML"))
    await pg.evaluate("wsSaveNow()"); await pg.evaluate("HV.q")

    print('=== the history follows the document ===')
    n = len(items())
    await pg.evaluate("async () => { " + FIND + "('plan').name = 'plan nuevo'; renderTree(); await wsSaveNow(); await HV.q; }")
    check('renamed', len(items('plan nuevo.md')) >= n and not (H / 'plan.md.json').exists(), [str(x) for x in H.rglob('*')])
    await pg.evaluate("async () => { const n = " + FIND + "('plan nuevo'), s = siblingsOf(n.id); s.arr.splice(s.i, 1); placeNode(n, " + FIND + "('sub'), 'in'); renderTree(); await wsSaveNow(); await HV.q; }")
    check('moved to a folder', len(items('sub/plan nuevo.md')) >= n and not (H / 'plan nuevo.md.json').exists(), [str(x) for x in H.rglob('*')])
    await pg.evaluate("openHistory()"); await pg.wait_for_selector('#hvWrap .hv-row')
    await pg.click('[data-hv="delall"]'); await pg.click('[data-hv="yes"]'); await until(lambda: pg.evaluate("!!document.querySelector('.hv-empty')"))
    check('«Delete all» leaves this document without history', not items('sub/plan nuevo.md') and await pg.evaluate("!!document.querySelector('.hv-empty')"))
    await pg.keyboard.press('Escape')

    print('=== cleaning when the folder opens ===')
    old = time.time() - 40 * 86400
    for name, its in (('ido.md', [{'at': 1, 'md': 'x', 'why': 'edit'}]), ('otro.md', [{'at': 1, 'md': 'x', 'why': 'manual', 'name': 'Fijo'}, {'at': 2, 'md': 'y', 'why': 'edit'}])):
      put(its, name); os.utime(H / (name + '.json'), (old, old))
    put([{'at': now, 'md': 'x', 'why': 'edit'}], 'reciente.md')
    await pg.evaluate("hvSweep()")
    check('old history goes, named versions and recent files stay', not (H / 'ido.md.json').exists() and [i.get('name') for i in items('otro.md')] == ['Fijo'] and (H / 'reciente.md.json').exists(), [str(x) for x in H.rglob('*')])

    print('=== big documents ===')
    ms = await pg.evaluate("(() => { const a = Array.from({ length: 20000 }, (_, i) => 'a' + i), b = Array.from({ length: 20000 }, (_, i) => 'b' + i), t = performance.now(); const d = hvDiff(a, b); return [performance.now() - t, d.length]; })()")
    check('comparing 20 000 different lines does not block the page', ms[0] < 1000 and ms[1] == 40000, ms)
    await b.close()
  finally:
    srv.kill(); srv.wait()

async def temporary(p):
  print('=== temporary mode (no folder) ===')
  b = await engine(p).launch(**LAUNCH); pg = await b.new_page(viewport={'width': 1300, 'height': 760})
  pg.on('pageerror', lambda e: errs.append(str(e)))
  await pg.goto(URL); await until(lambda: pg.evaluate("Sync.ready && !!state.current"))
  await pg.evaluate("(() => { const n = { id: uid(), type: 'doc', name: 'T', mod: Date.now() }; state.tree.push(n); state.docs[n.id] = '<p>uno</p>'; renderTree(); openDoc(n.id); save(true); })()")
  await until(lambda: pg.evaluate("!!Sync.docs[state.current]"))
  await pg.evaluate("ed.lastElementChild.textContent = 'dos'; Dirty.add(state.current); save(true); 0")
  ok = await until(lambda: pg.evaluate("DB.get('hist:' + state.current).then(r => !!r && r.items.length === 1 && r.items[0].md === 'uno\\n')"))
  check('the text before the change is kept in the browser', ok, await pg.evaluate("DB.get('hist:' + state.current)"))
  await pg.set_viewport_size({'width': 480, 'height': 800}); await pg.wait_for_timeout(200)
  await pg.evaluate("openTools()"); await pg.wait_for_timeout(250); await pg.click('#tools [data-src="#hvBtn"]'); await pg.wait_for_selector('#hvWrap .hv-row')
  check('phone: it opens from the tools panel and fits', await pg.evaluate("card.getBoundingClientRect().right <= innerWidth && card.scrollWidth <= card.clientWidth + 1"))
  await pg.click('.hv-row'); await pg.click('[data-hv="restore"]')
  check('   ...and restores', await until(lambda: pg.evaluate("ed.innerText.trim() === 'uno'")))
  id_ = await pg.evaluate("state.current")
  await pg.evaluate("id => { removeNode(id); purgeDocs([id]); openDoc(firstDoc()); save(true); }", id_)
  check('deleted for good: its history goes too', await until(lambda: pg.evaluate("id => DB.get('hist:' + id).then(r => r === undefined)", id_)))
  await b.close()

async def main():
  tmp = Path(tempfile.mkdtemp(prefix='atelieroot-hist-'))
  try:
    async with async_playwright() as p:
      await folder(p, tmp); await temporary(p)
  finally: shutil.rmtree(tmp, ignore_errors=True)
  check('no page errors', not errs, errs)
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)
asyncio.run(main())
