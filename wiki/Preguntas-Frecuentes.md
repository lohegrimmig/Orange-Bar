🌐 [Deutsch](FAQ) · [English](FAQ-English) · **Español**

## Mi dispositivo no puede crear una wallet (sin PRF)

En el modo estándar no bastan las passkeys: hace falta **PRF**. Si falta en el PC, la página de inicio de sesión muestra arriba del todo un aviso con un código QR para el móvil. Opciones:

- Abre la página en el móvil (Safari desde iOS 18 o un Chrome actual).
- Actualiza Windows a 24H2 o posterior.
- En el PC, usa la extensión IOTA Wallet.
- Pregunta al operador por el [modo Custodial](Modos-de-Wallet).

## ¿Tengo que confirmar dos veces?

Puede ocurrir al crear la cuenta, sobre todo en el iPhone. Es normal.

## «No matching passkey» (no hay ninguna passkey que coincida)

Revisa el nombre de usuario o deja el campo vacío y elige una passkey de este dispositivo.

## «Not enough balance for the amount plus gas» (saldo insuficiente para el importe y el gas)

Al importe se suma la comisión de red. Recarga saldo; en los pagos de juegos puede que haya «Obtener gas».

## Mi saldo ha desaparecido

Comprueba la **red** (arriba a la derecha). La dirección es la misma en todas, el saldo y los NFT no.

## «No encrypted key for this passkey on this device» (no hay clave cifrada para esta passkey)

Estás usando una passkey para la que no hay ninguna clave de wallet guardada. Usa la passkey con la que creaste la wallet. La otra la habilitas en *Más → Tus dispositivos y passkeys* con «Activar envío». Consulta [Recuperación](Primeros-Pasos#recuperación).

## He perdido mi passkey

Si tienes otra passkey que pueda enviar, inicia sesión con ella. Si guardaste la clave privada, impórtala en la IOTA Wallet. Si quieres seguir usando Orange-Bar, crea una cuenta nueva **sin** importar y envía tu saldo desde la IOTA Wallet a la nueva dirección. Se rechaza la importación en una cuenta nueva de la misma Orange-Bar («Für dieses Wallet gibt es hier schon ein Konto», es decir, ya existe aquí una cuenta para esta wallet). Sin una passkey que pueda enviar y sin la clave, en el modo estándar el saldo se pierde.

## Tras una actualización veo la interfaz antigua

**Cierra por completo** la pestaña o la app y vuelve a abrirla. Si no sirve, borra los datos del sitio web.

## Juego: «Diese Herkunft ist für das Projekt nicht freigegeben» (este origen no está autorizado para el proyecto)

La dirección del proyecto debe coincidir exactamente: con `https://`, sin ruta.

## Juego: «Projekt-ID oder Secret falsch» (ID del proyecto o secret incorrectos)

Genera en el proyecto un «New secret» (nuevo secret) y regístralo en tu servidor.

## Juego: tras el pago, el jugador se queda en la wallet

En modo redirección, la dirección de retorno debe estar en el proyecto o en `ORANGE_TRUSTED_APPS`.

## «This app is not approved for this wallet» (esta app no está autorizada para esta wallet)

El operador debe añadir la app a `ORANGE_TRUSTED_APPS` y reiniciar la wallet.

## El servidor no arranca por la clave maestra

En producción no se genera ninguna clave: define `ORANGE_MASTER_KEY`. Si la clave no corresponde a los datos, usa la clave original.

## ¿Debo alojar Orange-Bar yo?

Normalmente no. A usuarios y juegos les basta con [wallet.mintlylab.com](https://wallet.mintlylab.com). Cuándo merece la pena está en [Autoalojamiento](Autoalojamiento#te-conviene).
