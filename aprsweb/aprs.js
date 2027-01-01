// Protocolo APRS: leer y armar paquetes en texto TNC2. Sin nada de pantalla.
// Basado en AprsPacket.scala de APRSdroid, (C) Georg Lukas DO1GL. GPL v2 o posterior.
const APRS = {
  DESTINO: 'APZWCG', // APZxxx = software experimental
  leer(linea) {
    const m = /^([^>]+)>([^,:]+)((?:,[^:]*)?):([\s\S]*)$/.exec(linea);
    if (!m) return null;
    const info = m[4];
    if (info[0] === '}') return APRS.leer(info.slice(1));
    const p = { de: m[1], ruta: m[3].slice(1), tipo: 'otro' }, t = info[0];
    if ('!=/@'.includes(t)) return APRS._pos(p, info.slice('/@'.includes(t) ? 8 : 1), '=@'.includes(t));
    if (t === ';') { p.objeto = info.slice(1, 10).trim(); p.vivo = info[10] === '*'; return APRS._pos(p, info.slice(18), false); }
    if (t === ')') { const i = /^\)([^!_]{3,9})([!_])/.exec(info); if (i) { p.objeto = i[1].trim(); p.vivo = i[2] === '!'; return APRS._pos(p, info.slice(i[0].length), false); } }
    if (t === '`' || t === "'") return APRS._mice(p, m[2], info);
    if (t === ':' && info[10] === ':') {
      p.tipo = 'mensaje'; p.para = info.slice(1, 10).trim();
      const x = info.slice(11), a = /^(ack|rej)([A-Za-z0-9]{1,5})/.exec(x), n = /^([\s\S]*)\{([A-Za-z0-9]{1,5})(\}[A-Za-z0-9]{0,2})?\s*$/.exec(x);
      if (a) { p.clase = a[1]; p.num = a[2]; } else { p.clase = 'msg'; p.texto = n ? n[1] : x; p.num = n ? n[2] : ''; }
      return p;
    }
    const e = info.indexOf('!'); // posición precedida de texto, permitida en los primeros 40 caracteres
    return e > 0 && e < 40 ? APRS._pos(p, info.slice(e + 1), false) : p;
  },
  _pos(p, s, msg) {
    let c;
    const m = /^(\d\d)([\d ]{2}\.[\d ]{2})([NSns])(.)(\d{3})([\d ]{2}\.[\d ]{2})([EWew])(.)([\s\S]*)$/.exec(s);
    if (m) {
      const n = x => x === '  .  ' ? 30 : +x.replace(' ', '5').replace(/ /g, '0'); // ambigüedad: centro del área
      p.lat = (+m[1] + n(m[2]) / 60) * (/s/i.test(m[3]) ? -1 : 1); p.lon = (+m[5] + n(m[6]) / 60) * (/w/i.test(m[7]) ? -1 : 1);
      p.simbolo = m[4] + m[8]; c = m[9];
      const v = /^(\d{3})\/(\d{3})/.exec(c); if (v) { if (m[8] !== '_') { p.rumbo = +v[1]; p.vel = Math.round(v[2] * 1.852); } else p.viento = [+v[1], Math.round(v[2] * 1.609)]; c = c.slice(7); }
    } else if (/^[\/\\A-Za-j][!-|]{8}[!-~]/.test(s)) { // comprimida, base 91
      const n = x => [...x].reduce((a, k) => a * 91 + k.charCodeAt(0) - 33, 0);
      p.lat = 90 - n(s.slice(1, 5)) / 380926; p.lon = -180 + n(s.slice(5, 9)) / 190463;
      p.simbolo = (/[a-j]/.test(s[0]) ? String(s.charCodeAt(0) - 97) : s[0]) + s[9]; c = s.slice(13);
      const k = s.charCodeAt(10) - 33, q = s.charCodeAt(11) - 33, t = s.charCodeAt(12) - 33;
      if (k >= 0 && k < 90 && (t & 24) !== 16 && s[9] !== '_') { p.rumbo = k * 4; p.vel = Math.round((1.08 ** q - 1) * 1.852); }
    } else return p;
    if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) return p;
    p.tipo = 'posicion'; p.msg = msg;
    return APRS._com(p, c);
  },
  _mice(p, dest, s) {
    const d = dest.split('-')[0], o = i => s.charCodeAt(i) - 28;
    if (!/^[0-9A-LP-Z]{3}[0-9LP-Z]{3}$/.test(d) || s.length < 9) return p;
    const n = [...d].map(k => /\d/.test(k) ? +k : /[KLZ]/.test(k) ? 0 : (k.charCodeAt(0) - (k >= 'P' ? 80 : 65))), alto = i => d[i] >= 'P';
    p.lat = (n[0] * 10 + n[1] + (n[2] * 10 + n[3] + (n[4] * 10 + n[5]) / 100) / 60) * (alto(3) ? 1 : -1);
    let g = o(1) + (alto(4) ? 100 : 0), min = o(2); if (g >= 180 && g <= 189) g -= 80; else if (g >= 190 && g <= 199) g -= 190; if (min >= 60) min -= 60;
    p.lon = (g + (min + o(3) / 100) / 60) * (alto(5) ? -1 : 1);
    let v = o(4) * 10 + Math.floor(o(5) / 10), r = o(5) % 10 * 100 + o(6); if (v >= 800) v -= 800; if (r >= 400) r -= 400;
    if (!(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)) return p;
    p.vel = Math.round(v * 1.852); p.rumbo = r; p.simbolo = s[8] + s[7]; p.tipo = 'posicion'; p.msg = true;
    // Fuera el código de equipo: "_3" es un FT5D, "=" o "^" un Kenwood, "|3" un TinyTrak
    let c = s.slice(9).replace(/[\x00-\x20\x7f]+$/, ''); // algunos TNC agregan bytes de control al final
    const t = c[0];
    if (/[`'>\]]/.test(t)) { c = c.slice(1); c = t === '`' ? c.replace(/_[ -~]?$/, '') : t === "'" ? c.replace(/\|[34]$/, '') : c.replace(/[=^&]$/, ''); }
    return APRS._com(p, c.replace(/^.{3}\}/, ''));
  },
  _com(p, c) {
    c = c.replace(/[\x00-\x1f\x7f]/g, '');
    if (p.simbolo[1] === '_') return APRS._clima(p, c);
    const q = /(?<![\d.])(\d{2,3})[.,](\d{3,5})(?!\d|\s*k?m\b)/i.exec(c); if (q) p.qrg = q[1] + '.' + q[2].replace(/(\d{3}\d*?)0+$/, '$1');
    const a = /\/A=(-?\d{5,6})/.exec(c); if (a) { p.alt = Math.round(a[1] * .3048); c = c.replace(a[0], ' '); }
    p.comentario = c.replace(/\|[!-{]{4,14}\|\s*$/, '').replace(/![!-z][ -z]{2}!/, '').trim(); // telemetría y precisión extra
    return p;
  },
  _clima(p, c) {
    const v = (re, f) => { const m = re.exec(c); return m && f(+m[1]); }, n = (x, d = 0) => x.toFixed(d).replace('.', ',');
    const r = [v(/t(-?\d{2,3})/, x => n((x - 32) / 1.8) + ' °C'), v(/h(\d\d)/, x => 'hum. ' + (x || 100) + ' %'), v(/b(\d{5})/, x => n(x / 10, 1) + ' hPa'),
      p.viento && `viento ${p.viento[1]} km/h de ${p.viento[0]}°`, v(/g(\d{3})/, x => 'ráfaga ' + n(x * 1.609) + ' km/h'), v(/r(\d{3})/, x => x && 'lluvia ' + n(x * .254, 1) + ' mm/h')].filter(Boolean);
    p.comentario = [r.join(', '), c.replace(/^(?:[cgtrpPhbLlsS#][\d. -]{2,5})+/, '').trim()].filter(Boolean).join('. ');
    return p;
  },
  coord(lat, lon, sim, amb = 0) {
    const g = (x, n) => { let s = f(x, n), k = amb; for (let i = s.length - 1; k > 0; i--) if (s[i] !== '.') { s = s.slice(0, i) + ' ' + s.slice(i + 1); k--; } return s; };
    const f = (x, n) => { let t = Math.round(Math.abs(x) * 6000); return String(Math.floor(t / 6000)).padStart(n, '0') + ((t % 6000) / 100).toFixed(2).padStart(5, '0'); };
    return g(lat, 2) + (lat < 0 ? 'S' : 'N') + sim[0] + g(lon, 3) + (lon < 0 ? 'W' : 'E') + sim[1];
  },
  posicion: (de, ruta, lat, lon, sim, com, amb = 0) => `${de}>${APRS.DESTINO}${ruta ? ',' + ruta : ''}:=${APRS.coord(lat, lon, sim, amb)}${com.slice(0, 43)}`,
  mensaje: (de, ruta, para, texto, num) => `${de}>${APRS.DESTINO}${ruta ? ',' + ruta : ''}::${para.padEnd(9)}:${texto}${num ? '{' + num : ''}`,
  clave(ind) { // igual que AprsPacket.passcode
    const c = ind.split('-')[0].toUpperCase() + '\0'; let h = 0x73e2;
    for (let i = 0; i <= c.length - 2; i += 2) h ^= (c.charCodeAt(i) << 8) ^ c.charCodeAt(i + 1);
    return h & 0x7fff;
  },
  distancia(a, b, c, d) { // km y rumbo
    const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
    const y = Math.atan2(Math.sin((d - b) * r) * Math.cos(c * r), Math.cos(a * r) * Math.sin(c * r) - Math.sin(a * r) * Math.cos(c * r) * Math.cos((d - b) * r));
    return [12742 * Math.asin(Math.sqrt(x)), (y / r + 360) % 360];
  },
  // Filtro de APRS-IS. Devuelve '' si está bien escrito, o qué parte no se entiende. La misma sintaxis que hub_api.py
  filtro(v) {
    const t = v.split(/\s+/).filter(Boolean), n = '-?\\d{1,3}(\\.\\d{1,6})?', c = '[A-Z0-9-]{1,9}\\*?';
    const F = { r: `${n}/${n}/\\d{1,5}`, a: `${n}/${n}/${n}/${n}`, m: '\\d{1,5}', p: '[A-Z0-9-]{1,9}(/[A-Z0-9-]{1,9})*', t: '[POIMQSTUNW]+', o: '[^/\\s]{1,9}(/[^/\\s]{1,9})*' };
    if (v.length > 200 || t.length > 12) return 'Hasta 12 filtros y 200 caracteres.';
    const malo = t.find(x => { const [, k, r] = /^-?([a-z])\/(.+)$/i.exec(x) || [], f = k && (F[k.toLowerCase()] || ('bdegu'.includes(k.toLowerCase()) && `${c}(/${c})*`)); return !f || !new RegExp(`^(${f})$`, 'i').test(r); });
    return malo ? `No se entiende «${malo}».` : '';
  },
  filtroSuma: v => v.split(/\s+/).some(x => x && x[0] !== '-'),
  // MessageService.scala: 30 s que se duplican, máximo 32 min, 7 intentos
  INTENTOS: 7, espera: n => 30000 * 2 ** Math.min(n - 1, 6)
};
