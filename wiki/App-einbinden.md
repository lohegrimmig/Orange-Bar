🌐 **Deutsch** · [English](Integrate-Your-App) · [Español](Integrar-tu-App)

Für Entwickler. Für eigene Projekte muss der Wallet-Betreiber nichts eintragen, und der Einbau kostet nichts. Du brauchst **keine eigene Wallet**: Leg dein Projekt auf der gehosteten Orange-Bar an. Fertiger Code: [wallet.mintlylab.com/einbinden.html](https://wallet.mintlylab.com/einbinden.html).

Die Beispiele nutzen die gehostete Wallet. Mit [eigener Instanz](Selbst-hosten) setzt du deren Adresse ein.

## Projekt anlegen

1. In der Wallet unter **Mehr** → **„＋ Neues Projekt erstellen“**.
2. Bei **„Erlaubte Herkünfte“** die Adresse deines Spiels eintragen (z. B. `https://deineapp.com`). Für den Login Pflicht.
3. **Projekt-ID** und **Secret** notieren. Das Secret wird nur einmal angezeigt und gehört nur auf deinen Server. Verloren: „Neues Secret“.

Wer Projekte anlegen darf, bestimmt der Betreiber (`ORANGE_BARKEEPER_MODE`). Projekt-ID und Secret gelten nur auf dieser Wallet-Installation.

## Login

Auf der Spielseite:

```html
<script src="https://wallet.mintlylab.com/sdk/orange-bar-sdk.js"></script>
<script>
  const ob = new OrangeBar('https://wallet.mintlylab.com', { projectId: 'proj_…' });
  const back = ob.checkLogin();               // nach der Rückkehr
  if (back?.code) fetch('/mein-login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: back.code }),
  });
  loginButton.onclick = () => ob.login();
</script>
```

Auf deinem Server:

```js
const r = await fetch('https://wallet.mintlylab.com/api/app-login/token', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId: 'proj_…', secret: process.env.ORANGE_BAR_SECRET, code }),
});
if (!r.ok) throw new Error('Login fehlgeschlagen');
const { address } = await r.json();           // geprüfte Wallet-Adresse
```

Der Code gilt 120 Sekunden und nur einmal. Zurück geht es nur zu eingetragenen Herkünften, mit `https` (außer beim Testen auf dem eigenen Rechner). Bricht der Spieler ab, liefert `checkLogin()` `{ error: 'cancelled' }`.

## Zahlungen (SDK)

```js
const result = await ob.requestPayment({
  to: '0x…',            // Empfängeradresse des Spiels
  amountIota: '1.5',
  memo: 'Schwert',
});
```

| `mode` | Verhalten |
|---|---|
| `'auto'` (Standard) | Popup, bei Blockade Redirect |
| `'popup'` | Wallet im Fenster |
| `'redirect'` | Ganze Seite wechselt zur Wallet und zurück |

Nach einem Redirect rufst du beim Laden der Seite `await ob.checkReturn()` auf. Das Rückkehrziel muss beim Projekt (oder in `ORANGE_TRUSTED_APPS`) freigegeben sein. Eine Anfrage gilt 10 Minuten.

⚠️ **Ware erst herausgeben, wenn dein Server geprüft hat.** Frage `GET /api/pay/request/:id` ab und prüfe `status` (`confirmed`), `projectId`, `to` und `amountNanos`. Löse jede Anfrage nur einmal ein. Prüfe zusätzlich die Transaktion (`txDigest`) on-chain auf Empfänger und Betrag.

Demo: `/demo/game.html` auf der Wallet.

### Gas für deine Spieler

Jedes Projekt hat eine eigene **Gas Station**, die du mit IOTA auflädst. Bei Projekt-Zahlungen kann der Spieler „Gas holen“. Du legst „Gas pro Bezug“ (Start: 0,05 IOTA) und „Max. Bezüge pro Nutzer“ (Start: 1) fest. Zum Ausprobieren das Netzwerk `testnet` wählen.

### In der App-Liste erscheinen

Optional und kostenlos: Auf deiner Webseite `/.well-known/orange-bar.txt` mit deiner Projekt-ID anlegen, dann beim Projekt „Öffentlich in der App-Liste zeigen“ und „Prüfen und zeigen“. Die Wallet prüft die Datei täglich; klappt das 7 Tage lang nicht, verschwindet der Eintrag.

## Popup-Zugang für eigene Apps

Nur für Apps, die der Betreiber der Wallet in `ORANGE_TRUSTED_APPS` einträgt. Sie können die Adresse erfragen und **Transaktionen und Nachrichten** zur Unterschrift vorlegen, jede mit eigener Passkey-Bestätigung.

1. `window.open('https://wallet.mintlylab.com/?connect_app=1', 'orange-bar', 'popup')`
2. Wallet → App: `{ type: 'orange-bar:ready' }`
3. App → Wallet: `{ type: 'orange-bar:request', id, method, params }`
4. Wallet → App: `{ type: 'orange-bar:response', id, result }` oder `error`

Methoden: `connect`, `signTransaction`, `signMessage`. Prüfe bei jeder Nachricht `event.origin` und `event.source`. `connect` beweist keinen Besitz der Adresse – dafür zusätzlich eine einmalige Nachricht signieren lassen.

Parameter, Fehlercodes und der Weg ohne `window.opener` (installierte Wallet): [docs/APP_CONNECT.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/APP_CONNECT.md)

## Login für vom Betreiber freigegebene Apps

Mit `ob.openWalletLogin({ api, returnUrl })` und `ob.checkLoginReturn()`. Dein Backend prüft die Antwort mit einem eigenen Secret. Details: [docs/EXTERNAL_APP_LOGIN.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/EXTERNAL_APP_LOGIN.md) · [Referenz-Verifier](https://github.com/lohegrimmig/Orange-Bar/blob/main/contrib/app-login-verify/README.md)
