// Enlace por radio: TNC KISS por USB o Bluetooth clásico (SPP), con Web Serial. Todo ocurre en el navegador.
class EnlaceKiss {
  constructor(p) { this.p = p; this.radio = true; this.transmite = false; this.vuelta = 0; this.cola = []; this.fichas = 3; this.t0 = Date.now(); }
  static hay() { return 'serial' in navigator; }
  static nombre(i) { return !i ? 'Sin elegir' : i.bt ? 'Bluetooth' : i.v ? 'USB ' + ({ 0x1a86: 'CH340', 0x0403: 'FTDI', 0x10c4: 'CP210x', 0x067b: 'PL2303' }[i.v] || i.v.toString(16).padStart(4, '0') + ':' + i.p.toString(16).padStart(4, '0')) : 'Puerto serie'; }
  static datos(puerto) { const i = puerto.getInfo(); return { v: i.usbVendorId || 0, p: i.usbProductId || 0, bt: i.bluetoothServiceClassId != null }; }
  static async elegir() { return EnlaceKiss.puerto = await navigator.serial.requestPort(); } // requiere un clic
  conectar() {}
  cerrar() { this.pararTx(); }
  iniciarTx() { const v = ++this.vuelta; this.tx = true; this.avisado = ''; this.lazo = this._lazo(v); }
  pararTx() {
    this.vuelta++; this.tx = this.transmite = false; this.cola.splice(0).forEach(x => x.no(new Error('Radio desconectada'))); clearTimeout(this.tc); this.tc = 0;
    this.lector?.cancel().catch(() => {}); this.despierta?.();
  }
  async _buscar() {
    const l = await navigator.serial.getPorts(), g = this.p.puerto, igual = x => { const d = EnlaceKiss.datos(x); return g && d.v === g.v && d.p === g.p && d.bt === g.bt; };
    if (EnlaceKiss.puerto && l.includes(EnlaceKiss.puerto)) return EnlaceKiss.puerto;
    return EnlaceKiss.puerto = l.find(igual) || null;
  }
  async _lazo(v) {
    const sigue = () => this.tx && v === this.vuelta; let antes = false;
    await this.previo; let libre; this.previo = new Promise(r => libre = r); // el puerto anterior debe cerrarse antes
    try {
      while (sigue()) {
        let puerto = null;
        try {
          puerto = await this._buscar();
          if (!puerto && !antes) try { puerto = await EnlaceKiss.elegir(); this.alPuerto(EnlaceKiss.datos(puerto)); } catch { if (sigue()) { this.tx = false; this.alFin('No se eligió ningún puerto. Hazlo en Preferencias → Elegir puerto.'); } return; }
          if (!sigue()) return;
          if (!puerto) throw new Error('No encuentro el equipo.');
          try { await puerto.open({ baudRate: +this.p.baudios, bufferSize: 4096 }); }
          catch { throw new Error('No se pudo abrir el puerto. Revisa que la radio esté encendida y que ningún otro programa lo use.'); }
          if (!sigue()) return;
          antes = true; this.avisado = ''; const kiss = new LectorKiss(l => this.alRecibir(l));
          this.escritor = puerto.writable.getWriter(); this.transmite = true;
          this.alTx('Radio conectada por ' + EnlaceKiss.nombre(EnlaceKiss.datos(puerto)) + '.');
          while (sigue() && puerto.readable) {
            this.lector = puerto.readable.getReader();
            try { for (;;) { const { value, done } = await this.lector.read(); if (done) break; kiss.bytes(value); } }
            catch (e) { if (!puerto.readable) throw new Error('Se perdió la conexión con la radio.'); } // errores de línea: se sigue leyendo
            finally { this.lector.releaseLock(); this.lector = null; }
          }
          if (sigue()) throw new Error('Se perdió la conexión con la radio.');
        } catch (e) {
          if (sigue()) { this.transmite = false; if (this.avisado !== e.message) this.alTx(e.message + ' Reintentando…', true); this.avisado = e.message; antes = true; }
        } finally {
          try { this.escritor?.releaseLock(); } catch {} this.escritor = null; await puerto?.close().catch(() => {});
        }
        if (sigue()) await new Promise(r => { this.despierta = r; setTimeout(r, 5000); });
      }
    } finally { libre(); }
  }
  // Ritmo prudente en el aire: 3 seguidos y luego uno cada 10 s. Es también el tope del firmware RadioFoundry.
  enviar(linea) {
    if (!this.transmite) return Promise.reject(new Error('Radio desconectada'));
    let trama; try { trama = AX25.kiss(AX25.armar(linea)); } catch (e) { return Promise.reject(e); }
    if (this.cola.length >= 6) return Promise.reject(new Error('Hay muchos paquetes en espera'));
    return new Promise((si, no) => { const x = { linea, trama, si, no, ack: /:(ack|rej)\w{1,5}$/.test(linea) }; const i = x.ack ? this.cola.findIndex(y => !y.ack) : -1; i < 0 ? this.cola.push(x) : this.cola.splice(i, 0, x); this._saca(); });
  }
  _saca() {
    if (this.tc || !this.cola.length || !this.transmite) return;
    const a = Date.now(), n = Math.floor((a - this.t0) / 10000); if (this.fichas >= 3) this.t0 = a; else if (n) { this.fichas = Math.min(3, this.fichas + n); this.t0 += n * 10000; }
    if (this.fichas < 1) { this.tc = setTimeout(() => { this.tc = 0; this._saca(); }, 10050 - (a - this.t0)); return; }
    this.fichas--; const x = this.cola.shift();
    this.escritor.write(x.trama).then(() => x.si(x.linea), () => x.no(new Error('La radio no aceptó el paquete')));
    this.tc = setTimeout(() => { this.tc = 0; this._saca(); }, 1500); // deja terminar la transmisión anterior
  }
}
