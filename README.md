# APRS Web CG

Cliente APRS que funciona en el navegador, con pantallas y lógica inspiradas en [APRSdroid](https://aprsdroid.org).
En línea: **https://aprs.charlygolf.com/**

> Solo para radioaficionados con licencia. Es una versión modificada y no oficial de APRSdroid.

## Qué hace

- **Hub, registro, mapa, mensajes y ficha de estación**, como en APRSdroid. En pantallas anchas, la lista y el mapa van lado a lado.
- **Internet (APRS-IS):** recepción cercana, mensajes con ACK y posición.
- **Radio:** TNC KISS por USB o Bluetooth clásico (SPP), directo desde el navegador, sin contraseña de APRS-IS ni servidor intermedio.
- **Posición:** manual, elegida en el mapa, GPS periódico o SmartBeaconing.
- Lee posiciones normales, comprimidas y Mic-E, objetos, ítems, clima y mensajes.

No funciona como iGate: lo recibido por radio no se reenvía a Internet.

## Equipos

| Equipo | Conexión | Estado |
|---|---|---|
| Baofeng DM-32UV con firmware basado en RadioFoundry | USB, CH340, 115200 | Probado: posición, mensajes y ACK con un Yaesu FT5D |
| Lanchonlh HG-UV98 | Bluetooth SPP | Probado: posición, mensajes y ACK con un Yaesu FT5D. [Guía](docs/HG-UV98.md) |
| Otros TNC KISS | USB o Bluetooth SPP | Deberían funcionar; se agradecen informes |

La radio necesita Web Serial: Chrome o Edge en el PC. Los TNC que solo tienen Bluetooth de baja energía (BLE) aún no están incluidos.

## Conectar una radio

1. Pon la radio en la frecuencia APRS de tu país, en FM, con KISS activado.
2. En Preferencias, elige **Radio, TNC (KISS)**, la velocidad y **Elegir puerto**.
3. Pulsa **Iniciar el seguimiento**.

El Hub envía hasta 3 paquetes seguidos y luego uno cada 10 segundos. Usa un SSID distinto al configurado en la radio.

## Instalar en un servidor

Ver [docs/INSTALACION.md](docs/INSTALACION.md). Para probar solo la interfaz, con datos de ejemplo:

```sh
python3 -m http.server 8000
```

Abre `http://127.0.0.1:8000`. Con `localhost`, en cambio, intenta usar los servicios reales.

## Estructura

| Ruta | Contenido |
|---|---|
| `index.html`, `aprsweb/app.js` | Pantallas, mensajes, reintentos y preferencias |
| `aprsweb/aprs.js` | Leer y armar paquetes APRS |
| `aprsweb/ax25.js` | Tramas AX.25 y KISS |
| `aprsweb/baliza.js` | GPS periódico y SmartBeaconing |
| `aprsweb/enlace-*.js` | Enlaces: servidor, radio KISS y demostración |
| `servidor/hub_api.py` | API de recepción, solo lectura |
| `servidor/hub_tx.py` | Transmisión por APRS-IS, una conexión por usuario |
| `pruebas/` | Pruebas del protocolo: `node pruebas/protocolo.js` |

## Pendiente

Módem AFSK por audio, Kenwood, TNC por BLE, instalación como aplicación (PWA) y notificaciones.

## Licencia y créditos

GPL v2 o posterior; ver [LICENSE](LICENSE). Sin ninguna garantía.

- Basado en [APRSdroid](https://github.com/ge0rg/aprsdroid), Copyright © 2009-2025 Georg Lukas (DO1GL). De ahí vienen los símbolos (`allicons.png`), el diseño de las pantallas, los reintentos y SmartBeaconing.
- Adaptación web: XQ2CG, 2026, con ayuda de Claude (Anthropic).
- [Leaflet](https://leafletjs.com) 1.9.4, licencia BSD de 2 cláusulas. Mapa © colaboradores de OpenStreetMap. Contorno costero de Natural Earth, dominio público.
- APRS® es marca registrada de Bob Bruninga (WB4APR). SmartBeaconing™ es de HamHUD Nichetronix.
