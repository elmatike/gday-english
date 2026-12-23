"""Voz natural: /api/tts convierte texto en audio con Deepgram (Aura-2). La página no descarga ningún modelo.

Este archivo lo usa el servidor local (server.py). En Vercel hace lo mismo api/tts.js, que corre cerca de quien escucha.

- GET ?a=status       {"ready": bool}: si está cargada la clave.
- GET ?v=voz&t=texto  audio mp3. Se guarda en la red de Vercel y en el navegador, así las frases repetidas casi no gastan crédito.

Configuración en Vercel: DEEPGRAM_API_KEY. Sin tarjeta cargada en Deepgram, al terminarse el crédito responde 402 y no cobra.
"""
import json
import os
import re
import urllib.error
import urllib.request
from urllib.parse import parse_qs, urlparse

VOICES = {'aura-2-pandora-en', 'aura-2-draco-en', 'aura-2-thalia-en', 'aura-2-arcas-en', 'aura-2-theia-en', 'aura-2-hyperion-en'}
MAX_CHARS = 400


def _key():
    return os.environ.get('DEEPGRAM_API_KEY', '').strip()


def _own_page(req):
    """Solo la página de G'day: que otros sitios no gasten el crédito."""
    site = req.headers.get('Sec-Fetch-Site')
    if site:
        return site == 'same-origin'
    host = req.headers.get('X-Forwarded-Host') or req.headers.get('Host') or ''
    return bool(host) and urlparse(req.headers.get('Referer') or '').netloc == host


def _speak(key, voice, text):
    base = os.environ.get('GDAY_TTS_URL') or 'https://api.deepgram.com/v1/speak'  # GDAY_TTS_URL: solo para pruebas
    r = urllib.request.Request(f'{base}?model={voice}&encoding=mp3', json.dumps({'text': text}).encode(), {
        'Authorization': 'Token ' + key, 'Content-Type': 'application/json', 'User-Agent': 'gday'})
    with urllib.request.urlopen(r, timeout=10) as res:
        return res.read()


def handle(req):
    """Devuelve (status, tipo, cuerpo, cache)."""
    def err(code, status):
        return status, 'application/json', json.dumps({'error': code}).encode(), 'no-store'
    q = {k: v[0] for k, v in parse_qs(urlparse(req.path).query).items()}
    key = _key()
    if q.get('a') == 'status':
        return 200, 'application/json', json.dumps({'ready': bool(key)}).encode(), 'no-store'
    if not key:
        return err('noconfig', 501)
    if not _own_page(req):
        return err('origen no permitido', 403)
    voice = q.get('v', '')
    text = re.sub(r'[\x00-\x1f\x7f{}]+', ' ', q.get('t', '')).strip()
    if voice not in VOICES or not text or len(text) > MAX_CHARS:
        return err('pedido', 400)
    try:
        audio = _speak(key, voice, text)
    except urllib.error.HTTPError as e:
        # 402: se terminó el crédito. 429: muchos pedidos a la vez. 401 y 403: clave mal copiada o sin permiso.
        return err('limit', 429) if e.code in (402, 429) else err('badkey', 502) if e.code in (401, 403) else err('deepgram', 502)
    except OSError:
        return err('deepgram', 504)
    if not audio:
        return err('deepgram', 502)
    return 200, 'audio/mpeg', audio, 'public, max-age=31536000, s-maxage=31536000, immutable'


def serve(req):
    status, kind, body, cache = handle(req)
    req.send_response(status)
    req.send_header('Content-Type', kind)
    req.send_header('Content-Length', str(len(body)))
    req.send_header('Cache-Control', cache)
    req.end_headers()
    req.wfile.write(body)
