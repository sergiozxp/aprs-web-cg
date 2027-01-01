// node pruebas/protocolo.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const lee = f => fs.readFileSync(path.join(__dirname, '../aprsweb', f), 'utf8');
const { APRS, AX25, LectorKiss, Baliza } = new Function(lee('aprs.js') + lee('ax25.js') + lee('baliza.js') + ';return { APRS, AX25, LectorKiss, Baliza }')();
const cerca = (a, b, d = 2e-4) => assert(Math.abs(a - b) < d, `${a} no es ${b}`);

// Posiciones; coordenadas de referencia obtenidas con aprslib
for (const [l, lat, lon, sim, com] of [
  ['PY4EI-12>APDR16,TCPIP*:=2222.12S/04556.00W>046/059/A=002999 ALAN / TRACKER', -22.36867, -45.93333, '/>', 'ALAN / TRACKER'],
  ['CR7BQX-7>APRDF3,WIDE1-1:=/:/{kLAP=[  C/A=000236DM32UV - TESTE', 40.21744, -8.45566, '/[', 'DM32UV - TESTE'],
  ['HP1MRA-9>P8UX0Y,WIDE2-2:`k<0l"\x1fk/`"4>}145.175MHz SIST_%', 8.96817, -79.53667, '/k', '145.175MHz SIST'],
  ['HP1MRA-9>P8UX0Y,WIDE2-2:`k<0l"\x1fk/`"4>}sergio movil yaesu ft5d_3\r\0', 8.96817, -79.53667, '/k', 'sergio movil yaesu ft5d'],
  ['SRC>APRS:;LEADER   *092345z4903.50N/07201.75W>088/036Obj', 49.05833, -72.02917, '/>', 'Obj'],
  ['SRC>APRS:)AID #2!4903.50N/07201.75WA', 49.05833, -72.02917, '/A', '']
]) { const p = APRS.leer(l); cerca(p.lat, lat); cerca(p.lon, lon); assert.equal(p.simbolo, sim); assert.equal(p.comentario, com); }

// Mensajes, ACK y passcode
let m = APRS.leer('A1B>B,C:}W1AW>APRS,TCPIP,A*::XQ2CG-7  :hola{12');
assert.deepEqual([m.de, m.para, m.texto, m.num], ['W1AW', 'XQ2CG-7', 'hola', '12']);
assert.equal(APRS.leer('A1B>B::XQ2CG-7  :ack12').clase, 'ack');
assert.equal(APRS.clave('N0CALL'), 13023);
assert.deepEqual([0, 1, 2, 3, 4].map(APRS.espera).slice(1), [30000, 60000, 120000, 240000]);

// Ida y vuelta de posición, también con precisión reducida
for (const [amb, d] of [[0, 1e-4], [1, 1e-3], [2, 1e-2]]) { const p = APRS.leer(APRS.posicion('A1B', '', -29.958667, -71.229667, '/-', 'x', amb)); cerca(p.lat, -29.958667, d); cerca(p.lon, -71.229667, d); }

// Filtro de paquetes: lo mismo que acepta y rechaza hub_api.py
for (const x of ['', '-t/w', 'p/CE/CA -t/wm', 'b/ce2xx*', 'r/-33.4/-70.6/50', 'a/45/-10/35/5', 'm/5', 'o/146.610', 'd/CE2DIG', 'e/X', 'u/APMI*', 'g/CE3YY*']) assert.equal(APRS.filtro(x), '', x);
for (const x of ['x/1', 'p/', 'hola', '-', 'r/1/2', 't/z', "b/A'B", 'p/CE '.repeat(13), 'b/' + 'A/'.repeat(120)]) assert.notEqual(APRS.filtro(x), '', x);

// AX.25 y KISS en trozos, con ruido y bytes de escape
const L = ['XQ2CG-1>APZWCG,WIDE1-1,WIDE2-1:=2957.52S/07113.78W-APRS Web CG', 'XQ2CG>APZWCG::XQ2CG-7  :Hola ñandú{12', 'CE2ABC-15>APRS,CE2XYZ-3*,WIDE2-1::XQ2CG-1  :ack12'], v = [];
const k = new LectorKiss(l => v.push(l)); k.bytes([1, 2, 3]);
for (const l of L) { const b = AX25.kiss(AX25.armar(l)); for (let i = 0; i < b.length; i += 5) k.bytes(b.slice(i, i + 5)); }
assert.deepEqual(v, L);
assert.deepEqual([...AX25.kiss([0xC0, 0xDB])], [0xC0, 0, 0xDB, 0xDC, 0xDB, 0xDD, 0xC0]);
assert.throws(() => AX25.armar('DEMASIADO>APRS:x'));

// SmartBeaconing con los valores iniciales de APRSdroid
const c = { sbRapida: 100, sbRitmoRapido: 60, sbLenta: 5, sbRitmoLento: 1200, sbTiempoGiro: 15, sbGiroMin: 10, sbPendiente: 240 };
assert.deepEqual([0, 5, 100, 130].map(x => Baliza.ritmo(x / 3.6, c)), [1200, 1200, 60, 60]);
const p0 = { lat: -30, lon: -71, vel: 16, rumbo: 0, ts: 0 };
assert(!Baliza.toca('smart', { ...p0, ts: 20000 }, p0, c)); assert(Baliza.toca('smart', { ...p0, rumbo: 90, ts: 20000 }, p0, c));
console.log('Todo bien');
