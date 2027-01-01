// Pantallas y servicio. Equivale a AprsService, MessageService y las Activity de APRSdroid.
// (C) 2009-2025 Georg Lukas DO1GL; adaptación web 2026. GPL v2 o posterior.
{
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const MIN = 60000;
// Datos reales solo en el servidor propio; en cualquier otro lugar, la demostración
const DEMO = !/(^|\.)charlygolf\.com$|^localhost$/.test(location.hostname);
const SOLO_RX = 'Para transmitir, completa tu indicativo y tu contraseña de APRS-IS en Preferencias.';
const RADIO = () => !DEMO && pref.proto === 'kiss';
const queFalta = () => RADIO() ? 'Primero escribe tu indicativo en Preferencias.' : SOLO_RX;

/* ---------- Preferencias ---------- */
const BASE = { indicativo: DEMO ? 'XQ2CG' : '', ssid: '10', simbolo: '/-', comentario: 'APRS Web CG', frecuencia: '',
  proto: 'aprsis', servidor: 'soam.aprs2.net:14580', radio: '300', filtro: '', ruta: 'WIDE1-1,WIDE2-1', baudios: '115200', puerto: null, registroCon: true,
  fuente: 'manual', lat: '-29.953', lon: '-71.339', posOk: false, auto: false, intervalo: '10', distancia: '0', ambiguedad: '0', envVel: true, envAlt: true, pantalla: true,
  sbRapida: '100', sbRitmoRapido: '60', sbLenta: '5', sbRitmoLento: '1200', sbTiempoGiro: '15', sbGiroMin: '10', sbPendiente: '240', edad: '120', objetos: true, sonido: true, notifica: false };
let pref = { ...BASE }, clave = '', primera = !DEMO;
try { const g = localStorage.getItem('aprsweb'); if (g) { const o = JSON.parse(g); if (o.puerto === undefined) delete o.ruta; Object.assign(pref, o); primera = false; } if (!DEMO) clave = localStorage.getItem('aprsweb-clave') || ''; } catch {}
const guardarClave = v => { clave = v; try { v ? localStorage.setItem('aprsweb-clave', v) : localStorage.removeItem('aprsweb-clave'); } catch {} };
const puedeTx = () => DEMO || !!(pref.indicativo && (clave || RADIO()));
const guardar = () => { try { localStorage.setItem('aprsweb', JSON.stringify(pref)); } catch {} };
const yo = () => pref.indicativo && pref.indicativo + (pref.ssid ? '-' + pref.ssid : '');

const definida = () => DEMO || pref.posOk || pref.lat !== BASE.lat || pref.lon !== BASE.lon;
let gps = null; // última posición del GPS
const miLat = () => gps ? gps.lat : +pref.lat, miLon = () => gps ? gps.lon : +pref.lon;

/* ---------- Datos (mismas tablas que StorageDatabase) ---------- */
const est = new Map(), hist = new Map(); let posts = [], msgs = [], leidos = {}, num = DEMO ? 1 : 1 + Math.floor(Math.random() * 9000);
if (!DEMO) try { const g = JSON.parse(localStorage.getItem('aprsweb-msgs') || '{}'); msgs = g.msgs || []; num = g.num || num; for (const m of msgs) if (m.tipo === 2 && Date.now() - m.ts > 60 * MIN) m.tipo = 5; leidos = g.leidos || {}; } catch {}
const guardarMsgs = () => { if (!DEMO) try { localStorage.setItem('aprsweb-msgs', JSON.stringify({ msgs: msgs.slice(-300), leidos, num })); } catch {} };
const T = { ENVIADO: 0, INFO: 1, ERROR: 2, RECIBIDO: 3 };
const COLOR = ['#30b030', '#c0c080', '#ffb0b0', '#8080b0'];
const M = { ENTRA: 1, NUEVO: 2, ACK: 3, RECHAZO: 4, ABORTADO: 5 };
const MCOLOR = [0, '#8080b0', '#80a080', '#30b030', '#b03030', '#a08080'];

function anotar(tipo, estado, texto, ts = Date.now()) {
  posts.push({ ts, tipo, estado, texto }); if (posts.length > 1000) posts.shift();
  if (tipo === T.ENVIADO || tipo === T.RECIBIDO) procesar(texto, ts, tipo);
  pintar();
}
function procesar(linea, ts, tipo, x) {
  let p = APRS.leer(linea); if (!p) return;
  if (tipo === T.RECIBIDO && enlace?.radio && p.de === yo()) { const d = /([^,]+)\*/.exec(p.ruta); if (d) toast('Repetido por ' + d[1]); return; }
  if (p.tipo === 'otro' && !p.objeto && x?.lat != null && x.sim?.length === 2) p = { ...p, tipo: 'posicion', lat: x.lat, lon: x.lon, simbolo: x.sim, comentario: '' };
  if (p.tipo === 'posicion') {
    const c = p.objeto || p.de, a = est.get(c);
    if (a && a.ts > ts) return;
    if (p.objeto && !p.vivo) { est.delete(c); return; }
    const pista = a ? a.pista : [], u = pista[pista.length - 1];
    if (!u || u[0] !== p.lat || u[1] !== p.lon) pista.push([p.lat, p.lon]);
    est.set(c, { ...p, call: c, ts, pista: pista.slice(-200) });
  } else if (p.tipo === 'mensaje' && tipo === T.RECIBIDO) mensaje(p, ts);
}
const acks = new Map();
function mensaje(p, ts) {
  if (!pref.indicativo) return;
  const mio = p.para.toUpperCase() === yo();
  if (p.clase !== 'msg') {
    const m = mio && msgs.find(m => m.call === p.de && m.num === p.num && m.tipo === M.NUEVO);
    if (m) { m.tipo = p.clase === 'ack' ? M.ACK : M.RECHAZO; guardarMsgs(); }
    return;
  }
  if (!mio && (p.para.split('-')[0].toUpperCase() !== pref.indicativo || p.de === yo())) return;
  if (!msgs.some(m => m.tipo === M.ENTRA && m.call === p.de && m.num === p.num && m.texto === p.texto && ts - m.ts < 30 * MIN)) {
    msgs.push({ ts, call: p.de, num: p.num, tipo: M.ENTRA, texto: p.texto });
    if (vista.n === 'chat' && vista.a === p.de && !document.hidden) leidos[p.de] = ts; else if (listo || enlace?.radio) toast('Mensaje de ' + p.de);
    if (listo || enlace?.radio) avisar(p.de, p.texto);
    contar();
  }
  guardarMsgs();
  if (!mio || !p.num || !enlace?.transmite) return;
  const k = p.de + p.num; if (enlace.radio && Date.now() - (acks.get(k) || 0) < 15000) return; // copias del mismo envío por varios digipeaters
  acks.set(k, Date.now()); enviar(APRS.mensaje(yo(), pref.ruta, p.de, 'ack' + p.num)); // siempre ACK, también a repetidos
}

/* ---------- Avisos de mensajes ---------- */
let audio = null;
// El navegador solo deja sonar después de un clic o una tecla en la página
const despertar = () => { try { audio ||= new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch {} };
for (const x of ['pointerdown', 'keydown']) addEventListener(x, () => { if (pref.sonido) despertar(); }, true);
function sonar() {
  if (!audio || audio.state !== 'running') return;
  [[880, 0], [1175, .16]].forEach(([f, d]) => { const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + d;
    o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.25, t + .015); g.gain.exponentialRampToValueAtTime(.001, t + .3); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .32); });
}
const puedeNotificar = () => 'Notification' in window && Notification.permission === 'granted';
function notificar(t, cuerpo, tag, alTocar) {
  const n = new Notification(t, { body: cuerpo, tag, renotify: true, silent: pref.sonido }); // el sonido lo pone la página
  n.onclick = () => { window.focus(); alTocar?.(); n.close(); };
}
let vAviso = 0;
function avisar(de, texto) { // varios mensajes juntos suenan una vez
  if (pref.sonido && Date.now() - vAviso > 1500) { vAviso = Date.now(); sonar(); }
  if (pref.notifica && puedeNotificar() && !document.hasFocus()) try { notificar('Mensaje de ' + de, texto, 'aprs-' + de, () => ir('chat-' + encodeURIComponent(de))); } catch {}
}
async function pedirAvisos() {
  const no = t => { toast(t); pref.notifica = false; guardar(); pintar(); };
  if (!('Notification' in window)) return no('Este navegador no muestra notificaciones');
  if (await Notification.requestPermission() !== 'granted') return no('El navegador tiene bloqueadas las notificaciones de este sitio');
  try { notificar('APRS Web CG', 'Así se verán tus mensajes nuevos.', 'aprs-prueba'); } catch { return no('Este navegador no muestra notificaciones'); } // Chrome en Android
  pref.notifica = true; guardar(); pintar();
}
const contar = () => { const n = new Set(msgs.filter(m => noLeidos(m.call)).map(m => m.call)).size; $('nuevos').hidden = !n; $('nuevos').textContent = n; document.title = (n ? `(${n}) ` : '') + 'APRS Web CG'; };
addEventListener('focus', () => pintar());

/* ---------- Servicio ---------- */
// La recepción parte sola. El seguimiento (transmitir, recibir en tu indicativo y dar ACK) solo con el botón, como en APRSdroid.
let enlace = null, listo = false, sigue = false, falloTx = '';
function recibir() {
  enlace = DEMO ? new EnlaceDemo(pref) : RADIO() ? new EnlaceKiss(pref) : new EnlaceServidor({ ...pref });
  enlace.alPuerto = d => { pref.puerto = d; guardar(); };
  enlace.alTx = (t, malo) => { anotar(malo ? T.ERROR : T.INFO, '', t); if (malo) toast(t); if (enlace?.transmite) { falloTx = ''; pendientes(); } estado(); };
  enlace.alFin = t => { falloTx = t; sigue = false; gpsFin(); anotar(T.ERROR, '', t); toast(t); pintar(); };
  enlace.alEstacion = x => { procesar(x.l, Date.parse(x.t), T.INFO, x); pintar(); };
  enlace.alPaquete = x => {
    if (enlace.transmite) { const p = APRS.leer(x.l); if (p?.tipo === 'mensaje' && p.para.toUpperCase() === yo()) return; } // ya llega por la conexión propia
    const ts = Date.parse(x.t); posts.push({ ts, tipo: T.RECIBIDO, estado: 'recibido', texto: x.l }); if (posts.length > 1000) posts.shift();
    procesar(x.l, ts, T.RECIBIDO, x); pintar();
  };
  enlace.alRecibir = l => anotar(T.RECIBIDO, enlace.radio ? 'recibido por radio' : 'recibido', l);
  enlace.alEstado = (ok, t) => { listo = ok; if (pref.registroCon) anotar(T.INFO, '', t); estado(); };
  enlace.conectar(); pintar();
}
function iniciar() {
  if (!puedeTx()) { ir('preferencias'); return toast(queFalta()); }
  if (pref.fuente === 'manual' && pref.auto && !definida()) return pedirPosicion();
  if (RADIO() && !EnlaceKiss.hay()) return toast('Este navegador no abre puertos serie. Usa Chrome o Edge.');
  sigue = true; falloTx = ''; ultima = null; pausa = 0; if (!unica) gpsInicio(); enlace.iniciarTx(DEMO ? '' : clave); pintar();
}
function detener() { sigue = false; gpsFin(); enlace.pararTx(); anotar(T.INFO, '', enlace.radio ? 'Radio desconectada.' : 'Seguimiento detenido. Sigue la recepción.'); pintar(); }
async function enviar(l) {
  try { anotar(T.ENVIADO, DEMO ? 'Simulado OK' : enlace.radio ? 'Entregado al TNC' : 'APRS-IS OK', await enlace.enviar(l)); return true; }
  catch (e) { anotar(T.ERROR, 'No enviado', e.message); toast(e.message); return false; }
}
/* ---------- Posición: manual, GPS periódico y SmartBeaconing ---------- */
let vigia = null, ultima = null, pausa = 0, falloGps = '', enviando = false, bloqueo = null;
function pedirPosicion() { ir('preferencias'); toast('Primero define tu posición'); setTimeout(() => $('vista').querySelector('[data-ac=elegir]')?.scrollIntoView({ block: 'center' }), 150); }
const conGps = () => pref.fuente !== 'manual';
const leerGps = p => ({ lat: p.coords.latitude, lon: p.coords.longitude, vel: p.coords.speed, rumbo: Number.isFinite(p.coords.heading) ? p.coords.heading : null, alt: p.coords.altitude, prec: p.coords.accuracy, ts: Date.now() });
const errorGps = e => e.code === 1 ? 'El navegador no tiene permiso para usar tu ubicación.' : 'Esperando señal del GPS…';
function gpsInicio() {
  gpsFin(); if (!conGps()) return;
  if (!navigator.geolocation) { falloGps = 'Este navegador no entrega la ubicación.'; return; }
  falloGps = 'Esperando señal del GPS…';
  vigia = navigator.geolocation.watchPosition(p => gpsLlega(leerGps(p)), e => { if (falloGps !== errorGps(e)) { falloGps = errorGps(e); if (e.code === 1) anotar(T.ERROR, 'GPS', falloGps); estado(); } }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
  pantallaActiva();
}
function gpsFin() { if (vigia != null) navigator.geolocation.clearWatch(vigia); vigia = null; falloGps = ''; bloqueo?.release().catch(() => {}); bloqueo = null; }
async function pantallaActiva() { if (sigue && conGps() && pref.pantalla && !document.hidden && !bloqueo) try { const b = await navigator.wakeLock.request('screen'); if (!sigue) return b.release(); bloqueo = b; b.addEventListener('release', () => { if (bloqueo === b) bloqueo = null; }); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden) pantallaActiva(); });
function gpsLlega(n) {
  if (n.prec > 200) { falloGps = `GPS poco preciso (±${Math.round(n.prec)} m). No se envía hasta mejorar.`; return estado(); }
  const antes = gps; gps = Baliza.completar(n, gps); falloGps = '';
  enlace?.mover?.(gps.lat, gps.lon); punto(); revisarBaliza();
  if (!antes || Baliza.metros(antes, gps) > 50) pintar(); else estado();
}
// Se llama con cada lectura del GPS y una vez por segundo
function revisarBaliza() {
  if (!sigue || unica || !enlace?.transmite || enviando || Date.now() < pausa || (conGps() ? !gps || falloGps : !pref.auto)) return;
  const n = { ...(conGps() ? gps : { lat: +pref.lat, lon: +pref.lon, vel: 0, rumbo: null }) };
  if (Date.now() - (n.ts || 0) > 10000) { n.vel = 0; n.rumbo = null; } n.ts = Date.now();
  if (Baliza.toca(pref.fuente, n, ultima, pref)) mandar(n);
}
async function mandar(n) {
  enviando = true;
  const kt = Math.round((n.vel || 0) * 1.94384), v = conGps() && pref.envVel && n.rumbo != null && kt > 0 ? String(Math.round(n.rumbo) || 360).padStart(3, '0') + '/' + String(kt).padStart(3, '0') : '';
  const f = pref.frecuencia ? (v ? '/' : '') + (+pref.frecuencia).toFixed(3).padStart(7, '0') + 'MHz' : '';
  const a = conGps() && pref.envAlt && n.alt != null && n.alt > -100 ? '/A=' + String(Math.max(0, Math.round(n.alt * 3.28084))).padStart(6, '0') : '';
  const com = v + f + a + ((v || f || a) && pref.comentario ? ' ' : '') + pref.comentario;
  const ok = await enviar(APRS.posicion(yo(), pref.ruta, n.lat, n.lon, pref.simbolo, com, +pref.ambiguedad));
  if (ok) ultima = n; else pausa = Date.now() + 20000;
  enviando = false; return ok;
}
async function baliza() {
  if (!puedeTx()) { ir('preferencias'); return toast(queFalta()); }
  if (!conGps() && !definida()) return pedirPosicion();
  if (conGps() && (!gps || Date.now() - gps.ts > 30000)) {
    toast('Buscando tu ubicación…');
    try { const n = leerGps(await new Promise((s, e) => navigator.geolocation.getCurrentPosition(s, e, { enableHighAccuracy: true, timeout: 25000, maximumAge: 5000 }))); if (n.prec > 200) return toast(`Ubicación poco precisa (±${Math.round(n.prec)} m). No se envió.`); gps = Baliza.completar(n, null); punto(); }
    catch (e) { return toast(errorGps(e) === 'Esperando señal del GPS…' ? 'No hay señal del GPS' : errorGps(e)); }
  }
  if (!enlace.transmite) return iniciarY(baliza);
  if (enviando) return;
  if (await mandar({ ...(conGps() ? gps : { lat: +pref.lat, lon: +pref.lon, vel: 0, rumbo: null }), ts: Date.now() })) toast(DEMO ? 'Posición enviada (simulado)' : enlace.radio ? 'Posición entregada al TNC' : 'Posición enviada');
}
// Con el seguimiento detenido: conecta, envía una vez y se desconecta
let unica = false;
let espera = 0;
function iniciarY(f) {
  if (espera) return; const solo = !sigue; if (solo) { unica = true; iniciar(); } let n = 0;
  toast('Conectando para enviar…');
  espera = setInterval(async () => {
    if (sigue && !enlace.transmite && ++n < (enlace.radio ? 600 : 200)) return;
    clearInterval(espera);
    if (enlace.transmite) { await f(); if (enlace.radio) await new Promise(r => setTimeout(r, 2500)); } else if (sigue) toast('No se pudo conectar. Revisa el Registro.');
    espera = 0; unica = false; if (solo && sigue) detener();
  }, 100);
}
function pendientes() {
  if (!enlace?.transmite) return; const ahora = Date.now(); let c = false;
  for (const m of msgs) if (m.tipo === M.NUEVO && !m.va && ahora >= (m.pausa || 0) && (!m.int || ahora >= m.ts + APRS.espera(m.int))) {
    c = true;
    if (m.int >= APRS.INTENTOS) { m.tipo = M.ABORTADO; continue; }
    m.va = true;
    enviar(APRS.mensaje(yo(), pref.ruta, m.call, m.texto, m.num)).then(ok => { delete m.va; if (ok) { m.int++; m.ts = Date.now(); } else m.pausa = Date.now() + 20000; guardarMsgs(); pintar(); });
  }
  if (c) { guardarMsgs(); pintar(); }
}
setInterval(() => { pendientes(); revisarBaliza(); }, 1000);
setInterval(() => pintar(), 30000);

/* ---------- Utilidades de pantalla ---------- */
let tt; const toast = t => { $('toast').textContent = t; $('toast').className = 'on'; clearTimeout(tt); tt = setTimeout(() => $('toast').className = '', 2600); };
const hace = ts => { const m = Math.floor((Date.now() - ts) / MIN); return m < 1 ? 'hace un momento' : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.floor(m / 60)} h` : `hace ${Math.floor(m / 1440)} d`; };
const hora = ts => new Date(ts).toLocaleTimeString('es-CL', { hour12: false });
const edadColor = ts => { const f = Math.min(1, (Date.now() - ts) / (30 * MIN)); return `rgb(${[[255, 128], [255, 128], [232, 80]].map(([a, b]) => Math.round(a - (a - b) * f))})`; };
const PUNTOS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const celda = (i, pag) => `${i % 16 / 15 * 100}% ${(Math.floor(i / 16) + pag * 6) / 17 * 100}%`;
function simbolo(s) { // SymbolView.scala: 3 páginas de 16x6 en allicons.png
  const alt = s[0] !== '/', sup = alt && s[0] !== '\\', i = s.charCodeAt(1) - 33;
  const b = '<i class="sym" style="background-position:' + celda(i, alt ? 1 : 0) + '">';
  return b + (sup ? '<i class="sym" style="width:100%;height:100%;background-position:' + celda(s.charCodeAt(0) - 33, 2) + '"></i>' : '') + '</i>';
}
const orden = () => [...est.values()].filter(e => (Date.now() - e.ts < pref.edad * MIN || e.call === yo()) && (pref.objetos || !e.objeto))
  .map(e => ({ ...e, d: APRS.distancia(miLat(), miLon(), e.lat, e.lon) })).sort((a, b) => a.d[0] - b.d[0]);
const filaEst = (e, marca) => `<div class="fila ${e.call === yo() ? 'mia' : e.call === marca ? 'obj' : ''}" data-call="${esc(e.call)}"><button class="cuerpo" data-k="e:${esc(e.call)}"><span class="cab" style="color:${edadColor(e.ts)}">${simbolo(e.simbolo)}<span class="call">${esc(e.call)}</span><span class="dist">${e.d[0].toFixed(1).replace('.', ',')} km ${PUNTOS[Math.floor((e.d[1] + 22.5) % 360 / 45)]}<br>${hace(e.ts)}</span>${e.qrg ? `<span class="qrg">${esc(e.qrg)}</span>` : ''}</span><span class="com">${esc(e.comentario)}</span></button><button class="mas" data-k="m:${esc(e.call)}" aria-label="Opciones de ${esc(e.call)}">⋮</button></div>`;
const filaPost = p => `<div class="post"><div class="h">${hora(p.ts)}<b>${esc(p.estado)}</b></div><pre class="${p.tipo === 1 || p.tipo === 2 ? 'i' : ''}" style="color:${COLOR[p.tipo]}">${esc(p.texto)}</pre></div>`;
const noLeidos = c => msgs.filter(m => m.tipo === M.ENTRA && m.call === c && m.ts > (leidos[c] || 0)).length;

/* ---------- Pantallas ---------- */
const V = {
  hub: { t: 'Hub', html: () => orden().slice(0, 300).map(e => filaEst(e)).join('') || `<p class="vacio">${enlace?.radio ? (sigue ? 'Escuchando. Aquí aparecerán las estaciones que reciba tu radio.' : 'Pulsa Iniciar el seguimiento para conectar tu radio.') : enlace && !listo ? 'Cargando estaciones…' : 'No hay estaciones en este período. Revisa el radio y el filtro en Preferencias.'}</p>`, pie: botones },
  registro: { t: 'Registro', html: () => posts.slice().sort((a, b) => b.ts - a.ts).slice(0, 300).map(filaPost).join('') || '<p class="vacio">Todavía no has recibido ni enviado ningún paquete.</p>', pie: botones },
  mensajes: { t: 'Mensajes', html() {
    const u = new Map(); msgs.slice().sort((a, b) => a.ts - b.ts).forEach(m => u.set(m.call, m));
    return [...u.values()].sort((a, b) => b.ts - a.ts).map(m => `<button class="conv ${noLeidos(m.call) ? 'n' : ''}" data-ir="chat-${esc(m.call)}" data-k="c:${esc(m.call)}"><span class="c">${esc(m.call)}</span><span class="m">${hace(m.ts)}<span style="color:${MCOLOR[m.tipo]}">${esc(m.texto)}</span></span></button>`).join('') || `<p class="vacio">${DEMO ? 'No hay conversaciones guardadas' : pref.indicativo ? 'Aquí aparecerán los mensajes para ' + esc(pref.indicativo) + ' que lleguen con esta página abierta.' : queFalta()}</p>`;
  }, pie: () => '<button data-ac="nuevo">Enviar un mensaje a…</button>' },
  chat: { t: a => 'Mensajes: ' + a, sub: 'mensajes', html: a => msgs.map((m, i) => [m, i]).filter(([m]) => m.call === a).map(([m, i]) => {
    const q = m.tipo === M.ENTRA ? a : yo() + ({ [M.NUEVO]: ` ${m.int}/${APRS.INTENTOS}`, [M.RECHAZO]: ' rechazado', [M.ABORTADO]: ' abortado' }[m.tipo] || '');
    return `<button class="post" data-msg="${i}" data-k="g:${i}"><div class="h">${hora(m.ts)}<b style="color:${MCOLOR[m.tipo]}">${esc(q)}</b></div><pre style="color:${MCOLOR[m.tipo]}">${esc(m.texto)}</pre></button>`; }).join('') || `<p class="vacio">Sin mensajes con esta estación.${puedeTx() ? '' : ' ' + queFalta()}</p>`, pie: () => '' },
  estacion: { t: a => a, sub: 'hub', html(a) {
    const b = a.split('-')[0], todos = [...est.values()].filter(e => e.call === a || e.call.split('-')[0] === b).map(e => ({ ...e, d: APRS.distancia(miLat(), miLon(), e.lat, e.lon) }));
    return '<h2>SSIDs de estación</h2>' + todos.map(e => filaEst(e, a)).join('') + '<h2>Historia de estación</h2>' + historia(a).concat(posts.filter(p => p.ts > (hist.get(a)?.[0]?.ts || 0))).filter(p => p.texto.startsWith(a + '>') || p.texto.includes(';' + a.padEnd(9))).sort((x, y) => y.ts - x.ts).map(filaPost).join('');
  }, pie: a => `<button data-ac="ver" data-a="${esc(a)}">Mapa</button><a href="https://aprs.fi/${encodeURIComponent(a)}" target="_blank" rel="noopener">aprs.fi</a><a href="https://www.qrz.com/db/${encodeURIComponent(a.split('-')[0])}" target="_blank" rel="noopener">QRZ.com</a>` },
  preferencias: { t: 'Preferencias', sub: 'hub', html: prefs, pie: () => '' }
};
// Últimas 24 h de una estación, pedidas al abrir su ficha
const historia = a => hist.get(a) || [];
function pedirHistoria(a) {
  if (DEMO || !enlace?.historia || est.get(a)?.objeto) return;
  enlace.historia(a).then(l => {
    hist.set(a, l.map(x => ({ ts: Date.parse(x.t), tipo: T.RECIBIDO, estado: 'recibido', texto: x.l })));
    const e = est.get(a); if (e) { const v = []; l.slice().reverse().forEach(x => { const u = v[v.length - 1]; if (x.lat != null && !(u && Math.abs(u[0] - x.lat) < 1e-4 && Math.abs(u[1] - x.lon) < 1e-4)) v.push([x.lat, x.lon]); }); if (v.length) e.pista = v; }
    pintar();
  }).catch(() => toast('No se pudo cargar la historia'));
}
function botones() { return `<button data-ac="baliza" data-k="b1">Enviar posición</button><button data-ac="servicio" data-k="b2">${sigue ? 'Detener' : 'Iniciar'} el seguimiento</button>`; }
let vista = { n: 'hub', a: '' };
const ancho = matchMedia('(min-width:900px)');
function ruta() {
  let [, n, a] = /^#?([a-z]*)-?(.*)$/.exec(location.hash) || [], mapa = n === 'mapa';
  try { a = decodeURIComponent(a || ''); } catch { a = ''; }
  if (!V[n] || ((n === 'chat' || n === 'estacion') && !a)) n = 'hub';
  if (!mapa) document.body.classList.remove('elige');
  vista = { n, a }; document.body.classList.toggle('vmapa', mapa); document.body.classList.toggle('sub', !!V[n].sub && !mapa);
  const v = V[n];
  document.querySelector('h1').textContent = mapa && !ancho.matches ? 'Mapa' : typeof v.t === 'function' ? v.t(a) : v.t;
  $('atras').hidden = !v.sub || mapa; $('escribir').hidden = n !== 'chat';
  document.querySelectorAll('nav a').forEach(e => e.hash === '#' + (mapa ? 'mapa' : v.sub || n) ? e.setAttribute('aria-current', 'page') : e.removeAttribute('aria-current'));
  $('vista').scrollTop = 0; pintar(true); if (n === 'estacion') pedirHistoria(a);
  if (n === 'chat') $('vista').scrollTop = 1e6;
  requestAnimationFrame(() => mapaL.invalidateSize());
}
const ir = h => { location.hash = h; };
let apretado = false, falta = false;
addEventListener('pointerdown', () => apretado = true, true);
for (const x of ['pointerup', 'pointercancel']) addEventListener(x, () => setTimeout(() => { apretado = false; if (falta) pintar(); }, 60), true);
let marco = 0;
function pintar(ya) { if (ya === true) return dibujar(); if (apretado) { falta = true; return; } if (!marco) marco = requestAnimationFrame(() => { marco = 0; apretado ? falta = true : dibujar(); }); }
function dibujar() {
  falta = false; const c = $('vista'), v = V[vista.n], k = document.activeElement?.dataset?.k, abajo = c.scrollHeight - c.scrollTop - c.clientHeight < 40;
  if (vista.n === 'chat' && noLeidos(vista.a)) { leidos[vista.a] = Date.now(); guardarMsgs(); }
  c.innerHTML = v.html(vista.a); $('pie').innerHTML = v.pie(vista.a);
  if (vista.n === 'chat' && abajo) c.scrollTop = 1e6;
  if (k) [...document.querySelectorAll('[data-k]')].find(e => e.dataset.k === k)?.focus({ preventScroll: true });
  contar(); estado(); dibujarMapa();
}
function estado() { const e = $('estado');
  if (!DEMO) { const a = $('aviso'); a.textContent = !puedeTx() ? (RADIO() ? queFalta() : 'Solo recepción. Para transmitir, completa Preferencias.') : falloTx ? 'Sin transmisión: ' + falloTx : sigue && conGps() ? falloGps : ''; a.hidden = !a.textContent; }
  e.textContent = (yo() || 'Sin indicativo') + (enlace?.radio ? (!sigue ? ' · radio detenida' : enlace.transmite ? ' · en seguimiento por radio' : ' · conectando la radio…') : enlace?.ok === false ? ' · sin conexión, reintentando' : !listo ? ' · conectando…' : !sigue ? ' · recibiendo' : enlace.transmite ? ' · en seguimiento' + (vigia != null && gps && !falloGps ? ` · GPS ±${Math.round(gps.prec)} m` : pref.auto && !conGps() ? ' · baliza automática' : '') : ' · iniciando…');
  e.className = sigue && enlace.transmite ? 'on' : ''; }

/* ---------- Mapa ---------- */
const mapaL = L.map('mapa', { zoomControl: false, zoomSnap: .5 }).setView([+pref.lat, +pref.lon], DEMO ? 9.5 : 8);
L.control.zoom({ position: 'bottomright' }).addTo(mapaL);
mapaL.createPane('fondo').style.zIndex = 150; // debajo de las teselas
L.polygon(TIERRA.map(p => [p]), { stroke: true, color: '#8a9a86', weight: 1, fillColor: '#dfe3d6', fillOpacity: 1, interactive: false, pane: 'fondo' }).addTo(mapaL);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(mapaL);
const lejos = () => $('mapa').classList.toggle('lejos', !DEMO && mapaL.getZoom() < 8); mapaL.on('zoomend', lejos); lejos();
const capa = L.layerGroup().addTo(mapaL), pistas = L.layerGroup().addTo(mapaL), marcas = new Map(); let sel = '';
let marcaGps = null;
function punto() { if (!gps) return; if (!marcaGps) marcaGps = L.circleMarker([gps.lat, gps.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#1565c0', fillOpacity: 1, interactive: false }).addTo(mapaL); else marcaGps.setLatLng([gps.lat, gps.lon]); }
// Elegir en el mapa: la cruz del centro marca la posición, como en APRSdroid
function elegirEnMapa() {
  ir('mapa'); document.body.classList.add('elige');
  setTimeout(() => { mapaL.closePopup(); mapaL.invalidateSize(); mapaL.setView([+pref.lat, +pref.lon], definida() ? 15 : 11); muestraCentro(); }, 80);
}
function muestraCentro() { const c = mapaL.getCenter().wrap(); $('centro').textContent = c.lat.toFixed(5) + ', ' + c.lng.toFixed(5); return c; }
mapaL.on('move', () => { if (document.body.classList.contains('elige')) muestraCentro(); });
$('eligeOk').onclick = () => { const c = muestraCentro(); finElige(); fijar(c.lat, c.lng); };
$('eligeNo').onclick = () => finElige();
function finElige() { document.body.classList.remove('elige'); ir('preferencias'); }
function fijar(lat, lon) { pref.lat = lat.toFixed(5); pref.lon = lon.toFixed(5); pref.posOk = true; guardar(); reconectar(); pintar(); toast('Posición guardada'); }
function dibujarMapa() {
  const l = orden(), vistos = new Set(l.map(e => e.call));
  for (const [c, m] of marcas) if (!vistos.has(c)) { capa.removeLayer(m); marcas.delete(c); }
  pistas.clearLayers();
  for (const e of l) {
    if (e.pista.length > 1) L.polyline(e.pista, { color: '#1565c0', weight: 3, opacity: .8, interactive: false }).addTo(pistas);
    const f = e.simbolo + (sel === e.call); let m = marcas.get(e.call);
    if (!m) { m = L.marker([e.lat, e.lon], { title: e.call }).on('click', () => { sel = e.call; globo(e.call); dibujarMapa(); }); marcas.set(e.call, m); }
    m.setLatLng([e.lat, e.lon]);
    if (m.f !== f) { m.f = f; m.setIcon(L.divIcon({ className: 'est' + (sel === e.call ? ' sel' : ''), iconSize: [0, 0], html: simbolo(e.simbolo) + `<span>${esc(e.call)}</span>` })); }
    if (!capa.hasLayer(m)) capa.addLayer(m);
  }
}
function globo(c) {
  const e = est.get(c); if (!e) return;
  const d = document.createElement('div');
  d.innerHTML = `<b>${esc(c)}</b> · ${hace(e.ts)}<br>${esc(e.comentario)}${(e.vel ? `<br>${e.vel} km/h, rumbo ${e.rumbo}°` : '') + (e.alt ? `<br>Altitud ${e.alt} m` : '')}<br><button>Información</button>${e.objeto ? '' : '<button>Mensaje</button>'}`;
  const b = d.querySelectorAll('button'); b[0].onclick = () => ir('estacion-' + encodeURIComponent(c)); if (b[1]) b[1].onclick = () => ir('chat-' + encodeURIComponent(c));
  L.popup({ offset: [0, -10] }).setLatLng([e.lat, e.lon]).setContent(d).openOn(mapaL);
}
function verEnMapa(c) { const e = est.get(c); if (!e) return toast('Posición de ' + c + ' desconocida'); sel = c; if (!ancho.matches) ir('mapa'); setTimeout(() => { mapaL.invalidateSize(); mapaL.setView([e.lat, e.lon], 12); globo(c); dibujarMapa(); }, 80); }
mapaL.on('click', () => { sel = ''; dibujarMapa(); });
addEventListener('resize', () => mapaL.invalidateSize()); ancho.addEventListener('change', ruta);

/* ---------- Diálogos ---------- */
const dlg = $('dlg'); let ops = [];
function dialogo(t, cuerpo, acciones = [['Cerrar']]) {
  ops = acciones; dlg.innerHTML = `<form method="dialog"><h3>${esc(t)}</h3>${cuerpo}<div class="ac">${acciones.map((a, i) => `<button type="${a[1] ? 'submit' : 'button'}" value="${i}">${a[0]}</button>`).join('')}</div></form>`;
  if (!dlg.open) dlg.showModal();
  const f = dlg.querySelector('form'); f.onsubmit = ev => { ev.preventDefault(); const a = ops.find(x => x[1]); if (a && a[1]() !== false) dlg.close(); };
  f.querySelectorAll('.ac button[type=button]').forEach(b => b.onclick = () => dlg.close());
}
const lista = (t, xs) => { dialogo(t, xs.map((x, i) => typeof x[1] === 'string' ? `<a class="op" href="${esc(x[1])}" target="_blank" rel="noopener">${x[0]}</a>` : `<button type="button" class="op" data-i="${i}">${x[0]}</button>`).join('')); dlg.querySelectorAll('.op').forEach(b => b.addEventListener('click', () => { dlg.close(); if (b.dataset.i) xs[b.dataset.i][1](); })); };
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
function menuEst(c) {
  const e = est.get(c), h = encodeURIComponent(c), x = [['Información de estación', () => ir('estacion-' + h)]];
  if (!e?.objeto) x.push(['Mensajes', () => ir('chat-' + h)], ['Borrar mensajes', () => { msgs = msgs.filter(m => m.call !== c); guardarMsgs(); pintar(); }]);
  x.push(['Mapa', () => verEnMapa(c)]);
  if (e) x.push(['Mapa externo', `https://www.openstreetmap.org/?mlat=${e.lat.toFixed(5)}&mlon=${e.lon.toFixed(5)}#map=13/${e.lat.toFixed(5)}/${e.lon.toFixed(5)}`]);
  x.push(['aprs.fi', 'https://aprs.fi/' + h], ['QRZ.com', 'https://www.qrz.com/db/' + encodeURIComponent(c.split('-')[0])]);
  lista(c, x);
}
const EDADES = [['30', '30 minutos'], ['120', '2 horas'], ['720', '12 horas'], ['1440', '1 día'], ['2880', '2 días']];
$('menu').onclick = () => lista('Opciones', [
  [sigue ? 'Detener el seguimiento' : 'Iniciar el seguimiento', () => sigue ? detener() : iniciar()],
  ['Enviar posición', baliza],
  ['Centrar en mi posición', () => { if (!ancho.matches) ir('mapa'); setTimeout(() => { mapaL.invalidateSize(); mapaL.setView([miLat(), miLon()], 13); }, 80); }],
  ['Mostrar el último…', () => editar(PREFS.edad)],
  [(pref.objetos ? 'Ocultar' : 'Mostrar') + ' objetos APRS', () => { pref.objetos = !pref.objetos; guardar(); pintar(); }],
  ['Mapa AFSK hispano y lusófono', 'https://aprs.charlygolf.com/mapa'],
  ['Exportar logs', () => { const t = posts.map(p => new Date(p.ts).toISOString() + '\t' + p.texto).join('\n'); dialogo('Exportar logs', `<div class="t"><textarea id="exp" rows="10" readonly aria-label="Registro">${esc(t)}</textarea></div>`, [['Cerrar'], ['Copiar', () => { navigator.clipboard?.writeText(t).then(() => toast('Copiado'), () => { $('exp')?.select(); toast('Selecciona y copia el texto'); }); return false; }]]); }],
  ['Limpiar el registro', () => dialogo('Limpiar el registro', '<p class="t">Se borran los paquetes guardados en esta sesión.</p>', [['Cancelar'], ['Limpiar', () => { posts = []; pintar(); }]])],
  ['Preferencias', () => ir('preferencias')], ['Acerca de', acerca]]);
function acerca() { dialogo('Acerca de APRS Web CG', `<div class="t"><p>Cliente APRS para la web, basado en <a href="https://aprsdroid.org" target="_blank" rel="noopener">APRSdroid</a>. Es una versión modificada y no oficial.</p><p>Versión 6.2. <a href="https://github.com/sergiozxp/aprs-web-cg" target="_blank" rel="noopener">Código fuente en GitHub</a>.</p><p>APRSdroid: Copyright © 2009-2025 Georg Lukas (DO1GL).</p><p>Software libre bajo la <a href="https://www.gnu.org/licenses/old-licenses/gpl-2.0.html" target="_blank" rel="noopener">GPL v2</a> o posterior, sin ninguna garantía.</p><p>APRS® es marca registrada de Bob Bruninga (WB4APR). Mapa © OpenStreetMap. Contorno de Natural Earth.</p><p>Solo para radioaficionados con licencia.</p></div>`); }

/* ---------- Preferencias ---------- */
const si = (re, msg) => v => re.test(v) ? '' : msg, rango = (a, b, msg) => v => v !== '' && +v >= a && +v <= b ? '' : msg;
const SSID = ['(nada) Estación principal', 'Estación adicional', 'Estación adicional', 'Estación adicional', 'Estación adicional', 'Otras redes', 'Satélite', 'Radio portátil', 'Barco', 'Estación móvil', 'APRS-IS (sin radio)', 'Globo, aeronave', 'APRStt, DTMF', 'Meteorológica', 'Vehículo de carga', 'Estación adicional'].map((t, i) => [i ? String(i) : '', i ? i + ': ' + t : t]);
const PREFS = {
  indicativo: { t: 'Distintivo de llamada', d: 'Sin SSID', v: si(/^[A-Z0-9]{3,6}$/, 'De 3 a 6 letras y números, sin SSID.'), mayus: 1 },
  clave: { t: 'Contraseña de APRS-IS', d: 'Necesaria para transmitir. Queda solo en este navegador', pass: 1, num: 1, v: v => v === '' || v === String(APRS.clave(pref.indicativo)) ? '' : 'No corresponde al indicativo ' + (pref.indicativo || '(falta completarlo)') + '.' },
  ssid: { t: 'SSID', o: SSID },
  simbolo: { t: 'Símbolo de APRS', d: 'Tu símbolo en el mapa', sim: 1 },
  comentario: { t: 'Campo de comentario', max: 43 },
  frecuencia: { t: 'Frecuencia de voz', d: 'En MHz; vacío para no enviarla', v: v => v === '' || (+v > 0 && +v < 1000) ? '' : 'Escribe la frecuencia en MHz, por ejemplo 145.500.' },
  proto: { t: 'Protocolo de conexión', o: [['aprsis', 'Internet (APRS-IS)'], ['kiss', 'Radio, TNC (KISS)']] },
  baudios: { t: 'Velocidad del puerto', o: ['1200', '4800', '9600', '19200', '38400', '57600', '115200'].map(x => [x, x + ' baudios']) },
  servidor: { t: 'Servidor', off: 'Colector de aprs.charlygolf.com, conectado a soam.aprs2.net' },
  radio: { t: 'Radio de estaciones cercanas', u: ' km', num: 1, d: 'Con 0 recibes solo lo que pide el filtro', v: v => +v === 0 && v !== '' ? (APRS.filtroSuma(pref.filtro) ? '' : 'Para usar 0, primero escribe un filtro que sume estaciones.') : rango(1, 1000, 'Entre 0 y 1000 km.')(v) },
  filtro: { t: 'Filtro de paquetes', d: 'Vacío: todo lo cercano', max: 200, pista: 'p/CE/CA -t/w', v: v => APRS.filtro(v) || (+pref.radio === 0 && !APRS.filtroSuma(v) ? 'Con radio 0 necesitas un filtro que sume estaciones.' : ''),
    ayuda: '<p>Se suma a las estaciones cercanas. Con un guion delante, excluye. Sepáralos con espacios.</p><table class="ay"><tr><td>-t/w</td><td>sin estaciones de clima</td></tr><tr><td>-p/XQ2OP</td><td>sin las que empiezan así</td></tr><tr><td>b/CE2ABC*</td><td>ese indicativo, con cualquier SSID</td></tr><tr><td>p/CE/CA/XQ</td><td>indicativos que empiezan así</td></tr><tr><td>r/-33.4/-70.6/50</td><td>50 km alrededor de un punto</td></tr><tr><td>t/m</td><td>todos los mensajes</td></tr></table><p><small>Alcance: lo que recibe aprs.charlygolf.com. Tus paquetes y mensajes llegan siempre. <a href="https://www.aprs-is.net/javAPRSFilter.aspx" target="_blank" rel="noopener">Referencia en inglés</a></small></p>' },
  ruta: { t: 'Ruta de digipeaters', d: 'Vacía para no pedir repetición', mayus: 1, v: si(/^$|^[A-Z0-9]{1,6}(-\d{1,2})?(,[A-Z0-9]{1,6}(-\d{1,2})?){0,2}$/, 'Hasta 3 saltos, por ejemplo WIDE1-1,WIDE2-1.') },
  registroCon: { t: 'Registro de conexiones', d: 'Estado detallado en el registro', si: 1 },
  fuente: { t: 'Fuente de localización', o: [['manual', 'Posición manual'], ['periodica', 'GPS periódico'], ['smart', 'GPS con SmartBeaconing™']] },
  auto: { t: 'Publicación automática', d: 'Repite tu posición manual durante el seguimiento', si: 1 },
  intervalo: { t: 'Tiempo mínimo entre balizas', u: ' min', num: 1, v: v => (pref.fuente === 'manual' ? rango(10, 1440, 'Con posición fija, el mínimo es 10 minutos.') : rango(1, 1440, 'El mínimo es 1 minuto.'))(v) },
  distancia: { t: 'Distancia mínima entre balizas', u: ' km', num: 1, v: rango(0, 1000, 'Entre 0 y 1000 km. Con 0 cuenta solo el tiempo.') },
  envVel: { t: 'Enviar velocidad y rumbo', d: 'Al moverte con GPS', si: 1 }, envAlt: { t: 'Enviar altitud', d: 'Si el GPS la entrega', si: 1 },
  ambiguedad: { t: 'Precisión publicada', o: [['0', 'Completa (unos 18 m)'], ['1', 'Reducida (unos 200 m)'], ['2', 'Zona (unos 2 km)'], ['3', 'Zona amplia (unos 20 km)'], ['4', 'Región (unos 100 km)']] },
  pantalla: { t: 'Mantener pantalla activa', d: 'Necesario para el GPS en el teléfono', si: 1 },
  sbRapida: { t: 'Velocidad rápida', u: ' km/h', num: 1, v: v => +v > +pref.sbLenta ? '' : 'Debe ser mayor que la velocidad lenta.' }, sbRitmoRapido: { t: 'Baliza a velocidad rápida', u: ' s', num: 1, v: rango(30, 1800, 'Entre 30 y 1800 segundos.') },
  sbLenta: { t: 'Velocidad lenta', u: ' km/h', num: 1, v: v => +v >= 1 && +v < +pref.sbRapida ? '' : 'Debe ser al menos 1 y menor que la rápida.' }, sbRitmoLento: { t: 'Baliza a velocidad lenta', u: ' s', num: 1, v: rango(300, 7200, 'Entre 300 y 7200 segundos.') },
  sbTiempoGiro: { t: 'Tiempo mínimo entre giros', u: ' s', num: 1, v: rango(15, 600, 'Entre 15 y 600 segundos.') }, sbGiroMin: { t: 'Ángulo mínimo de giro', u: '°', num: 1, v: rango(5, 90, 'Entre 5 y 90 grados.') }, sbPendiente: { t: 'Pendiente de giro', num: 1, v: rango(1, 1000, 'Entre 1 y 1000.') },
  lat: { t: 'Latitud', num: 1, v: rango(-90, 90, 'Entre -90 y 90.') }, lon: { t: 'Longitud', num: 1, v: rango(-180, 180, 'Entre -180 y 180.') },
  
  edad: { t: 'Mostrar el último…', o: EDADES }, objetos: { t: 'Objetos APRS', d: 'Mostrar en el Hub y el mapa', si: 1 },
  sonido: { t: 'Sonido', d: 'Al llegar un mensaje', si: 1 }, notifica: { t: 'Notificación', d: 'Si estás en otra ventana o pestaña', si: 1 }
};
for (const k in PREFS) PREFS[k].k = k;
const GRUPOS = [['Radioaficionado', ['indicativo', 'clave']], ['Configuración APRS', ['ssid', 'simbolo', 'comentario', 'frecuencia']], ['Conexión de APRS', ['proto', '_puerto', 'baudios', 'ruta', 'servidor', 'radio', 'filtro', 'registroCon']], ['Reportes de posición', ['fuente', 'auto', 'intervalo', 'distancia', 'lat', 'lon', '_mapa', '_gps', 'envVel', 'envAlt', 'ambiguedad', 'pantalla']], ['SmartBeaconing™', ['sbRapida', 'sbRitmoRapido', 'sbLenta', 'sbRitmoLento', 'sbTiempoGiro', 'sbGiroMin', 'sbPendiente']], ['Mensajes entrantes', ['sonido', 'notifica']], ['Pantalla', ['edad', 'objetos']]];
const aplica = k => { const f = pref.fuente, m = f === 'manual';
  if (['_puerto', 'baudios', 'ruta'].includes(k)) return RADIO();
  if (['clave', 'servidor', 'radio', 'filtro'].includes(k)) return !RADIO();
  return k.startsWith('sb') ? f === 'smart' : ['envVel', 'envAlt', 'pantalla'].includes(k) ? !m : k === 'auto' ? m : k === 'intervalo' ? f === 'periodica' || (m && pref.auto) : k === 'distancia' ? f === 'periodica' : true; };
function prefs() {
  return GRUPOS.map(([t, ks]) => [t, ks.filter(aplica)]).filter(([, ks]) => ks.length).map(([t, ks]) => `<h2>${t}</h2>` + ks.map(k => {
    if (k === '_gps') return '<button class="pref" data-ac="gps" data-k="p:gps"><div>Usar mi ubicación actual<small>La pide al navegador una sola vez</small></div></button>';
    if (k === '_mapa') return '<button class="pref" data-ac="elegir" data-k="p:mapa"><div>Elegir en el mapa<small>Mueve el mapa hasta tu posición</small></div></button>';
    if (k === '_puerto') return `<button class="pref" data-ac="puerto" data-k="p:puerto"><div>Elegir puerto<small>${esc(EnlaceKiss.nombre(pref.puerto))}. USB o Bluetooth ya emparejado</small></div></button>`;
    const p = PREFS[k], v = p.pass ? clave && '••••••' : pref[k];
    if (p.si) return `<label class="pref"><div>${p.t}<small>${p.d}</small></div><input type="checkbox" data-ch="${k}" data-k="p:${k}" ${v ? 'checked' : ''}></label>`;
    const val = p.off ? p.off : (k === 'lat' || k === 'lon') && !definida() ? 'Sin definir' : p.o ? p.o.find(o => o[0] === v)?.[1] : v ? v + (p.u || '') : '';
    return `<button class="pref" data-pref="${k}" data-k="p:${k}"><div>${p.t}<small>${esc(val || p.d || '')}</small></div>${p.sim ? simbolo(v) : ''}</button>`;
  }).join('')).join('');
}
function poner(k, v) {
  if (k === 'clave') { guardarClave(v); reconectar(); return pintar(); }
  if (k === 'notifica' && v) return pedirAvisos();
  if (k === 'indicativo' && v !== pref.indicativo) guardarClave('');
  if (['proto', 'baudios'].includes(k) && sigue) detener();
  if (k === 'lat' || k === 'lon') pref.posOk = true;
  if (k === 'fuente') { gps = null; marcaGps?.remove(); marcaGps = null; }
  pref[k] = v; guardar(); if (k === 'sonido' && v) { despertar(); setTimeout(sonar, 80); } if (k === 'fuente' && sigue) { ultima = null; gpsInicio(); }
  if (k === 'pantalla') v ? pantallaActiva() : bloqueo?.release(); if (k === 'ssid' || k === 'indicativo') ocupado(); if (['indicativo', 'ssid', 'radio', 'filtro', 'lat', 'lon', 'edad', 'proto'].includes(k)) reconectar(); pintar(); }
function reconectar() { if (['lat', 'lon'].some(k => pref[k] !== centro[k])) { centro = { lat: pref.lat, lon: pref.lon }; mapaL.setView([+pref.lat, +pref.lon]); } falloTx = ''; if (DEMO || !enlace) return; if (RADIO() && enlace.radio) { if (sigue && !pref.indicativo) detener(); return; } enlace.cerrar(); listo = false; est.clear(); posts = []; recibir(); if (sigue) { const u = ultima, g = gps; if (puedeTx()) { iniciar(); ultima = u; gps = g; } else { sigue = false; gpsFin(); } } }
let centro = { lat: pref.lat, lon: pref.lon };
function editar(p) {
  if (p.off) return dialogo(p.t, `<p class="t">${p.off}.</p>`);
  if (p.sim) return elegirSimbolo();
  if (p.o) return lista(p.t, p.o.map(o => [(o[0] === pref[p.k] ? '● ' : '○ ') + esc(o[1]), () => poner(p.k, o[0])]));
  dialogo(p.t, `<div class="t"><input id="val" aria-label="${esc(p.t)}" type="${p.pass ? 'password' : 'text'}" value="${p.pass || ((p.k === 'lat' || p.k === 'lon') && !definida()) ? '' : esc(pref[p.k])}" ${p.max ? `maxlength="${p.max}"` : ''} ${p.mayus ? 'autocapitalize="characters"' : ''} ${p.pista ? `placeholder="Ejemplo: ${p.pista}" spellcheck="false" autocapitalize="off"` : ''} autocomplete="off"><p id="err">${esc(p.d || '')}</p>${p.ayuda || ''}</div>`, [['Cancelar'], ['Aceptar', () => {
    let v = $('val').value.trim(); if (p.mayus) v = v.toUpperCase(); if (p.k === 'filtro') v = v.replace(/\s+/g, ' '); if (p.num || p.k === 'frecuencia') v = v.replace(',', '.');
    const e = p.v ? p.v(v) : ''; if (e) { $('err').textContent = e; $('err').style.color = '#ffb0b0'; return false; } poner(p.k, v); }]]);
  $('val').select();
}
// Avisa si otro programa ya transmite con el mismo indicativo y SSID
function ocupado() {
  if (DEMO || RADIO() || !yo()) return; const c = yo();
  EnlaceServidor.prototype._pedir('estacion', { call: c }).then(d => { if (c === yo() && d.paquetes.some(x => !x.l.startsWith(c + '>' + APRS.DESTINO))) dialogo('SSID en uso', `<p class="t">${esc(c)} ya transmitió desde otro equipo en las últimas 24 horas. Si es tuyo, elige otro SSID aquí para no mezclar posiciones y mensajes.</p>`, [['Dejarlo así'], ['Elegir otro', () => { setTimeout(() => editar(PREFS.ssid)); }]]); }).catch(() => {});
}
function bienvenida() {
  dialogo('Bienvenido a APRS Web CG', `<div class="t"><p>Solo para radioaficionados con licencia. Para transmitir necesitas tu contraseña de APRS-IS; sin ella puedes mirar. Por radio no la necesitas.</p>
  <label>Distintivo de llamada, sin SSID<input id="b1" maxlength="6" autocapitalize="characters" autocomplete="off"></label><label>SSID<select id="b2">${SSID.map(o => `<option value="${o[0]}" ${o[0] === '10' ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>
  <label>Contraseña de APRS-IS<input id="b3" type="password" inputmode="numeric" autocomplete="off"></label><p id="err"></p><p><small>La contraseña queda en este navegador. De cada transmisión se registran hora, indicativo, IP y paquete durante 30 días. Tu posición se ajusta en Preferencias.</small></p></div>`, [['Solo mirar'], ['Guardar', () => {
    const i = $('b1').value.trim().toUpperCase(), c = $('b3').value.trim(), e = PREFS.indicativo.v(i) || (c && c !== String(APRS.clave(i)) ? 'La contraseña no corresponde al indicativo.' : '');
    if (e) { $('err').textContent = e; $('err').style.color = '#ffb0b0'; return false; }
    pref.indicativo = i; pref.ssid = $('b2').value; guardar(); guardarClave(c); reconectar(); pintar(); if (c) toast('Listo. Pulsa Iniciar el seguimiento para transmitir'); setTimeout(ocupado, 300); }]]);
  dlg.addEventListener('close', guardar, { once: true });
}
// En un teléfono, una sola vez: para qué sirve esta página y cuándo conviene APRSdroid
function avisoMovil(luego) {
  if (DEMO || !matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) >= 600) return false;
  try { if (localStorage.getItem('aprsweb-movil')) return false; } catch {}
  const android = /Android/i.test(navigator.userAgent);
  dialogo('Estás en un teléfono', `<div class="t"><p>APRS Web CG está pensado para PC y necesita Internet. Aquí puedes ver estaciones, enviar mensajes y tu posición mientras la página esté abierta.</p><p>Para conectar una radio, usa Chrome o Edge en un PC. Para usar APRS en terreno o sin Internet, te recomendamos APRSdroid${android ? '' : ', disponible para Android'}.</p></div>`,
    android ? [['Entendido'], ['Ver APRSdroid', () => { window.open('https://aprsdroid.org', '_blank', 'noopener'); }]] : [['Entendido']]);
  dlg.addEventListener('close', () => { try { localStorage.setItem('aprsweb-movil', '1'); } catch {} setTimeout(luego); }, { once: true });
  return true;
}
function elegirSimbolo() {
  let s = pref.simbolo, pag = s[0] === '/' ? 0 : 1;
  const g = () => { dlg.querySelector('.grilla').innerHTML = Array.from({ length: 94 }, (_, i) => { const c = (pag ? (s[0] === '/' ? '\\' : s[0]) : '/') + String.fromCharCode(33 + i); return `<button type="button" data-s="${esc(c)}" aria-label="Símbolo ${esc(c)}" aria-pressed="${c === s}">${simbolo(c)}</button>`; }).join(''); $('sup').parentElement.hidden = !pag; };
  dialogo('Símbolo de APRS', `<div class="t"><select id="pag" aria-label="Tabla"><option value="0">Tabla principal</option><option value="1" ${pag ? 'selected' : ''}>Tabla alternativa</option></select><label>Máscara (0-9, A-Z)<input id="sup" maxlength="1" value="${pag && s[0] !== '\\' ? esc(s[0]) : ''}"></label><p></p><div class="grilla"></div></div>`, [['Cancelar'], ['Aceptar', () => poner('simbolo', s)]]);
  g(); $('pag').onchange = e => { pag = +e.target.value; s = (pag ? '\\' : '/') + s[1]; g(); };
  $('sup').oninput = e => { const c = e.target.value.toUpperCase(); s = (/^[0-9A-Z]$/.test(c) ? c : '\\') + s[1]; g(); };
  dlg.querySelector('.grilla').onclick = e => { const b = e.target.closest('button'); if (b) { s = b.dataset.s; dlg.querySelectorAll('.grilla button').forEach(x => x.setAttribute('aria-pressed', x === b)); } };
}

/* ---------- Eventos ---------- */
$('panel').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (b.closest('.fila')) { const c = b.closest('.fila').dataset.call; return b.classList.contains('mas') ? menuEst(c) : vista.n === 'estacion' && c === vista.a ? verEnMapa(c) : ir('estacion-' + encodeURIComponent(c)); }
  if (d.ir) return ir(d.ir.split('-')[0] + '-' + encodeURIComponent(d.ir.slice(d.ir.indexOf('-') + 1)));
  if (d.pref) return editar(PREFS[d.pref]);
  if (d.msg) { const m = msgs[d.msg], x = [['Copiar', () => navigator.clipboard?.writeText(m.texto).then(() => toast('Copiado'), () => toast('No se pudo copiar'))]];
    if (m.tipo === M.NUEVO) x.push(['Abortar la transmisión', () => { m.tipo = M.ABORTADO; guardarMsgs(); pintar(); }]);
    if (m.tipo !== M.ENTRA) x.push(['Reiniciar la transmisión', () => { m.tipo = M.NUEVO; m.int = 0; m.ts = Date.now(); pendientes(); pintar(); }]); return lista('Mensaje', x); }
  if (d.ac === 'baliza') baliza(); if (d.ac === 'servicio') sigue ? detener() : iniciar(); if (d.ac === 'ver') verEnMapa(d.a);
  if (d.ac === 'gps') { if (!navigator.geolocation) return toast('Este navegador no da la ubicación'); navigator.geolocation.getCurrentPosition(p => { fijar(p.coords.latitude, p.coords.longitude); if (p.coords.accuracy > 200) toast(`Posición aproximada (±${Math.round(p.coords.accuracy)} m). Revísala en el mapa`); }, () => toast('Ubicación no disponible aquí; elígela en el mapa'), { enableHighAccuracy: true, timeout: 20000 }); }
  if (d.ac === 'elegir') elegirEnMapa();
  if (d.ac === 'puerto') { if (!EnlaceKiss.hay()) return toast('Este navegador no abre puertos serie. Usa Chrome o Edge.'); if (sigue) detener(); EnlaceKiss.elegir().then(x => { enlace.alPuerto(EnlaceKiss.datos(x)); pintar(); toast('Puerto guardado'); }, () => {}); }
  if (d.ac === 'nuevo') !puedeTx() ? toast(queFalta()) : dialogo('Enviar un mensaje a…', '<div class="t"><input id="val" autocapitalize="characters" autocomplete="off" maxlength="9" aria-label="Distintivo de llamada" placeholder="Indicativo con SSID"><p id="err"></p><p><small>Al aceptar se abre la conversación. Escribe el mensaje ' + (ancho.matches ? 'en el panel izquierdo, abajo' : 'en la parte de abajo') + ', donde dice «Texto del mensaje».</small></p></div>', [['Cancelar'], ['Aceptar', () => { const c = $('val').value.trim().toUpperCase(); if (!/^[A-Z0-9]{3,9}(-[A-Z0-9]{1,2})?$/.test(c)) { $('err').textContent = 'Escribe un indicativo válido, por ejemplo XQ2CG-7.'; return false; } ir('chat-' + c); setTimeout(() => $('texto').focus(), 100); }]]);
});
$('panel').addEventListener('contextmenu', e => { const f = e.target.closest('.fila'); if (f) { e.preventDefault(); menuEst(f.dataset.call); } });
$('panel').addEventListener('change', e => { if (e.target.dataset.ch) poner(e.target.dataset.ch, e.target.checked); });
$('escribir').addEventListener('submit', e => { e.preventDefault(); const t = $('texto').value.trim(); if (!t) return;
  if (!puedeTx()) return toast(queFalta());
  if (/[|~{]/.test(t)) return toast('APRS no admite los signos | ~ {');
  if (new TextEncoder().encode(t).length > 67) return toast('Mensaje muy largo: los acentos y la ñ ocupan doble');
  if (vista.a.length > 9 || vista.a === yo()) return toast('Destinatario no válido');
  msgs.push({ ts: Date.now(), call: vista.a, num: String(num = num % 9999 + 1), tipo: M.NUEVO, int: 0, texto: t }); $('texto').value = ''; if (!enlace.transmite) toast(sigue ? 'Se enviará al conectar' : 'Se enviará cuando inicies el seguimiento'); guardarMsgs(); pendientes(); pintar(true); $('vista').scrollTop = 1e6; });
$('atras').onclick = () => ir(V[vista.n].sub || 'hub');
addEventListener('hashchange', ruta);

/* ---------- Arranque ---------- */
if (DEMO) $('aviso').hidden = false, $('aviso').textContent = 'Maqueta con datos de ejemplo. No se conecta ni transmite.';
if (DEMO) {
const t0 = Date.now(), previo = EnlaceDemo.LINEAS.map(([m, l]) => [t0 - m * MIN, l.replace('XQ2CG-10 ', yo().padEnd(9)), T.RECIBIDO]);
previo.push([t0 - 41 * MIN, APRS.posicion(yo(), pref.ruta, +pref.lat, +pref.lon, pref.simbolo, pref.comentario), T.ENVIADO]);
msgs.push({ ts: t0 - 52 * MIN, call: 'DEMO2-1', num: 'A1', tipo: M.ACK, int: 1, texto: 'Gracias, igual por acá. 73' });
previo.sort((a, b) => a[0] - b[0]).forEach(([ts, l, t]) => anotar(t, t === T.ENVIADO ? 'Simulado OK' : 'recibido', l, ts));
msgs.sort((a, b) => a.ts - b.ts); leidos['DEMO2-1'] = leidos['DEMO6-7'] = t0;
}
addEventListener('pagehide', () => { if (!DEMO) enlace?.cerrar(); });
addEventListener('pageshow', e => { if (e.persisted && !DEMO) location.reload(); });
const empezar = () => primera ? bienvenida() : ocupado();
recibir(); ruta(); if (!avisoMovil(empezar)) empezar();
}
