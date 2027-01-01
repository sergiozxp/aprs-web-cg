#!/usr/bin/env python3
"""API de recepción de APRS Web CG. Solo lectura, sin dependencias. GPL v2 o posterior.

Lee la base del mapa (aprs.db) y entrega solo lo cercano a cada usuario.
La base se consulta como máximo una vez cada 2 s, sin importar cuántos visitantes haya.
  /api/hub/estaciones?lat&lon&radio&minutos&filtro&base   estado inicial
  /api/hub/paquetes?desde&lat&lon&radio&filtro&base       paquetes nuevos (base = indicativo sin SSID)
  /api/hub/estacion?call                      últimas 24 h de una estación
"""
import gzip, json, math, os, re, sqlite3, sys, threading, time
from collections import deque
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import islice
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


# ---- Filtro con la sintaxis de APRS-IS (http://www.aprs-is.net/javAPRSFilter.aspx) ----
# Como en APRSdroid, se suma a las estaciones cercanas. Con "-" delante, excluye.
NUM = r'-?\d{1,3}(?:\.\d{1,6})?'
CALL = r'[A-Z0-9-]{1,9}\*?'
FORMAS = {
    'r': re.compile(rf'{NUM}/{NUM}/\d{{1,5}}'), 'a': re.compile(rf'{NUM}/{NUM}/{NUM}/{NUM}'), 'm': re.compile(r'\d{1,5}'),
    'p': re.compile(r'[A-Z0-9-]{1,9}(?:/[A-Z0-9-]{1,9})*'), 't': re.compile(r'[POIMQSTUNW]+'),
    'o': re.compile(r'[^/\s]{1,9}(?:/[^/\s]{1,9})*'),
    **{k: re.compile(rf'{CALL}(?:/{CALL})*') for k in 'bdegu'},
}


def comodin(nombres):
    fijos = {n for n in nombres if not n.endswith('*')}
    inicios = tuple(n[:-1] for n in nombres if n.endswith('*'))
    return lambda x: x in fijos or bool(inicios) and x.startswith(inicios)


def partes(x):  # encabezado y contenido; de un paquete reenviado ("}") interesa el de adentro
    cab, _, info = x[7].partition(':')
    while info.startswith('}') and '>' in info.partition(':')[0]:
        cab, _, info = info[1:].partition(':')
    de, _, ruta = cab.partition('>')
    return de.upper(), ruta.upper().split(','), info


def tipos(x, info):
    c = info[:1]
    if c == ':':
        quien = info[1:10].upper()
        return 'N' if quien.startswith(('NWS', 'SKY', 'CWA', 'BOM')) else 'T' if info[11:16] in ('PARM.', 'UNIT.', 'EQNS.', 'BITS.') else 'M'
    s = {';': 'O', ')': 'I', '>': 'S', '?': 'Q', '{': 'U', '_': 'W', 'T': 'T' if info[1:2] == '#' else ''}.get(c, 'P' if c and c in '!=/@`\'$' else '')
    return s + ('W' if x[6] == '_' else '')


def termino(t, lat, lon):
    k, _, v = t.partition('/')
    k, v = k.lower(), v if k.lower() == 'o' else v.upper()
    if k not in FORMAS or not FORMAS[k].fullmatch(v):
        raise ValueError
    a = v.split('/')
    if k in 'rm':
        y, z, d = (float(a[0]), float(a[1]), float(a[2])) if k == 'r' else (lat, lon, float(v))
        return lambda x, *_: x[3] is not None and x[4] is not None and km(y, z, x[3], x[4]) <= d
    if k == 'a':
        n, o, s, e = map(float, a)
        return lambda x, *_: x[3] is not None and x[4] is not None and s <= x[3] <= n and o <= x[4] <= e
    if k == 'p':
        return lambda x, de, ruta, info: de.startswith(tuple(a))
    if k == 't':
        return lambda x, de, ruta, info: any(c in v for c in tipos(x, info))
    es = comodin(a)
    if k == 'b':
        return lambda x, de, ruta, info: es(de)
    if k == 'u':
        return lambda x, de, ruta, info: es(ruta[0])
    if k == 'd':  # digipeaters que de verdad repitieron: hasta el último con "*"
        return lambda x, de, ruta, info: any(es(s.rstrip('*')) for s in ruta[1:max([i for i, s in enumerate(ruta) if s.endswith('*')], default=0) + 1])
    if k == 'e':  # entrada a la red: lo que sigue a la construcción q
        return lambda x, de, ruta, info: any(s.startswith('QA') and es(ruta[i + 1]) for i, s in enumerate(ruta[:-1]))
    if k == 'g':
        return lambda x, de, ruta, info: info[:1] == ':' and info[10:11] == ':' and es(info[1:10].strip().upper())
    return lambda x, de, ruta, info: info[:1] in (';', ')') and es(re.split('[!_*]', info[1:10])[0].strip())


class Filtro:
    def __init__(self, texto, lat, lon):
        t = texto.split()
        if len(texto) > 200 or len(t) > 12:
            raise ValueError
        self.mas = [termino(x, lat, lon) for x in t if x[0] != '-']
        self.menos = [termino(x[1:], lat, lon) for x in t if x[0] == '-']

    def pasa(self, x, cerca):
        if not (self.mas or self.menos):
            return cerca
        p = partes(x)
        return (cerca or any(f(x, *p) for f in self.mas)) and not any(f(x, *p) for f in self.menos)


def zona(q):
    lat, lon, radio = float(q['lat']), float(q['lon']), float(q.get('radio', 100))
    if not (-90 <= lat <= 90 and -180 <= lon <= 180 and radio >= 0):
        raise ValueError
    filtro = Filtro(q.get('filtro', ''), lat, lon)
    if not radio and not filtro.mas:
        raise ValueError
    base = q.get('base', '').upper()
    if not re.fullmatch(r'[A-Z0-9]{0,6}', base):
        raise ValueError
    return lat, lon, min(radio, 1000), filtro, base


def propio(x, base):  # lo del propio indicativo pasa siempre
    return bool(base) and (x[2] or '').upper().split('-')[0] == base


def estaciones(q):
    lat, lon, radio, filtro, base = zona(q)
    minutos = min(max(int(q.get('minutos', 120)), 10), 2880)
    ultimo = memoria.ver()
    dlat = radio / 111
    dlon = min(180, radio / (111 * max(0.05, math.cos(math.radians(min(89, abs(lat) + dlat))))))
    if filtro.mas:  # puede pedir estaciones de cualquier zona
        r = leer(f'SELECT packet_id, {CAMPOS} FROM station_current WHERE received_at >= ? AND latitude IS NOT NULL '
                 'AND longitude IS NOT NULL ORDER BY received_at DESC LIMIT 20000', (limite(minutos),))
    else:
        r = leer(f'SELECT packet_id, {CAMPOS} FROM station_current WHERE received_at >= ? AND latitude BETWEEN ? AND ? '
                 'AND longitude BETWEEN ? AND ? ORDER BY received_at DESC LIMIT 1500',
                 (limite(minutos), lat - dlat, lat + dlat, lon - dlon, lon + dlon))

    def sirve(x):
        cerca = radio > 0 and km(lat, lon, x[3], x[4]) <= radio
        return filtro.pasa(x, cerca) or cerca and propio(x, base)

    return {'ultimo': ultimo[-1][0] if ultimo else 0,
            'estaciones': [fila(x) for x in islice((x for x in r if sirve(x)), 1500)]}


def paquetes(q):
    lat, lon, radio, filtro, base = zona(q)
    desde = int(q.get('desde', 0))
    para = re.compile(rf':{base}(-[A-Z0-9]{{1,2}})? *:', re.I) if base else None
    todo = memoria.ver()

    def sirve(x):
        if propio(x, base) or para and para.search(x[7]):
            return True
        return filtro.pasa(x, radio > 0 and x[3] is not None and x[4] is not None and km(lat, lon, x[3], x[4]) <= radio)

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
