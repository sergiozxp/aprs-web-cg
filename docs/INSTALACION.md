# Instalación en un servidor

La página necesita HTTPS: sin él, el navegador no permite GPS ni puertos serie.

## 1. Página

Copia `index.html`, `aprsweb/` y `LICENSE` a, por ejemplo, `/var/www/aprs-web/`. `servidor/nginx-portada.conf` muestra cómo publicarla en la raíz de un sitio que ya tiene otro contenido.

`aprsweb/app.js` usa los servicios reales solo en `charlygolf.com` y `localhost`, y datos de ejemplo en otros dominios. **Cambia la constante `DEMO` por tu dominio.** El modo de radio también depende de ella.

## 2. Recepción (`hub_api.py`)

Lee una base SQLite que otro programa llena desde APRS-IS. Requiere Python 3.9 o posterior, sin dependencias.

- `packets(id, received_at, source, latitude, longitude, symbol_table, symbol_code, raw_packet)`, con `id` creciente.
- `station_current` y `position_history`: las mismas columnas, con `packet_id` en vez de `id`. La primera guarda una fila por estación; la segunda necesita un índice por `(source, received_at)`.
- `received_at` es texto con el formato `2026-12-31T18:36:33+00:00`.

`filtro` acepta la sintaxis de APRS-IS, pero solo alcanza lo que recibe ese colector.

El colector no está incluido. Ajusta `User=` y `APRS_DB` en `aprs-hub.service`, y agrega `nginx-hub.conf`.

## 3. Transmisión (`hub_tx.py`)

Opcional. Cada usuario entra con su indicativo y su passcode, y tiene su propia conexión a APRS-IS.

1. Copia `hub_tx.py` a `/opt/aprs-hub/` y `bloqueados.txt` a `/etc/aprs-hub/`.
2. En `aprs-hub-tx.service`, agrega `HUB_ORIGEN=https://tu-dominio` y tu lista `HUB_RESERVADOS`.
3. Agrega `nginx-hub-tx.conf`. `X-Real-IP` debe llevar la IP real del visitante.

**Ten presente:** el passcode de APRS-IS se calcula a partir del indicativo, así que no prueba la identidad de nadie. Por eso el servicio limita los envíos, registra hora, indicativo, IP y paquete durante 30 días, y permite bloquear. Quien lo publica responde por ese registro: avisa a tus usuarios.

## Puertos

`18098` recepción y `18099` transmisión, ambos solo en `127.0.0.1`.
