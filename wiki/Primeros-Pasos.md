🌐 [Deutsch](Erste-Schritte) · [English](Getting-Started) · **Español**

Para usuarios. Abre **[wallet.mintlylab.com](https://wallet.mintlylab.com)**. Ahí funciona la Orange-Bar alojada; no tienes que operar nada tú. Si alguien opera su propia Orange-Bar, esa persona te dará la dirección. Las cuentas solo valen para la dirección en la que las creaste.

## Crear una wallet

1. Abre la wallet y elige un **nombre de usuario** (3–32 caracteres: a–z, 0–9, punto, guion bajo, guion).
2. Toca **«Crear cuenta con passkey»** y confirma con la cara, la huella digital o el código del dispositivo.
3. Puede que tengas que confirmar una vez más («Confirm once more», confirmar otra vez). En el iPhone es normal.

En el modo estándar tu dispositivo debe admitir **passkey PRF**. La pantalla de inicio de sesión lo comprueba y te muestra el resultado. Si no funciona, consulta las [preguntas frecuentes](Preguntas-Frecuentes).

**Usar una wallet IOTA existente:** antes de crear la cuenta, despliega «Use an existing IOTA wallet (optional)» (usar una wallet IOTA existente, opcional) y pega la clave privada (`iotaprivkey1…`, solo Ed25519). La dirección sigue siendo la misma. Esto solo es posible para una cuenta **nueva**.

**Instalar como app:** Android: «Añadir a pantalla de inicio». iPhone: Compartir → «Añadir a pantalla de inicio».

## Iniciar sesión

Toca **«Ya tengo una passkey»**. Si ninguna passkey coincide, revisa el nombre de usuario o deja el campo vacío y elige una passkey de este dispositivo.

## Recibir y enviar

- **Recibir:** la pestaña muestra tu dirección con un código QR, para copiarla o compartirla.
- **Enviar:** elige arriba **IOTA** o **NFT**, introduce la dirección de destino (y el importe) y toca **«Confirmar con passkey y enviar»**.
- Para la comisión de red (gas) necesitas algo de saldo.
- **Red:** la píldora de arriba a la derecha o *Más → Red*. En Testnet el dinero es solo para probar. **Mainnet es IOTA real.**

## NFT

- En la pestaña **NFT**, toca un NFT para enviarlo (o usa **Enviar → NFT**).
- **Destruir:** marca la casilla «Send to burn address (destroy NFT)» (enviar a la dirección de quema, destruir el NFT). La wallet vuelve a preguntar.
- **Destruir varios:** «Destroy several …» (destruir varios), marca hasta 50 NFT y toca «Destroy marked NFTs» (destruir los NFT marcados).

⚠️ Los NFT destruidos se pierden **para siempre**.

## Móvil y PC

Si tu PC no puede usar una passkey con PRF, usa allí la extensión de navegador **IOTA Wallet** (Chrome, Edge, Brave). Así tienes la misma dirección en ambos:

- **De Orange-Bar al PC:** *Más → Seguridad → «Show private key»* (mostrar clave privada) e impórtala en la IOTA Wallet.
- **De la IOTA Wallet a Orange-Bar:** pega su clave privada al crear una cuenta nueva (ver arriba).

⚠️ Quien tenga tu clave privada puede vaciar toda tu wallet, incluso sin passkey. No la compartas nunca y no hagas capturas de pantalla.

## Recuperación

**Haz una copia de seguridad de tu wallet antes de que pase algo.** En el modo estándar el servidor no puede recuperarla.

- **Passkey sincronizada** (p. ej., mediante el Llavero de iCloud, Bitwarden o Proton Pass): que llegue a tu dispositivo nuevo y que allí admita PRF depende del dispositivo y del gestor de passkeys.
- **Guarda la clave privada en un lugar seguro** (ver arriba). Con ella puedes volver a acceder a tu saldo mediante la IOTA Wallet. No se puede importar en una cuenta nueva de la **misma** Orange-Bar mientras la cuenta antigua siga existiendo allí: cada dirección solo puede pertenecer a una cuenta en ella.
- **Otra passkey** (*Más → Tus dispositivos y passkeys → «＋ Añadir otro dispositivo»*): confirma con la passkey nueva y con una que ya pueda enviar. Después, la nueva también podrá enviar si admite PRF. Si en la lista aparece **«Solo puede iniciar sesión, aún no puede enviar»**, toca **«Activar envío»**. Para eso todavía necesitas la passkey antigua, así que hazlo a tiempo. La última passkey y la única que puede enviar no se pueden eliminar.

## Dos factores (2FA)

*Más → Seguridad → Autenticación de dos factores*: escanea el código QR con una app de autenticación (p. ej., Google Authenticator, Aegis, 1Password) e introduce el primer código. Después, cada inicio de sesión requiere además el código. Para desactivarla necesitas un código actual.

## Notificaciones

*Más → Seguridad → Notificaciones*: notificación push en el dispositivo cuando entra un pago.
