🌐 [Deutsch](App-einbinden) · **English** · [Español](Integrar-tu-App)

For developers. The wallet operator does not have to register anything for your own projects, and integration costs nothing. You do **not need your own wallet**: create your project on the hosted Orange-Bar. Ready-made code: [wallet.mintlylab.com/einbinden.html](https://wallet.mintlylab.com/einbinden.html).

The examples use the hosted wallet. With your [own instance](Self-Hosting), insert its address.

## Create a project

1. In the wallet, under **More** → **"＋ Create new project"**.
2. Under **"Allowed origins"**, enter your game's address (e.g. `https://deineapp.com`). Required for login.
3. Note down the **Project ID** and **secret**. The secret is shown only once and belongs only on your server. Lost it: "New secret".

The operator decides who may create projects (`ORANGE_BARKEEPER_MODE`). Project ID and secret are only valid on this wallet installation.

## Login

On the game page:

```html
<script src="https://wallet.mintlylab.com/sdk/orange-bar-sdk.js"></script>
<script>
  const ob = new OrangeBar('https://wallet.mintlylab.com', { projectId: 'proj_…' });
  const back = ob.checkLogin();               // after returning
  if (back?.code) fetch('/mein-login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: back.code }),
  });
  loginButton.onclick = () => ob.login();
</script>
```

On your server:

```js
const r = await fetch('https://wallet.mintlylab.com/api/app-login/token', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId: 'proj_…', secret: process.env.ORANGE_BAR_SECRET, code }),
});
if (!r.ok) throw new Error('Login failed');
const { address } = await r.json();           // verified wallet address
```

The code is valid for 120 seconds and only once. The redirect back only goes to registered origins, with `https` (except when testing on your own computer). If the player cancels, `checkLogin()` returns `{ error: 'cancelled' }`.

## Payments (SDK)

```js
const result = await ob.requestPayment({
  to: '0x…',            // the game's recipient address
  amountIota: '1.5',
  memo: 'Sword',
});
```

| `mode` | Behaviour |
|---|---|
| `'auto'` (default) | Popup, redirect if blocked |
| `'popup'` | Wallet in a window |
| `'redirect'` | The whole page switches to the wallet and back |

After a redirect, call `await ob.checkReturn()` when the page loads. The return target must be allowed on the project (or in `ORANGE_TRUSTED_APPS`). A request is valid for 10 minutes.

⚠️ **Only hand out goods after your server has checked.** Query `GET /api/pay/request/:id` and check `status` (`confirmed`), `projectId`, `to` and `amountNanos`. Redeem each request only once. Also check the transaction (`txDigest`) on-chain for recipient and amount.

Demo: `/demo/game.html` on the wallet.

### Gas for your players

Each project has its own **gas station** that you top up with IOTA. For project payments the player can "Get gas". You set "Gas per draw" (initially: 0.05 IOTA) and "Max draws per user" (initially: 1). To try it out, choose the `testnet` network.

### Appear in the app list

Optional and free: create `/.well-known/orange-bar.txt` with your Project ID on your website, then on the project select "Show publicly in the app list" and "Check and show". The wallet checks the file daily; if that fails for 7 days, the entry disappears.

## Popup access for your own apps

Only for apps that the wallet operator adds to `ORANGE_TRUSTED_APPS`. They can ask for the address and submit **transactions and messages** for signing, each with its own passkey confirmation.

1. `window.open('https://wallet.mintlylab.com/?connect_app=1', 'orange-bar', 'popup')`
2. Wallet → app: `{ type: 'orange-bar:ready' }`
3. App → wallet: `{ type: 'orange-bar:request', id, method, params }`
4. Wallet → app: `{ type: 'orange-bar:response', id, result }` or `error`

Methods: `connect`, `signTransaction`, `signMessage`. Check `event.origin` and `event.source` on every message. `connect` does not prove ownership of the address – for that, additionally have a one-time message signed.

Parameters, error codes and the path without `window.opener` (installed wallet): [docs/APP_CONNECT.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/APP_CONNECT.md) (German)

## Login for apps approved by the operator

With `ob.openWalletLogin({ api, returnUrl })` and `ob.checkLoginReturn()`. Your backend checks the response with its own secret. Details: [docs/EXTERNAL_APP_LOGIN.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/EXTERNAL_APP_LOGIN.md) (German) · [reference verifier](https://github.com/lohegrimmig/Orange-Bar/blob/main/contrib/app-login-verify/README.md) (German)
