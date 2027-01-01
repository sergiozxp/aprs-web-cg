# Cambios

## 6.2 (2027-01-01)
- En teléfonos, un aviso que aparece una sola vez: la página está pensada para PC y necesita Internet; en terreno o sin conexión conviene APRSdroid.

## 6.1 (2027-01-01)
- La barra superior muestra el nombre junto a cada icono. En pantallas angostas quedan solo los iconos.

## 6.0 (2027-01-01)
- Avisos de mensajes: sonido, notificación del sistema si estás en otra ventana o pestaña, y cantidad de conversaciones sin leer en el título.
- Filtro de paquetes con la sintaxis de APRS-IS: `r a m p b o t d e g u`, con `-` para excluir. Se suma a las estaciones cercanas. Con radio 0 queda solo el filtro. Requiere el `hub_api.py` nuevo.
- `pruebas/filtro.py`.

## 5.3 (2026-12-31)
- Probada la Lanchonlh HG-UV98 por Bluetooth SPP: posición, mensajes y ACK con un FT5D. Guía en `docs/HG-UV98.md`.
- El código del equipo Mic-E (`_3`) también se quita cuando la trama trae bytes de control al final.

## 5.2 (2026-12-31)
- La ventana «Enviar un mensaje a…» indica dónde se escribe el texto, y el cursor queda listo en ese campo.

## 5.1 (2026-12-31)
- El comentario de las estaciones Mic-E ya no muestra el código del equipo, como el `_3` del FT5D.
- Enlace al código fuente en "Acerca de".

## 5.0 (2026-12-31)
- Radio por TNC KISS, USB o Bluetooth SPP. Probado con una DM-32UV y un FT5D.

## 4.0 (2026-12-31)
- Baliza automática, GPS periódico, SmartBeaconing, posición en el mapa y precisión reducida.

## 3.1 (2026-12-31)
- La recepción es automática; el seguimiento parte detenido.

## 3.0 (2026-12-31)
- Mensajes con ACK y posición por APRS-IS, con conexión propia por usuario.

## 1.0 (2026-12-31)
- Recepción real desde un colector APRS-IS.
