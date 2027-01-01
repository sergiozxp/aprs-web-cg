# HG-UV98 por Bluetooth (Windows)

## Radio

| Menú | Ajuste | Valor |
|---|---|---|
| — | Línea A | Frecuencia APRS local (144.390 en Chile) |
| 01.04 | W/N | W |
| 04.01, 04.02 | CALL, SSID | Tu indicativo, con un SSID distinto del que usa APRS Web CG |
| 05.01, 05.02, 05.03 | Balizas automáticas | OFF |
| 06.02, 06.04 | Digipeater | OFF |
| 07.01 | Data Output A | KISS Hex |
| 07.02 | Data Output B | OFF |
| 07.03 | Bluetooth | ON |
| 08.01 | APRS RX | CH A |
| 08.02 | APRS TX | CH A (con BT no transmite por radio) |

## Windows

1. Apaga el Bluetooth del teléfono que usaba la radio.
2. Win + R, `DevicePairingWizard.exe`. La radio aparece con su indicativo y SSID. Si pide código, 1234.
3. Win + R, `control bthprops.cpl,,2`, pestaña COM Ports. Si no hay un puerto saliente de la radio: Add, Outgoing, Browse, elige la radio, servicio SPP, OK.

## APRS Web CG (Chrome o Edge)

1. Preferencias, Protocolo: Radio, TNC (KISS).
2. Elegir puerto: la radio o su COM.
3. Iniciar el seguimiento. Si Windows muestra el aviso «Add a device», acéptalo: la conexión espera hasta entonces.

Las balizas propias de la radio también aparecen en el Hub.
