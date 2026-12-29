🌐 [Deutsch](App-einbinden) · [English](Integrate-Your-App) · **Español**

Para desarrolladores. El operador de la wallet no tiene que registrar nada para tus proyectos, y la integración no cuesta nada. **No necesitas una wallet propia**: crea tu proyecto en la Orange-Bar alojada. Código listo: [wallet.mintlylab.com/einbinden.html](https://wallet.mintlylab.com/einbinden.html).

Los ejemplos usan la wallet alojada. Con una [instancia propia](Autoalojamiento), pon su dirección.

## Crear un proyecto

1. En la wallet, en **Más** → **«＋ Crear nuevo proyecto»**.
2. En **«Orígenes permitidos»**, introduce la dirección de tu juego (p. ej., `https://deineapp.com`). Obligatorio para el inicio de sesión.
3. Anota el **ID del proyecto** y el **secret**. El secret solo se muestra una vez y debe estar únicamente en tu servidor. Si lo pierdes: «New secret» (nuevo secret).

El operador decide quién puede crear proyectos (`ORANGE_BARKEEPER_MODE`). El ID del proyecto y el secret solo valen en esa instalación de la wallet.

## Inicio de sesión

En la página del juego:

```html
<script src="https://wallet.mintlylab.com/sdk/orange-bar-sdk.js"></script>
<script>
  const ob = new OrangeBar('https://wallet.mintlylab.com', { projectId: 'proj_…' });
  const back = ob.checkLogin();               // tras la vuelta
  if (back?.code) fetch('/mein-login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: back.code }),
  });
  loginButton.onclick = () => ob.login();
</script>
```

En tu servidor:

```js
const r = await fetch('https://wallet.mintlylab.com/api/app-login/token', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId: 'proj_…', secret: process.env.ORANGE_BAR_SECRET, code }),
});
if (!r.ok) throw new Error('Error al iniciar sesión');
const { address } = await r.json();           // dirección de wallet verificada
```

El código vale 120 segundos y una sola vez. Solo se vuelve a orígenes registrados, con `https` (salvo al probar en tu propio equipo). Si el jugador cancela, `checkLogin()` devuelve `{ error: 'cancelled' }`.

## Pagos (SDK)

```js
const result = await ob.requestPayment({
  to: '0x…',            // dirección del destinatario del juego
  amountIota: '1.5',
  memo: 'Espada',
});
```

| `mode` | Comportamiento |
|---|---|
| `'auto'` (estándar) | Popup; si se bloquea, redirección |
| `'popup'` | Wallet en una ventana |
| `'redirect'` | Toda la página pasa a la wallet y vuelve |

Tras una redirección, llama a `await ob.checkReturn()` al cargar la página. El destino de retorno debe estar autorizado en el proyecto (o en `ORANGE_TRUSTED_APPS`). Una solicitud es válida durante 10 minutos.

⚠️ **No entregues la mercancía hasta que tu servidor lo haya comprobado.** Consulta `GET /api/pay/request/:id` y comprueba `status` (`confirmed`), `projectId`, `to` y `amountNanos`. Canjea cada solicitud solo una vez. Comprueba además on-chain el destinatario y el importe de la transacción (`txDigest`).

Demo: `/demo/game.html` en la wallet.

### Gas para tus jugadores

Cada proyecto tiene su propia **Gas Station**, que recargas con IOTA. En los pagos del proyecto, el jugador puede usar «Obtener gas». Tú fijas «Gas por retiro» (inicial: 0,05 IOTA) y «Máx. retiros por usuario» (inicial: 1). Para probar, elige la red `testnet`.

### Aparecer en la lista de apps

Opcional y gratuito: crea en tu web `/.well-known/orange-bar.txt` con el ID de tu proyecto y después, en el proyecto, «Show publicly in the app list» (mostrar públicamente en la lista de apps) y «Check and show» (comprobar y mostrar). La wallet comprueba el archivo a diario; si falla durante 7 días, la entrada desaparece.

## Acceso por popup para tus propias apps

Solo para apps que el operador de la wallet incluya en `ORANGE_TRUSTED_APPS`. Pueden pedir la dirección y presentar **transacciones y mensajes** para firmar, cada uno con su propia confirmación con passkey.

1. `window.open('https://wallet.mintlylab.com/?connect_app=1', 'orange-bar', 'popup')`
2. Wallet → App: `{ type: 'orange-bar:ready' }`
3. App → Wallet: `{ type: 'orange-bar:request', id, method, params }`
4. Wallet → App: `{ type: 'orange-bar:response', id, result }` o `error`

Métodos: `connect`, `signTransaction`, `signMessage`. Comprueba `event.origin` y `event.source` en cada mensaje. `connect` no demuestra que se posea la dirección; para ello, haz firmar además un mensaje de un solo uso.

Parámetros, códigos de error y la vía sin `window.opener` (wallet instalada): [docs/APP_CONNECT.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/APP_CONNECT.md) (en alemán)

## Inicio de sesión para apps autorizadas por el operador

Con `ob.openWalletLogin({ api, returnUrl })` y `ob.checkLoginReturn()`. Tu backend verifica la respuesta con un secret propio. Detalles: [docs/EXTERNAL_APP_LOGIN.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/EXTERNAL_APP_LOGIN.md) (en alemán) · [Verificador de referencia](https://github.com/lohegrimmig/Orange-Bar/blob/main/contrib/app-login-verify/README.md) (en alemán)
