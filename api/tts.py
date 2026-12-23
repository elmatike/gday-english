# Función de Vercel: /api/tts (el código está en gday_tts.py, igual que en el servidor local)
import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import gday_tts  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        gday_tts.serve(self)
