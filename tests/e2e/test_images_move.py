"""v2.2.2 with a real folder (dev server): images follow their document. A duplicate gets its own copies, a document
moved to another folder (or whose folder is renamed) takes its images to the matching .atelieroot/assets/ folder and
its links are rewritten; a new image always goes to the folder the document is in NOW."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import asyncio, base64, shutil, tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser import LAUNCH, engine
import socket, subprocess, time
ROOT = Path(__file__).resolve().parents[2]
SRC = Path(os.environ.get('ATELIEROOT_APP_DIR', ROOT / 'src'))
def free_port():
  s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p
def start_server(work, port):
  env = dict(os.environ, ATELIEROOT_NO_REVEAL='1')
  proc = subprocess.Popen(['node', str(ROOT / 'server' / 'atelieroot-server.js'), '--dir', str(work), '--port', str(port), '--app', str(SRC)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env)
  end = time.time() + 10
  while time.time() < end:
    try: socket.create_connection(('127.0.0.1', port), timeout=0.3).close(); return proc
    except OSError: time.sleep(0.1)
  proc.kill(); raise RuntimeError('server did not start')
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==')

fails = []; errs = []
def check(name, cond, extra=''):
  print(('OK   ' if cond else 'FALLO'), name, ('' if cond else '-> ' + str(extra)))
  if not cond: fails.append(name)
A = '.atelieroot/assets/'
FIND = "(name => { let x; walk(state.tree, n => { if (n.name === name) x = n; }); return x; })"
INSERT = """async () => { const s = getSelection(), r = document.createRange(); r.selectNodeContents(ed.querySelector('h1') || ed.firstChild); r.collapse(false); s.removeAllRanges(); s.addRange(r);
  const c = document.createElement('canvas'); c.width = 3; c.height = 3; const bl = await new Promise(x => c.toBlob(x, 'image/png'));
  await insertImages([new File([bl], 'n.png', { type: 'image/png' })], r); }"""
MOVE = "(([id, to]) => { const f = " + FIND + ", n = findNode(id), s = siblingsOf(id); s.arr.splice(s.i, 1); placeNode(n, to ? f(to) : null, to ? 'in' : 'root'); renderTree(); save(true); })"

async def shown(pg):
  for _ in range(30):
    ok = await pg.evaluate("[...ed.querySelectorAll('img')].length > 0 && [...ed.querySelectorAll('img')].every(i => (i.src || '').startsWith('blob:'))")
    if ok: return True
    await pg.wait_for_timeout(100)
  return False

async def main():
  tmp = Path(tempfile.mkdtemp(prefix='atelieroot-imgmv-')); work = tmp / 'Notas'
  (work / 'notas').mkdir(parents=True); (work / A / 'notas').mkdir(parents=True)
  ideas = '# Ideas\n\nAntes ![](../.atelieroot/assets/notas/a.png)\n'
  (work / 'notas' / 'ideas.md').write_text(ideas, encoding='utf-8')
  (work / A / 'notas' / 'a.png').write_bytes(PNG)
  (work / 'notas' / 'mover.md').write_text('# Mover\n\n![](../.atelieroot/assets/notas/m.png)\n', encoding='utf-8')
  (work / A / 'notas' / 'm.png').write_bytes(PNG)
  (work / 'caja').mkdir(); (work / A / 'caja').mkdir(parents=True)
  (work / 'caja' / 'dentro.md').write_text('# Dentro\n\n![](../.atelieroot/assets/caja/d.png)\n', encoding='utf-8')
  (work / A / 'caja' / 'd.png').write_bytes(PNG)
  port = free_port(); srv = start_server(work, port)
  try:
    async with async_playwright() as p:
      b = await engine(p).launch(**LAUNCH); pg = await b.new_page()
      pg.on('pageerror', lambda e: errs.append(str(e)))
      await pg.goto(f'http://localhost:{port}/?lang=es'); await pg.wait_for_timeout(1500)
      check('the folder opens', await pg.evaluate("Workspace.active"))

      print('=== duplicate, new folder, move the copy there, add an image ===')
      await pg.evaluate("(() => { rowAction('dup', " + FIND + "('ideas')); })()")
      await pg.evaluate("(() => { state.tree.push({ id: uid(), type: 'folder', name: 'Proyecto', open: true, children: [] }); renderTree(); save(true); })()")
      cid = await pg.evaluate("(" + FIND + "('ideas (copia)') || {}).id")
      await pg.evaluate(MOVE, [cid, 'Proyecto'])
      await pg.evaluate("id => openDoc(id)", cid)
      await pg.evaluate(INSERT); await pg.wait_for_timeout(300)
      await pg.evaluate("wsSaveNow()"); await pg.wait_for_timeout(800)
      check('the original stays where it was, unchanged', (work / 'notas' / 'ideas.md').is_file() and (work / 'notas' / 'ideas.md').read_text(encoding='utf-8') == ideas)
      copy = work / 'Proyecto' / 'ideas (copia).md'
      check('the copy is in the new folder', copy.is_file(), sorted(str(x.relative_to(work)) for x in work.rglob('*.md')))
      text = copy.read_text(encoding='utf-8') if copy.is_file() else ''
      pdir = work / A / 'Proyecto'
      new = [f for f in pdir.iterdir() if f.name.startswith('ideas-copia-')] if pdir.is_dir() else []
      check('the new image goes to .atelieroot/assets/Proyecto/ (the folder you created)', len(new) == 1 and ('../' + A + 'Proyecto/' + new[0].name) in text, [new, text])
      check('nothing new went to the folder of the original', not [f for f in (work / A / 'notas').iterdir() if f.name.startswith('ideas-copia-')])
      check('the image the copy already had is copied next to it and linked from there', (pdir / 'a.png').is_file() and ('../' + A + 'Proyecto/a.png') in text, text)
      check('   ...the original keeps its own', (work / A / 'notas' / 'a.png').is_file())
      check('   ...and the copy shows its images', await shown(pg))

      print('=== a document moved to a deeper folder ===')
      await pg.evaluate("(() => { const p = " + FIND + "('Proyecto'); p.children.push({ id: uid(), type: 'folder', name: 'sub', open: true, children: [] }); renderTree(); save(true); })()")
      mid = await pg.evaluate("(" + FIND + "('mover') || {}).id")
      await pg.evaluate(MOVE, [mid, 'sub'])
      await pg.evaluate("wsSaveNow()"); await pg.wait_for_timeout(800)
      moved = work / 'Proyecto' / 'sub' / 'mover.md'
      mt = moved.read_text(encoding='utf-8') if moved.is_file() else ''
      check('its image moves to .atelieroot/assets/Proyecto/sub/ and the link is rewritten', (work / A / 'Proyecto' / 'sub' / 'm.png').is_file() and '![](../../' + A + 'Proyecto/sub/m.png)' in mt, mt)
      gone = False
      for _ in range(40):
        if not (work / A / 'notas' / 'm.png').exists(): gone = True; break
        await pg.wait_for_timeout(250)
      check('   ...and the old file, no longer used, goes to the trash', gone and list((work / '.atelieroot' / 'trash' / 'images' / 'notas').glob('m~*.png')))
      check('   ...while the image the original still uses stays', (work / A / 'notas' / 'a.png').is_file())
      await pg.evaluate("id => openDoc(id)", mid)
      check('   ...and it still shows', await shown(pg))

      print('=== a renamed folder ===')
      await pg.evaluate("(() => { " + FIND + "('caja').name = 'cajon'; renderTree(); save(true); })()")
      await pg.evaluate("wsSaveNow()"); await pg.wait_for_timeout(800)
      dt = (work / 'cajon' / 'dentro.md').read_text(encoding='utf-8') if (work / 'cajon' / 'dentro.md').is_file() else ''
      check('its images move to .atelieroot/assets/cajon/ and the links follow', (work / A / 'cajon' / 'd.png').is_file() and '../' + A + 'cajon/d.png' in dt, dt)
      check('no page errors', not errs, errs)
      await b.close()
  finally:
    srv.kill(); shutil.rmtree(tmp, ignore_errors=True)
  print('\nTOTAL:', 'todo bien' if not fails else f'{len(fails)} fallos: {fails}')
  sys.exit(1 if fails else 0)

asyncio.run(main())
