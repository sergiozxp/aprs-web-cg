// Tramas AX.25 UI y KISS. Equivale a KissProto.scala de APRSdroid, (C) Georg Lukas DO1GL. GPL v2 o posterior.
const AX25 = {
  _dir(t, ultimo, c) { // "XQ2CG-7*" -> 7 bytes
    const m = /^([A-Z0-9]{1,6})(?:-(\d|1[0-5]))?(\*?)$/.exec(t); if (!m) throw new Error('Dirección no válida para radio: ' + t);
    return [...[...m[1].padEnd(6)].map(x => x.charCodeAt(0) << 1), 0x60 | (c || m[3] ? 0x80 : 0) | (m[2] || 0) << 1 | (ultimo ? 1 : 0)];
  },
  armar(linea) { // TNC2 -> trama sin FCS
    const m = /^([^>]+)>([^,:]+)((?:,[^:]*)?):([\s\S]*)$/.exec(linea), info = new TextEncoder().encode(m[4]), d = m[3] ? m[3].slice(1).split(',') : [];
    if (d.length > 8 || info.length > 256) throw new Error('Paquete demasiado largo para radio');
    return Uint8Array.from([...AX25._dir(m[2], false, true), ...AX25._dir(m[1], !d.length, false), ...d.flatMap((x, i) => AX25._dir(x, i === d.length - 1)), 3, 0xF0, ...info]);
  },
  leer(b) { // trama sin FCS -> TNC2, o null si no es APRS
    const d = []; let i = 0, fin = false;
    while (!fin && i + 7 <= b.length && d.length < 10) {
      let c = ''; for (let k = 0; k < 6; k++) { if (b[i + k] & 1) return null; c += String.fromCharCode(b[i + k] >> 1); }
      c = c.trimEnd(); if (!/^[A-Z0-9]{1,6}$/i.test(c)) return null;
      const s = b[i + 6]; d.push({ c: c + (s >> 1 & 15 ? '-' + (s >> 1 & 15) : ''), h: s & 0x80 }); fin = !!(s & 1); i += 7;
    }
    if (!fin || d.length < 2 || (b[i] & 0xEF) !== 3 || b[i + 1] !== 0xF0) return null;
    const v = d.slice(2), u = v.findLastIndex(x => x.h), datos = b.slice(i + 2); let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(datos); } catch { t = new TextDecoder('latin1').decode(datos); }
    return d[1].c + '>' + [d[0].c, ...v.map((x, k) => x.c + (k === u ? '*' : ''))].join(',') + ':' + t.replace(/[\r\n]+$/, '');
  },
  kiss(trama) { const o = [0xC0, 0]; for (const x of trama) x === 0xC0 ? o.push(0xDB, 0xDC) : x === 0xDB ? o.push(0xDB, 0xDD) : o.push(x); o.push(0xC0); return Uint8Array.from(o); }
};
class LectorKiss { // recibe bytes en trozos de cualquier tamaño y entrega líneas TNC2
  constructor(alLinea) { this.f = alLinea; this.b = []; this.esc = false; }
  bytes(datos) {
    for (const x of datos) {
      if (x === 0xC0) { const b = this.b; this.b = []; this.esc = false; if (b.length > 16 && (b[0] & 15) === 0) { const l = AX25.leer(Uint8Array.from(b.slice(1))); if (l) this.f(l); } continue; }
      if (this.esc) { this.esc = false; this.b.push(x === 0xDC ? 0xC0 : x === 0xDD ? 0xDB : x); continue; }
      if (x === 0xDB) { this.esc = true; continue; }
      // algunos TNC mandan texto TNC2 en vez de KISS, como contempla APRSdroid
      if (x === 10 && this.b.length > 10) { const t = String.fromCharCode(...this.b).trim(); if (/^[A-Z0-9-]{3,9}>[A-Z0-9*,-]+:/.test(t)) { this.b = []; this.f(t); continue; } }
      this.b.push(x); if (this.b.length > 1200) this.b = [];
    }
  }
}
