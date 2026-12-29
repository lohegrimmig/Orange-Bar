# Wallet-Zugang für eigene Apps (Popup)

Seit v1.6.0. Eine App öffnet die Wallet in einem Fenster und bekommt die Adresse oder eine Unterschrift zurück.
Damit kann sie beliebige Contract-Aufrufe unterschreiben lassen, nicht nur Zahlungen. Ausgeführt wird die
Transaktion von der App.

Fremde Spiele ohne Freigabe nutzen weiter [Projekt-Login und Zahlungen](EXTERNAL_APP_LOGIN.md).

## Freigeben

Die Adresse der App in der `.env` der Wallet ergänzen und die Wallet neu starten:

```env
ORANGE_TRUSTED_APPS=https://mintlylab.com,https://deineapp.com
```

Ein Secret oder ein eigener Server ist nicht nötig: Die Herkunft der App bestätigt der Browser.

## Ablauf

1. App: `window.open('https://wallet.deineapp.com/?connect_app=1', 'orange-bar', 'popup')`
2. Wallet → App: `{ type: 'orange-bar:ready' }` (nach jedem Laden, also eventuell mehrfach)
3. App → Wallet: `{ type: 'orange-bar:request', id, method, params }`
4. Wallet → App: `{ type: 'orange-bar:response', id, result }` oder `{ …, error: { code, message } }`

Die App muss bei jeder Nachricht `event.origin` und `event.source` prüfen und die Wallet als `targetOrigin` angeben.

| `method` | `params` | `result` |
|---|---|---|
| `connect` | – | `{ address }` |
| `signTransaction` | `{ address, network, txBytesB64 }` | `{ signatureB64 }` |
| `signMessage` | `{ address, messageB64 }` | `{ signatureB64 }` |

`network` ist `testnet`, `devnet` oder `mainnet`. Fehlercodes: `rejected` (abgelehnt), `untrusted` (App nicht
freigegeben), `failed`. Schließt der Nutzer das Fenster, kommt keine Antwort; die App prüft dafür `popup.closed`.

Browser erlauben neue Fenster nur direkt nach einem Klick. Lädt die App vorher Daten, braucht sie einen eigenen
Knopf „Orange Bar öffnen“.

`connect` beweist nicht, dass jemand die Adresse besitzt. Wer damit ein Konto auf einem Server öffnet, lässt
zusätzlich eine einmalige Nachricht mit `signMessage` unterschreiben und prüft sie dort.

## Ohne Verbindung zwischen den Fenstern

Ist die Wallet installiert, öffnet Android sie statt des Popups. `window.opener` fehlt dann. Darum hängt die App
dieselbe Anfrage zusätzlich ans Fragment (seit v1.6.1):

`/?connect_app=1#ob=<base64url(JSON { id, method, params, returnUrl })>`

Die Wallet leitet danach auf `returnUrl#ob_response=<base64url(JSON { id, result | error })>` weiter, aber nur, wenn
deren Herkunft in `ORANGE_TRUSTED_APPS` steht. Die App darf nur Antworten annehmen, deren `id` sie selbst gestartet hat.
Meldet sich das Popup nicht mit `orange-bar:ready`, ist ein geschlossenes Fenster kein Abbruch.

## Schutz

- Jede Unterschrift braucht den Passkey. Es gibt keine Dauerfreigabe.
- Vor dem Unterschreiben macht der Server einen Probelauf (`POST /api/wallet/tx/inspect`). Schlägt er fehl, gibt es
  keine Unterschrift. Das verhindert auch, dass eine Transaktion für ein anderes Netzwerk ausgegeben wird.
- Nachrichten, die mit „Orange-Bar“ beginnen, sind für die Wallet reserviert und werden nie für Apps unterschrieben.
- Unterschreiben geht nur mit Self-Custody.
