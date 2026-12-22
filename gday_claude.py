"""Preguntarle a Claude con la clave del dueño de la página (lo usa gday_auth.py: /api/auth?a=claude y ?a=ask).

- GET  ?a=claude  dice si la cuenta de Google que inició sesión es la del dueño y, si lo es, le da un permiso firmado
                  para la extensión (vence a los 30 días y se renueva cada vez que abre G'day).
- POST ?a=ask     le hace la pregunta a Claude. Solo para el dueño: con la sesión de la página o con ese permiso.

Los demás conectan su propia clave en Ajustes: se guarda en su navegador y nunca pasa por este servidor (ver claude-core.js).

Configuración en Vercel:
- ANTHROPIC_API_KEY: la clave de la API de Claude (console.anthropic.com).
- CLAUDE_OWNER_EMAILS: el mail de Google del dueño (o varios, separados por coma).
"""
import json
import os
import time

TOKEN_DAYS = 30
MAX_BODY = 60000
# El modelo, el esfuerzo y el formato están también en claude-core.js (para quien usa su propia clave): cambiar los dos juntos.
MODEL = 'claude-opus-5-5'
_S = {'type': 'string'}
SCHEMA = {
    'type': 'object', 'additionalProperties': False, 'required': ['answer', 'cards'],
    'properties': {
        'answer': _S,
        'cards': {'type': 'array', 'items': {
            'type': 'object', 'additionalProperties': False, 'required': ['en', 'es', 'ex', 'exEs'],
            'properties': {'en': _S, 'es': _S, 'ex': _S, 'exEs': _S}}},
    },
}


def is_owner(email):
    owners = {e.strip().lower() for e in os.environ.get('CLAUDE_OWNER_EMAILS', '').split(',') if e.strip()}
    return bool(email) and email.strip().lower() in owners


def ready():
    return bool(os.environ.get('ANTHROPIC_API_KEY', '').strip())


def bearer_email(req, unseal):
    """Mail del permiso de la extensión, o None si no hay, está vencido o no es de este tipo."""
    h = req.headers.get('Authorization') or ''
    d = unseal(h[7:].strip()) if h.startswith('Bearer ') else None
    if not isinstance(d, dict) or d.get('k') != 'ask' or d.get('exp', 0) < time.time():
        return None
    return d.get('email')


def status(sess, seal):
    email = (sess or {}).get('email', '')
    if not is_owner(email):
        return {'owner': False}
    if not ready():
        return {'owner': True, 'ready': False}
    return {'owner': True, 'ready': True, 'token': seal({'k': 'ask', 'email': email, 'exp': int(time.time()) + TOKEN_DAYS * 86400})}


def _clean(body):
    """Deja solo lo que hace falta: instrucciones y mensajes de texto. Devuelve None si algo no cierra."""
    system, msgs = body.get('system'), body.get('messages')
    if not isinstance(system, str) or not isinstance(msgs, list) or not 1 <= len(msgs) <= 40:
        return None
    out = []
    for m in msgs:
        if not isinstance(m, dict) or m.get('role') not in ('user', 'assistant') or not isinstance(m.get('content'), str) or not m['content'].strip():
            return None
        out.append({'role': m['role'], 'content': m['content']})
    return (system, out) if out[0]['role'] == 'user' and out[-1]['role'] == 'user' else None


def ask(req, email):
    """Devuelve (datos, status)."""
    if req.command != 'POST':
        return {'error': 'usar POST'}, 405
    if not is_owner(email):
        return {'error': 'noowner'}, 403
    if not ready():
        return {'error': 'nokey'}, 501
    try:
        n = int(req.headers.get('Content-Length') or 0)
        if not 0 < n <= MAX_BODY:
            return {'error': 'toolong'}, 413
        body = json.loads(req.rfile.read(n))
    except ValueError:
        return {'error': 'json'}, 400
    clean = _clean(body) if isinstance(body, dict) else None
    if not clean:
        return {'error': 'json'}, 400
    try:
        import anthropic  # recién acá: los demás pedidos de /api/auth no tienen que esperar a que cargue
    except ImportError:
        return {'error': 'nosdk'}, 501
    system, messages = clean
    try:
        # la función de Vercel corta a los 60 segundos: dos intentos de 27 entran
        r = anthropic.Anthropic(timeout=27.0, max_retries=1).beta.messages.create(
            model=MODEL, max_tokens=8000, system=system, messages=messages,
            output_config={'effort': 'low', 'format': {'type': 'json_schema', 'schema': SCHEMA}},
            betas=['server-side-fallback-2026-07-01'], fallbacks='default')
    except (anthropic.AuthenticationError, anthropic.PermissionDeniedError):
        return {'error': 'badkey'}, 502
    except anthropic.RateLimitError:
        return {'error': 'busy'}, 503
    except anthropic.APIStatusError as e:
        return {'error': 'credit' if 'credit balance' in str(e).lower() else 'busy' if e.status_code >= 500 else 'claude'}, 502
    except anthropic.APIConnectionError:
        return {'error': 'timeout'}, 504
    if r.stop_reason == 'refusal':
        return {'error': 'refusal'}, 200
    try:
        d = json.loads(next(b.text for b in r.content if b.type == 'text'))
        return {'answer': d['answer'], 'cards': d['cards'][:3]}, 200
    except (StopIteration, ValueError, KeyError, TypeError):
        return {'error': 'claude'}, 502
