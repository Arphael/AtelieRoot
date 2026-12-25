"""Configuración común de las pruebas de navegador.

  ATELIEROOT_URL               dirección de la app a probar (la fija tests/run.py; por defecto http://localhost:8765/index.html)
  PLAYWRIGHT_CHROMIUM_PATH  ruta a un Chromium concreto (si no, Playwright usa el suyo)
"""
import glob
import http.server
import os

http.server.ThreadingHTTPServer.request_queue_size = 128      # for the tests with their own server (see tests/run.py)

URL = os.environ.get('ATELIEROOT_URL', 'http://localhost:8765/index.html?test=1&lang=es')      # ?test=1: sin pantalla de bienvenida; lang=es: los textos comparados están en español


def _chrome():
    p = os.environ.get('PLAYWRIGHT_CHROMIUM_PATH')
    if p:
        return p
    found = sorted(glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome'))
    return found[-1] if found else None


CHROME = _chrome()
LAUNCH = {'executable_path': CHROME} if CHROME else {}

BROWSER = os.environ.get('BROWSER', 'chromium')      # chromium | firefox | webkit (tests/run.py --browser)
if BROWSER != 'chromium':
    LAUNCH = {}


def engine(p):
    return getattr(p, BROWSER)
