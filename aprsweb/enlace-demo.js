// Enlace de ejemplo. Todo enlace real (APRS-IS, KISS, AFSK) tendrá esta misma forma:
//   conectar(), enviar(linea), cerrar(), alRecibir(linea), alEstado(conectado, texto)
class EnlaceDemo {
  constructor(p) { this.p = p; this.t = []; this.paso = 0; this.transmite = false; }
  iniciarTx() { this._luego(500, () => { this.transmite = true; this.alTx('Seguimiento iniciado (simulado).'); }); }
  pararTx() { this.transmite = false; }
  conectar() {
    this.alEstado(false, 'Conectando a ' + this.p.servidor + ' (simulado)…');
    this._luego(900, () => { this.alEstado(true, 'Conectado (simulado)'); this._sig(); });
  }
  cerrar() { this.t.forEach(clearTimeout); this.t = []; }
  _luego(ms, f) { this.t.push(setTimeout(f, ms)); }
  _sig() { this._luego(7000, () => { this._trafico(); this._sig(); }); }
  _trafico() {
    const n = this.paso++, r = EnlaceDemo.RUTA;
    if (n % 2 === 0) { const k = 4 + (n / 2) % (r.length - 4); this.alRecibir(APRS.posicion('DEMO1-9', 'WIDE1-1,WIDE2-1', r[k][0], r[k][1], '/>', '095/043Móvil Ruta 41')); }
    else this.alRecibir(EnlaceDemo.LINEAS[2 + (n >> 1) % 6][1]);
  }
  async enviar(linea) { this._simular(linea); return linea; }
  _simular(linea) {
    const m = APRS.leer(linea);
    if (!m || m.tipo !== 'mensaje' || m.clase !== 'msg' || m.para === 'DEMO4-9') return; // DEMO4-9 nunca responde: muestra los reintentos
    this._luego(2500, () => this.alRecibir(APRS.mensaje(m.para, '', m.de, 'ack' + m.num)));
    this._luego(6000, () => this.alRecibir(APRS.mensaje(m.para, '', m.de, 'Recibido, 73 (respuesta de ejemplo)', String(100 + this.paso++))));
  }
}
EnlaceDemo.RUTA = [[-29.905,-71.245],[-29.912,-71.215],[-29.925,-71.18],[-29.938,-71.14],[-29.95,-71.1],[-29.962,-71.06],[-29.972,-71.01],[-29.979,-70.96],[-29.99,-70.91],[-30,-70.86],[-30.013,-70.8],[-30.03,-70.73]];
{ // [minutos atrás, línea]. Indicativos DEMO ficticios.
  const P = APRS.posicion, W = 'WIDE1-1', yo = 'XQ2CG-10', R = EnlaceDemo.RUTA;
  EnlaceDemo.LINEAS = [
    [118, P('DEMO7-13', 'TCPIP*', -30.601, -71.199, '/_', '180/004g006t064r000h58b10142 Meteo')],
    [64, P('DEMO8-1', 'WIDE2-1', -30.256, -71.493, '/s', 'Embarcación en Tongoy')],
    [47, P('DEMO2-1', 'TCPIP*', -29.903, -71.249, '/-', '145.500MHz QTH La Serena')],
    [38, P('DEMO3', 'WIDE2-1', -30.11, -71.16, '/#', '144.390MHz Digi W2')],
    [24, P('DEMO5-10', 'TCPIP*', -29.968, -71.325, 'I&', 'iGate RX/TX 144.390')],
    [17, P('DEMO4-9', 'WIDE1-1*', -30.197, -71.425, '/k', '012/031Camioneta')],
    [12, 'DEMO3>APZWCG,TCPIP*:;REUNION  *311500z' + APRS.coord(-29.943, -71.29, '\\/') + '146.520MHz Junta club'],
    [9, P('DEMO6-7', W, -30.032, -70.712, '/[', 'Portátil en Vicuña')],
    ...R.slice(0, 5).map((c, i) => [22 - i * 5, P('DEMO1-9', W, c[0], c[1], '/>', '095/043Móvil Ruta 41')]),
    [55, APRS.mensaje('DEMO2-1', 'TCPIP*', yo, 'Hola, te copio bien por el digi', '41')],
    [31, APRS.mensaje('DEMO6-7', W, yo, 'Subiendo al cerro, QRV en 145.500', '7')],
    [3, APRS.mensaje('DEMO1-9', W, yo, 'Llego en 20 minutos', '12')]
  ];
}
