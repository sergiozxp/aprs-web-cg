// Cuándo enviar la posición. Traducción de SmartBeaconing.scala y PeriodicGPS.scala de APRSdroid,
// (C) Georg Lukas DO1GL. GPL v2 o posterior. SmartBeaconing(TM) de HamHUD Nichetronix.
// Una posición: { lat, lon, vel (m/s), rumbo (grados o null), alt, prec, ts }
const Baliza = {
  angulo(a, b) { const d = Math.abs(a - b) % 360; return d <= 180 ? d : 360 - d; },
  metros: (a, b) => APRS.distancia(a.lat, a.lon, b.lat, b.lon)[0] * 1000,
  // Completa velocidad y rumbo cuando el navegador no los entrega
  completar(n, a) {
    if (!a) return { ...n, vel: n.vel ?? 0 };
    const d = Baliza.metros(a, n), t = (n.ts - a.ts) / 1000, mueve = d > Math.max(10, (n.prec || 0) / 2);
    const vel = n.vel ?? (t > 0 && mueve ? d / t : 0);
    return { ...n, vel, rumbo: n.rumbo ?? (mueve ? APRS.distancia(a.lat, a.lon, n.lat, n.lon)[1] : vel ? a.rumbo : null) };
  },
  ritmo(vel, c) { // segundos entre balizas según la velocidad
    const r = c.sbRapida / 3.6, l = c.sbLenta / 3.6;
    return vel <= l ? +c.sbRitmoLento : vel >= r ? +c.sbRitmoRapido : Math.trunc(+c.sbRitmoRapido + (c.sbRitmoLento - c.sbRitmoRapido) * (r - vel) / (r - l));
  },
  curva(n, u, c) {
    const t = (n.ts - u.ts) / 1000;
    if (n.rumbo == null || !(n.vel > 0)) return false;
    if (u.rumbo == null) return n.vel > c.sbLenta / 3.6 && t >= c.sbTiempoGiro;
    return t >= c.sbTiempoGiro && Baliza.angulo(n.rumbo, u.rumbo) > +c.sbGiroMin + c.sbPendiente / (n.vel * 2.23693629);
  },
  toca(modo, n, u, c) { // n = posición actual, u = última enviada
    if (!u) return true;
    const t = (n.ts - u.ts) / 1000, d = Baliza.metros(u, n);
    if (modo === 'smart') return Baliza.curva(n, u, c) || t >= Baliza.ritmo(Math.max(t > 0 ? d / t : 0, n.vel || 0), c);
    if (modo === 'periodica') return t >= c.intervalo * 60 && d >= c.distancia * 1000;
    return c.auto && t >= Math.max(10, c.intervalo) * 60; // fija: nunca más seguido que cada 10 min
  }
};
