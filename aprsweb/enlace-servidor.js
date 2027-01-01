// Enlace real. Recepción cercana: colector de aprs.charlygolf.com. Mensajes y transmisión: conexión propia a APRS-IS.
class EnlaceServidor {
  constructor(p) { this.p = p; this.vivo = false; this.desde = 0; this.transmite = false; }
  conectar() { this.vivo = true; this.alEstado(false, 'Conectando al servidor…'); this._ciclo(); }
  iniciarTx(clave) { this.pararTx(); this.clave = clave; this.tx = true; this.fallo = ''; this._entrar(); }
  cerrar() {
    this.vivo = false; clearTimeout(this.t); this.pararTx();
  }
  pararTx() {
    this.tx = this.transmite = false; clearTimeout(this.tt);
    if (this.token) { this._post('salir', {}, true).catch(() => {}); this.token = null; }
  }
  async _pedir(ruta, q) {
    const r = await fetch('api/hub/' + ruta + '?' + new URLSearchParams(q), { signal: AbortSignal.timeout?.(20000), cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }
  async _post(ruta, d, keepalive = false) {
    const r = await fetch('api/hub/tx/' + ruta, { method: 'POST', keepalive, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: this.token, ...d }), signal: AbortSignal.timeout?.(30000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'HTTP ' + r.status), { cod: r.status, final: j.final });
    return j;
  }
  async _ciclo() {
    const z = { lat: this.p.lat, lon: this.p.lon, radio: this.p.radio, base: this.p.indicativo }; if (this.p.filtro) z.filtro = this.p.filtro; let espera = 5000;
    try {
      if (!this.desde) {
        const e = await this._pedir('estaciones', { ...z, minutos: this.p.edad });
        if (!this.vivo) return;
        e.estaciones.reverse().forEach(x => this.alEstacion(x)); // de la más antigua a la más nueva
      }
      const d = await this._pedir('paquetes', { ...z, desde: this.desde });
      if (!this.vivo) return;
      if (d.hueco) { this.desde = 0; espera = 100; } // la pestaña durmió mucho: recargar estaciones
      else { d.paquetes.forEach(x => this.alPaquete(x)); this.desde = d.ultimo; }
      if (!this.ok) { this.ok = true; this.alEstado(true, 'Conectado. Recibiendo ' + (+this.p.radio ? `en ${this.p.radio} km a la redonda` : 'solo lo que pide el filtro') + (this.p.filtro ? '. Filtro: ' + this.p.filtro : '') + '.'); }
      if (document.hidden) espera = 30000;
    } catch (e) {
      if (!this.vivo) return;
      if (this.ok !== false) this.alEstado(false, 'Sin conexión con el servidor (' + e.message + '). Reintentando cada 15 s.');
      this.ok = false; espera = 15000;
    }
    this.t = setTimeout(() => this._ciclo(), espera);
  }
  async _entrar() {
    const v = this.vuelta = {}; // si se detiene y reinicia, las respuestas de la vuelta anterior se descartan
    try {
      const d = await this._post('entrar', { indicativo: this.p.indicativo, ssid: this.p.ssid, passcode: this.clave });
      if (!this.tx || v !== this.vuelta) { this._post('salir', { token: d.token }, true).catch(() => {}); return; }
      this.token = d.token; this.n = 0; this.fallo = ''; this.ultimo = Date.now();
      this.transmite = true; this.alTx('Seguimiento iniciado como ' + d.indicativo + '.'); this._escuchar(v);
    } catch (e) {
      if (!this.tx || v !== this.vuelta) return;
      if (e.final) { this.tx = false; return this.alFin(e.message); }
      if (this.fallo !== e.message) this.alTx('Sin transmisión: ' + e.message + ' Reintentando cada 30 s.', true);
      this.fallo = e.message; this.tt = setTimeout(() => this._entrar(), 30000);
    }
  }
  async _escuchar(v) {
    let espera = 3000;
    try {
      const d = await this._post('recibir', { desde: this.n });
      if (!this.tx || v !== this.vuelta) return;
      this.n = d.n; d.lineas.forEach(l => this.alRecibir(l));
      if (document.hidden) espera = 30000;
      this.ultimo = Date.now();
    } catch (e) {
      if (!this.tx || v !== this.vuelta) return;
      if (e.cod === 401) { // venció por inactividad, o el mismo indicativo entró desde otro equipo
        this.transmite = false; this.token = null;
        if (Date.now() - this.ultimo > 150000) { this.alTx('Reconectando el seguimiento…'); return this._entrar(); }
        this.tx = false; return this.alFin('El mismo indicativo entró desde otro equipo, o se reinició el servidor.');
      }
      espera = 10000;
    }
    this.tt = setTimeout(() => this._escuchar(v), espera);
  }
  // El GPS se movió: cambia la zona y, si se alejó bastante, recarga las estaciones
  mover(lat, lon) {
    const o = this.origen ||= { lat: +this.p.lat, lon: +this.p.lon };
    this.p.lat = lat.toFixed(4); this.p.lon = lon.toFixed(4);
    if (APRS.distancia(o.lat, o.lon, lat, lon)[0] > (+this.p.radio || 300) / 3) { this.origen = { lat, lon }; this.desde = 0; }
  }
  // Devuelve la línea transmitida. El servidor pone el remitente y la ruta.
  async enviar(linea) { if (!this.transmite) throw new Error('Transmisión no disponible'); return (await this._post('enviar', { info: linea.slice(linea.indexOf(':') + 1) })).linea; }
  historia(call) { return this._pedir('estacion', { call }).then(d => d.paquetes); }
}
