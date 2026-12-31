#!/usr/bin/env python3
"""Transmisión de APRS Web CG por APRS-IS. Sin dependencias. GPL v2 o posterior.

Cada usuario entra con indicativo y passcode, y tiene su propia conexión a APRS-IS.
El passcode no se guarda ni se escribe en registros. El remitente siempre lo pone el servidor.
Todo es POST con JSON en /api/hub/tx/: entrar, enviar, recibir, salir.
"""
import json, os, re, secrets, socket, sys, threading, time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PUERTO = int(os.environ.get('HUB_TX_PORT', '18099'))
APRSIS = (os.environ.get('APRSIS_HOST', 'soam.aprs2.net'), int(os.environ.get('APRSIS_PORT', '14580')))
ORIGEN = os.environ.get('HUB_ORIGEN', 'https://aprs.charlygolf.com')
REGISTRO = Path(os.environ.get('LOGS_DIRECTORY', '/var/log/aprs-hub'))
BLOQUEADOS = Path(os.environ.get('HUB_BLOQUEADOS', '/etc/aprs-hub/bloqueados.txt'))
RESERVADOS = set(os.environ.get('HUB_RESERVADOS', 'XQ2CG-15').split())
DESTINO, VERSION, DIAS = 'APZWCG', 'APRSWebCG 0.4', 30
MAX_SESIONES, MAX_POR_IP, VIDA = 50, 5, 180  # VIDA: segundos sin noticias del navegador

IND = re.compile(r'[A-Z0-9]{3,6}')
MENSAJE = re.compile(r':([A-Z0-9-]{1,9} *):([^|~{\x00-\x1f\x7f]{1,67})\{([A-Za-z0-9]{1,5})')
ACK = re.compile(r':([A-Z0-9-]{1,9} *):(?:ack|rej)[A-Za-z0-9]{1,5}')
POSICION = re.compile(r'=\d\d[\d ]{2}\.[\d ]{2}[NS][/\\A-Z0-9]\d{3}[\d ]{2}\.[\d ]{2}[EW][!-~][^\x00-\x1f\x7f]{0,43}')


class Error(Exception):
    def __init__(self, cod, texto, **extra):
        self.cod, self.res = cod, {'error': texto, **extra}


def clave(ind):
    h, c = 0x73E2, ind.encode()
    for i in range(0, len(c), 2):
        h ^= c[i] << 8
        if i + 1 < len(c):
            h ^= c[i + 1]
    return h & 0x7FFF


class Limite:
    def __init__(self):
        self.d, self.traba = defaultdict(deque), threading.Lock()

    def pasa(self, llaves, maximo, seg=60):
        with self.traba:
            ahora = time.monotonic()
            if len(self.d) > 5000:
                self.d = defaultdict(deque, {k: v for k, v in self.d.items() if v and ahora - v[-1] < 60})
            for k in llaves:
                q = self.d[k]
                while q and ahora - q[0] >= seg:
                    q.popleft()
                if len(q) >= maximo:
                    return False
            for k in llaves:
                self.d[k].append(ahora)
            return True


limite, traba_reg = Limite(), threading.Lock()


def registrar(ip, call, que):
    n = datetime.now(timezone.utc)
    try:
        with traba_reg:
            REGISTRO.mkdir(parents=True, exist_ok=True)
            f = REGISTRO / f'tx-{n:%Y-%m-%d}.log'
            if not f.exists():
                viejo = f'tx-{n - timedelta(days=DIAS):%Y-%m-%d}.log'
                for x in REGISTRO.glob('tx-*.log'):
                    if x.name < viejo:
                        x.unlink()
            with open(f, 'a', encoding='utf-8') as s:
                s.write(json.dumps([n.isoformat(timespec='seconds'), ip, call, que], ensure_ascii=False) + '\n')
    except OSError as e:
        print('Registro:', e, file=sys.stderr, flush=True)
        raise Error(503, 'No se pudo registrar el envío; no se transmitió.')


def bloqueado(call, ip):
    try:
        t = BLOQUEADOS.read_text(encoding='utf-8')
    except FileNotFoundError:
        return False
    lista = {l.split('#')[0].strip().upper() for l in t.splitlines()}
    return bool({call, call.split('-')[0], ip.upper()} & lista)


class Sesion:
    def __init__(self, call, ip):
        self.call, self.ip, self.token = call, ip, secrets.token_urlsafe(24)
        self.visto, self.viva, self.listo = time.monotonic(), True, False
        self.sock, self.traba = None, threading.Lock()
        self.cola, self.n, self.cond = deque(maxlen=300), 0, threading.Condition()

    def abrir(self):
        s = socket.create_connection(APRSIS, timeout=10)
        try:
            s.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            s.sendall(f'user {self.call} pass {clave(self.call.split("-")[0])} vers {VERSION}\r\n'.encode())
            f = s.makefile('rb')
            fin = time.monotonic() + 12
            while time.monotonic() < fin:
                l = f.readline(1024)
                if not l:
                    break
                if l.startswith(b'# logresp'):
                    if b' verified' not in l:
                        break
                    s.settimeout(90)  # el servidor envía una línea cada 20 s
                    return s, f
            raise ConnectionError('APRS-IS no aceptó el ingreso')
        except BaseException:
            s.close()
            raise

    def iniciar(self):
        self.sock, f = self.abrir()
        self.listo = True
        threading.Thread(target=self.leer, args=(f,), daemon=True).start()

    def leer(self, f):
        while self.viva:
            try:
                while self.viva:
                    l = f.readline(2048)
                    if not l:
                        raise ConnectionError
                    if l[:1] == b'#':
                        continue
                    t = l.decode('utf-8', 'replace').strip('\r\n')
                    if re.match(r'[^:]+::.{9}:', t) or ':}' in t:  # solo mensajes
                        with self.cond:
                            self.n += 1
                            self.cola.append((self.n, t))
            except (OSError, ValueError):
                pass
            self.listo = False
            self.sock.close()
            while self.viva and not self.listo:
                time.sleep(10)
                if not self.viva:
                    break
                try:
                    self.sock, f = self.abrir()
                    self.listo = True
                except OSError:
                    pass
        self.sock.close()

    def enviar(self, linea):
        with self.traba:
            if not self.listo:
                raise Error(503, 'Reconectando con APRS-IS.')
            try:
                self.sock.sendall(linea.encode() + b'\r\n')
            except OSError:
                raise Error(503, 'Se perdió la conexión con APRS-IS.')

    def cerrar(self):
        self.viva = self.listo = False
        try:
            self.sock and self.sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


sesiones, traba = {}, threading.Lock()


def entrar(d, ip):
    ind, ssid, pase = str(d.get('indicativo', '')).upper(), str(d.get('ssid', '')), str(d.get('passcode', ''))
    if not IND.fullmatch(ind) or not re.fullmatch(r'|[1-9]|1[0-5]', ssid):
        raise Error(400, 'Indicativo o SSID no válido.')
    if not limite.pasa([('entrar', ip)], 10):
        raise Error(429, 'Demasiados intentos. Espera un minuto.')
    call = ind + (f'-{ssid}' if ssid else '')
    if pase != str(clave(ind)):
        raise Error(403, 'La contraseña de APRS-IS no corresponde al indicativo.', final=True)
    if call in RESERVADOS:
        raise Error(403, f'{call} lo usa otro servicio de este sitio. Elige otro SSID.', final=True)
    if bloqueado(call, ip):
        raise Error(403, 'Este indicativo o conexión está bloqueado.', final=True)
    s = Sesion(call, ip)
    with traba:
        anterior = next((x for x in sesiones.values() if x.call == call), None)
        otras = [x for x in sesiones.values() if x is not anterior]
        if len(otras) >= MAX_SESIONES or sum(x.ip == ip for x in otras) >= MAX_POR_IP:
            raise Error(503, 'No hay cupo para más conexiones.')
        if anterior:
            sesiones.pop(anterior.token)
            anterior.cerrar()
        sesiones[s.token] = s
    try:
        registrar(ip, call, 'ENTRA')
        s.iniciar()
    except (OSError, Error) as e:
        with traba:
            sesiones.pop(s.token, None)
        s.cerrar()
        raise e if isinstance(e, Error) else Error(503, 'No se pudo conectar con APRS-IS.')
    if not s.viva:
        raise Error(401, 'Sesión reemplazada.', final=True)
    return {'token': s.token, 'indicativo': call}


def sesion(d):
    with traba:
        s = sesiones.get(str(d.get('token', '')))
    if not s:
        raise Error(401, 'Sesión cerrada.')
    s.visto = time.monotonic()
    return s


def enviar(d, ip):
    s, info = sesion(d), str(d.get('info', ''))
    if bloqueado(s.call, ip):
        s.cerrar()
        with traba:
            sesiones.pop(s.token, None)
        raise Error(403, 'Este indicativo o conexión está bloqueado.', final=True)
    base = s.call.split('-')[0]
    m = MENSAJE.fullmatch(info)
    if ACK.fullmatch(info):
        tipo, tope, dest = 'ack', 30, info[1:10]
    elif m:
        tipo, tope, dest = 'mensaje', 10, m[1]
        if len(m[2].encode()) > 67:
            raise Error(400, 'Mensaje demasiado largo.')
        if re.match(r'(BLN|NWS)|(ALL|QST|CQ) *$', dest):
            raise Error(400, 'No se permiten boletines ni mensajes generales.')
    elif POSICION.fullmatch(info):
        tipo, tope, dest = 'posicion', 5, None
    else:
        raise Error(400, 'Paquete no permitido.')
    if dest is not None and len(info.split(':')[1]) != 9:
        raise Error(400, 'Destinatario no válido.')
    if not s.listo:
        raise Error(503, 'Reconectando con APRS-IS.')
    if not limite.pasa([(tipo, base), (tipo, 'ip', ip)] if tipo != 'posicion' else [(tipo, s.call)], tope):
        raise Error(429, 'Máximo 5 posiciones por minuto.' if tipo == 'posicion' else 'Máximo 10 mensajes por minuto.')
    linea = f'{s.call}>{DESTINO},TCPIP*:{info}'
    registrar(ip, s.call, linea)
    s.enviar(linea)
    return {'linea': linea}


def recibir(d, ip):
    s, desde = sesion(d), int(d.get('desde', 0))
    with s.cond:
        return {'listo': s.listo, 'n': s.n, 'lineas': [l for n, l in s.cola if n > desde]}


def salir(d, ip):
    s = sesion(d)
    with traba:
        sesiones.pop(s.token, None)
    s.cerrar()
    return {}


def limpiar():
    while True:
        time.sleep(15)
        with traba:
            viejas = [s for s in sesiones.values() if time.monotonic() - s.visto > VIDA]
            for s in viejas:
                sesiones.pop(s.token)
        for s in viejas:
            s.cerrar()


RUTAS = {'/api/hub/tx/' + f.__name__: f for f in (entrar, enviar, recibir, salir)}


class Servidor(BaseHTTPRequestHandler):
    timeout = 20

    def do_POST(self):
        try:
            f = RUTAS.get(self.path)
            if not f:
                raise Error(404, 'Ruta desconocida.')
            if self.headers.get('Origin') != ORIGEN:  # solo desde la propia página
                raise Error(403, 'Origen no permitido.')
            n = int(self.headers.get('Content-Length') or 0)
            if not 0 < n <= 2000:
                raise Error(400, 'Solicitud no válida.')
            d = json.loads(self.rfile.read(n))
            if not isinstance(d, dict):
                raise ValueError
            cod, res = 200, f(d, self.headers.get('X-Real-IP') or self.client_address[0])
        except Error as e:
            cod, res = e.cod, e.res
        except (ValueError, TypeError):
            cod, res = 400, {'error': 'Solicitud no válida.'}
        datos = json.dumps(res, ensure_ascii=False).encode()
        try:
            self.send_response(cod)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(datos)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(datos)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    threading.Thread(target=limpiar, daemon=True).start()
    ThreadingHTTPServer(('127.0.0.1', PUERTO), Servidor).serve_forever()
