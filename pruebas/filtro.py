"""Pruebas del filtro de paquetes: python3 pruebas/filtro.py. No se conecta a ninguna red."""
import os, sqlite3, sys, tempfile
from datetime import datetime, timezone

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'servidor'))
db = os.environ['APRS_DB'] = os.path.join(tempfile.mkdtemp(), 'aprs.db')
import hub_api as h

t = datetime.now(timezone.utc).isoformat(timespec='seconds')
X = [  # origen, lat, lon, tabla, símbolo, paquete
    ('A1BC-7', -30.0, -71.3, '/', '[', 'A1BC-7>APRS,WIDE1-1:!3000.00S/07118.00W[a pie'),
    ('A1BC-13', -30.1, -71.3, '/', '_', 'A1BC-13>APRS,TCPIP*,qAC,T2X:!3006.00S/07118.00W_251/000g000t067'),
    ('CE2XX-9', -33.4, -70.6, '/', '>', 'CE2XX-9>APRS,CE2DIG*,WIDE2-1,qAR,CE2GATE:!3324.00S/07036.00W>lejos'),
    ('CE2XX', None, None, None, None, 'CE2XX>APRS,TCPIP*,qAC,T2X::CE3YY-7  :hola{1'),
    ('CE2XX', -30.0, -71.2, '/', 'r', 'CE2XX>APRS,TCPIP*:;146.610  *111111z3000.00S/07112.00Wrrepetidor'),
    ('CE3ZZ', None, None, None, None, 'CE3ZZ>APRS,TCPIP*::A1BC-1   :para mí{2'),
    ('CE3ZZ', None, None, None, None, 'CE3ZZ>APRS,TCPIP*::CE3ZZ    :PARM.a,b'),
    ('EA1XX-5', 40.4, -3.7, '/', '_', 'EA1XX-5>APMI06,TCPIP*:@111111z4024.00N/00342.00W_000/000t050'),
]
c = sqlite3.connect(db)
campos = 'received_at, source, latitude, longitude, symbol_table, symbol_code, raw_packet'
c.execute(f'CREATE TABLE packets(id INTEGER PRIMARY KEY, {campos})')
c.execute(f'CREATE TABLE station_current(packet_id, {campos})')
for i, x in enumerate(X, 1):
    for tabla in ('packets', 'station_current'):
        c.execute(f'INSERT INTO {tabla} VALUES(?,?,?,?,?,?,?,?)', (i, t, *x))
c.commit()


def ver(filtro=None, radio=100, base='', f=h.paquetes, clave='paquetes'):
    q = {'lat': '-30', 'lon': '-71.3', 'radio': str(radio), 'base': base}
    return [x['id'] for x in f({**q, **({'filtro': filtro} if filtro is not None else {})})[clave]]


def casos(pares):
    for args, bien in pares:
        assert ver(*args) == bien, (args, ver(*args), bien)


casos([
    ((), [1, 2, 5]), (('',), [1, 2, 5]), (('', 100, 'A1BC'), [1, 2, 5, 6]),
    (('-t/w',), [1, 5]), (('-t/w', 100, 'A1BC'), [1, 2, 5, 6]),  # lo propio pasa siempre
    (('p/CE2',), [1, 2, 3, 4, 5]), (('p/CE2 -t/m',), [1, 2, 3, 5]),
    (('b/CE2XX-9', 0), [3]), (('b/CE2XX', 0), [4, 5]), (('b/ce2xx*', 0), [3, 4, 5]),
    (('t/m', 0), [4, 6]), (('t/t', 0), [7]), (('t/o', 0), [5]), (('t/w', 0), [2, 8]), (('t/p', 0), [1, 2, 3, 8]),
    (('o/146*', 0), [5]), (('r/-33.4/-70.6/50', 0), [3]), (('a/45/-10/35/5', 0), [8]), (('m/5', 0), [1]),
    (('d/CE2DIG', 0), [3]), (('d/WIDE2-1', 0), []), (('e/CE2GATE', 0), [3]), (('u/APMI*', 0), [8]), (('g/CE3YY*', 0), [4]),
])
assert ver('p/CE2XX-', 0, '', h.estaciones, 'estaciones') == [3]
assert sorted(ver('-t/w', 100, '', h.estaciones, 'estaciones')) == [1, 5]
for malo in ('x/1', 'p/', 'hola', '-', 'r/1/2', 't/z', "b/A'B", 'p/CE ' * 13, 'b/' + 'A/' * 120):
    try:
        ver(malo)
    except ValueError:
        continue
    raise AssertionError(malo)
try:
    ver('-t/w', 0)
    raise AssertionError('radio 0 sin filtro que sume')
except ValueError:
    pass
print('Todo bien')
