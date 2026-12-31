#!/usr/bin/env python3
"""API de recepción de APRS Web CG. Solo lectura, sin dependencias. GPL v2 o posterior.

Lee la base del mapa (aprs.db) y entrega solo lo cercano a cada usuario.
La base se consulta como máximo una vez cada 2 s, sin importar cuántos visitantes haya.
  /api/hub/estaciones?lat&lon&radio&minutos   estado inicial
  /api/hub/paquetes?desde&lat&lon&radio&base  paquetes nuevos (base = indicativo sin SSID)
  /api/hub/estacion?call                      últimas 24 h de una estación
"""
import gzip, json, math, os, re, sqlite3, sys, threading, time
from collections import deque
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

DB = os.environ.get('APRS_DB', '/opt/aprs-map/data/aprs.db')
PUERTO = int(os.environ.get('HUB_PORT', '18098'))
CAMPOS = 'received_at, source, latitude, longitude, symbol_table, symbol_code, raw_packet'
MEMORIA = 3000  # unos 5 minutos de tráfico


def leer(sql, args=()):
    con = sqlite3.connect(f'file:{DB}?mode=ro', uri=True, timeout=5)
    try:
        return con.execute(sql, args).fetchall()
    finally:
        con.close()


def limite(minutos):  # mismo formato que received_at: 2026-12-31T18:36:33+00:00
    return (datetime.now(timezone.utc) - timedelta(minutes=minutos)).isoformat(timespec='seconds')


def km(a, b, c, d):
    a, b, c, d = map(math.radians, (a, b, c, d))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 12742 * math.asin(min(1, math.sqrt(h)))


def fila(r):  # r = (id, *CAMPOS)
    return {'id': r[0], 't': r[1], 'de': r[2], 'lat': r[3], 'lon': r[4], 'sim': (r[5] or '') + (r[6] or ''), 'l': r[7]}


class Memoria:
    def __init__(self):
        self.cola, self.traba, self.hora = deque(maxlen=MEMORIA), threading.Lock(), 0.0

    def ver(self):
        with self.traba:
            if time.monotonic() - self.hora >= 2:
                ultimo = self.cola[-1][0] if self.cola else 0
                r = leer(f'SELECT id, {CAMPOS} FROM packets WHERE id > ? ORDER BY id DESC LIMIT ?', (ultimo, MEMORIA))
                self.cola.extend(reversed(r))
                self.hora = time.monotonic()
            return list(self.cola)


memoria = Memoria()


def zona(q):
    lat, lon, radio = float(q['lat']), float(q['lon']), float(q.get('radio', 100))
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and radio > 0):
        raise ValueError
    return lat, lon, min(radio, 1000)


def estaciones(q):
    lat, lon, radio = zona(q)
    minutos = min(max(int(q.get('minutos', 120)), 10), 2880)
    ultimo = memoria.ver()
    dlat = radio / 111
    dlon = min(180, radio / (111 * max(0.05, math.cos(math.radians(min(89, abs(lat) + dlat))))))
    r = leer(f'SELECT packet_id, {CAMPOS} FROM station_current WHERE received_at >= ? AND latitude BETWEEN ? AND ? '
             'AND longitude BETWEEN ? AND ? ORDER BY received_at DESC LIMIT 1500',
             (limite(minutos), lat - dlat, lat + dlat, lon - dlon, lon + dlon))
    return {'ultimo': ultimo[-1][0] if ultimo else 0,
            'estaciones': [fila(x) for x in r if km(lat, lon, x[3], x[4]) <= radio]}


def paquetes(q):
    lat, lon, radio = zona(q)
    desde, base = int(q.get('desde', 0)), q.get('base', '').upper()
    if not re.fullmatch(r'[A-Z0-9]{0,6}', base):
        raise ValueError
    para = re.compile(rf':{base}(-[A-Z0-9]{{1,2}})? *:', re.I) if base else None
    todo = memoria.ver()

    def sirve(x):
        if x[3] is not None and x[4] is not None and km(lat, lon, x[3], x[4]) <= radio:
            return True
        return bool(base) and ((x[2] or '').upper().split('-')[0] == base or bool(para.search(x[7])))

    return {'ultimo': todo[-1][0] if todo else desde,
            'hueco': bool(desde and todo and len(todo) == MEMORIA and desde < todo[0][0] - 1),
            'paquetes': [fila(x) for x in todo if x[0] > desde and sirve(x)]}


def estacion(q):
    call = q['call'].strip()
    if not re.fullmatch(r'[A-Za-z0-9-]{1,9}', call):
        raise ValueError
    r = leer(f'SELECT packet_id, {CAMPOS} FROM position_history WHERE source = ? AND received_at >= ? '
             'ORDER BY received_at DESC LIMIT 300', (call, limite(1440)))
    return {'paquetes': [fila(x) for x in r]}


RUTAS = {'/api/hub/estaciones': estaciones, '/api/hub/paquetes': paquetes, '/api/hub/estacion': estacion}


class Servidor(BaseHTTPRequestHandler):
    timeout = 20

    def do_GET(self):
        u = urlsplit(self.path)
        f = RUTAS.get(u.path)
        try:
            if not f:
                cod, res = 404, {'error': 'ruta desconocida'}
            else:
                cod, res = 200, f({k: v[0] for k, v in parse_qs(u.query).items()})
        except (KeyError, ValueError, OverflowError):
            cod, res = 400, {'error': 'parámetros no válidos'}
        except sqlite3.Error as e:
            print('SQLite:', e, file=sys.stderr, flush=True)
            cod, res = 503, {'error': 'base de datos ocupada'}
        datos = json.dumps(res, ensure_ascii=False, separators=(',', ':')).encode('utf-8', 'replace')
        comp = len(datos) > 1000 and 'gzip' in self.headers.get('Accept-Encoding', '')
        if comp:
            datos = gzip.compress(datos, 4)
        try:
            self.send_response(cod)
            if comp:
                self.send_header('Content-Encoding', 'gzip')
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(datos)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(datos)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *a):  # nginx ya registra las visitas
        pass


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', PUERTO), Servidor).serve_forever()
