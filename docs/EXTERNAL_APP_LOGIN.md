# Externe Apps mit Orange-Bar anbinden

> 🎮 **Du willst die Wallet in deine App oder dein Spiel einbauen?** Nimm die einfache Anleitung
> mit fertigem Code: `https://<ORANGE-BAR-HOST>/einbinden.html`. Hier stehen die technischen Einzelheiten.

Orange-Bar kann als **Passkey-Wallet** für Drittanbieter-Apps dienen. Die App leitet den Nutzer zur Wallet weiter; nach **Passkey-Login** und **expliziter Bestätigung** im Banner kehrt der Nutzer mit signierten Query-Parametern zur App zurück.

## 0. Fremde Spiele: Login mit eigenem Projekt (ohne Server-Eintrag)

Für alle Spiele, die nicht vom Betreiber der Wallet stammen. Der Betreiber muss nichts in die
`.env` eintragen; Abschnitte 1–7 gelten nur für seine eigenen Apps.

**Einrichten (Spielbetreiber):** In der Wallet unter **Mehr → Barkeeper** ein Projekt anlegen,
unter „Erlaubte Herkünfte“ die Adresse des Spiels eintragen (z. B. `https://mein-spiel.example`,
Pflicht für den Login) und Projekt-ID und Secret notieren. Secret verloren: „Neues Secret“.

**Spielseite:**

```html
<script src="https://<ORANGE-BAR-HOST>/sdk/orange-bar-sdk.js"></script>
<script>
  const ob = new OrangeBar('https://<ORANGE-BAR-HOST>', { projectId: 'proj_…' });
  const back = ob.checkLogin();               // nach der Rückkehr
  if (back?.code) fetch('/mein-login', {       // an den EIGENEN Server
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: back.code }),
  });
  loginButton.onclick = () => ob.login();     // Spieler zur Wallet schicken
</script>
```

**Server des Spiels** (Secret nie in die Spielseite einbauen):

```js
const r = await fetch('https://<ORANGE-BAR-HOST>/api/app-login/token', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId: 'proj_…', secret: process.env.ORANGE_BAR_SECRET, code }),
});
if (!r.ok) throw new Error('Login fehlgeschlagen');
const { address } = await r.json();           // geprüfte Wallet-Adresse → eigene Session anlegen
```

Danach funktionieren Zahlungen wie gewohnt mit `ob.requestPayment(…)`; jede bestätigt der
Spieler mit seinem Passkey.

| Regel | Warum |
|---|---|
| Rückkehr nur zu eingetragenen Herkünften, `https` Pflicht (außer `localhost`) | Kein offener Redirect; leere Liste sperrt den Login |
| Code gilt 120 s, einmal, nur für dieses Projekt und nur mit Secret | Ein abgefangener Link reicht nicht |
| `state` (macht das SDK) | Schutz vor untergeschobenen Logins |
| Die Wallet zeigt die geprüfte Adresse und startet den Passkey erst nach einem Tipp | Projektnamen sind frei wählbar |

Lehnt der Spieler ab, liefert `checkLogin()` `{ error: 'cancelled' }`. Nicht enthalten: Mint-,
Burn- und Signatur-Anfragen; die bleiben freigegebenen Apps vorbehalten. Wer Projekte anlegen
darf, regelt `ORANGE_BARKEEPER_MODE` (`open` = jedes Wallet-Konto).

---

## Zwei Deployment-Varianten

| | **Upstream** (`main`) | **ILF-Wallet-Fork** (z. B. `wallet.mintlylab.com`) |
|---|-------------|------------------|
| Query | `?app_login=1&api=…&return=…` | gleich |
| UI | `#app-login-banner`, „Mit App verbinden“ | ILF-Banner, „Verbindung abschließen“ |
| Server (nach Banner) | `POST /api/auth/external/login/prepare` → `confirm` | `POST /api/ilf/shop-link/complete` |
| `api`-URL | `https://meine-app.de/api` | ILF: `…/api/shop/orange-bar/link/<id>` **oder** Mintly: `https://meine-app.de/api` |

**Wichtig:** `public/app.js` und die Server-Route gehören zusammen. Ein reines Überschreiben von `app.js` aus `main` auf einem ILF-Server (oder umgekehrt) führt zu schwarzem Bildschirm, fehlenden Bannern oder „Engine-API-Pfad ist ungültig“.

Reine **`main`-Deployments** folgen ab „Upstream-Ablauf“. ILF-Forks: `contrib/ilf-mintly-bridge/README.md` und `server/lib/mintlyShopLink.js`.

---

## 1. Redirect zur Wallet

```
https://<ORANGE-BAR-HOST>/?app_login=1&api=<APP_API_BASE>&return=<APP_RETURN_URL>
```

| Parameter | Beispiel | Regeln |
|-----------|----------|--------|
| `app_login` | `1` | Pflicht |
| `api` | `https://iotabridge.example.com/api` | HTTPS (Prod); Origin in `ORANGE_TRUSTED_APPS`; Pfad typisch `/api` |
| `return` | `https://iotabridge.example.com/login` | Ziel nach Login; Origin erlaubt |

---

## 2. Nutzerseite (zwei Schritte)

1. **Passkey** in Orange-Bar (Session-Cookie).
2. **Banner bestätigen** — ohne diesen Schritt bleibt der Nutzer in der Wallet (erwartetes Verhalten).

---

## 3. Upstream-Ablauf (`/api/auth/external`)

### Prepare

`POST /api/auth/external/login/prepare` (Session erforderlich)

```json
{
  "appApiBase": "https://meine-app.de/api",
  "appReturnUrl": "https://meine-app.de/callback",
  "mode": "login"
}
```

Der Server ruft `POST {appApiBase}/auth/wallet/challenge` mit `{ "address": "0x…" }` auf.

### Confirm

`POST /api/auth/external/login/confirm` mit WebAuthn-`response`. Antwort enthält `redirect` mit `ob_login`, `ob_address`, `ob_nonce`, `ob_attest`/`ob_exp` (Non-Custodial) oder `ob_signature` (Custodial).

HMAC-Payload (Non-Custodial) – zwei Versionen, siehe Abschnitt 4a:

- **v2** (App steht in `ORANGE_APP_LOGIN_SECRETS`): `orange-bar-app-login-v2\n<app-origin>\n<address lower case>\n<nonce>\n<exp unix>` mit dem Secret dieser App; zusätzlich `ob_attest_v=2` und `ob_aud=<app-origin>`.
- **v1** (Übergang): `<address lower case>:<nonce>:<exp unix>` mit dem gemeinsamen `ORANGE_MINTLY_LOGIN_SECRET`.

**Was die Attestation garantiert (seit v1.2.4):** Orange-Bar bestätigt nur Adressen, deren
Besitz beim Wallet-Setup per Signatur nachgewiesen wurde – der Server leitet die Adresse
selbst aus dem Public Key ab. Vor v1.2.4 konnte ein Nutzer eine fremde Adresse
registrieren, und die Attestation hätte sie als seine bestätigt. Apps, die Konten über die
Adresse zuordnen, sollten Logins mit Attestationen aus der Zeit vor dem Update entsprechend
kritisch sehen.

---

## 4. App-Backend nach Redirect

1. Query-Parameter auswerten (ggf. `sessionStorage` vor SPA-Start).
2. Challenge/Nonce prüfen, Attest oder Signatur verifizieren, Session ausstellen.

`ORANGE_MINTLY_LOGIN_SECRET` auf **Wallet und App** identisch.

**Anforderungen an das Secret (seit v1.2.4):**

- Pflicht für den Login im Non-Custodial-Modus – es gibt **keinen** Fallback mehr auf
  `ORANGE_MASTER_KEY`. Fehlt es, warnt der Server beim Start und der Login antwortet mit
  einem Fehler.
- Mindestens 32 Zeichen, z. B. `openssl rand -hex 32`.
- Darf **nicht** gleich `ORANGE_MASTER_KEY` sein. Das Secret wird mit der App geteilt;
  der Master-Key verschlüsselt alle Wallet-, Stations- und TOTP-Schlüssel des Servers und
  darf den Server nie verlassen.
- Wer bisher ohne eigenes Secret gearbeitet hat, hat der App faktisch den Master-Key
  gegeben: neues Secret auf beiden Seiten setzen **und** den Master-Key rotieren.

---

## 4a. Eigenes Secret pro App (v2, seit v1.2.5)

**Problem mit v1:** Alle Apps teilen dasselbe `ORANGE_MINTLY_LOGIN_SECRET`, und die
Attestation sagt nicht, für welche App sie gilt. Wer das Secret von **einer** App erbeutet
(Backup, Log, kompromittierter Server), kann sich bei **allen** Apps als beliebige Adresse
anmelden. Außerdem lässt sich eine Attestation für App A innerhalb von 120 s bei App B
einlösen, falls B die Nonce nicht streng prüft.

**v2:** Jede App bekommt ein eigenes Secret, und die Origin der Rückkehr-URL (`ob_aud`)
steht im HMAC. Die Wallet wählt das Verfahren automatisch pro App: steht die Origin in
`ORANGE_APP_LOGIN_SECRETS`, gibt es v2, sonst v1. Beim Start loggt der Server, welche
vertrauten Apps noch v1 nutzen.

Prüfen in der App: Referenz-Verifier für Node und Python in
[`contrib/app-login-verify/`](../contrib/app-login-verify/). Die App muss dabei
`ob_aud == eigene Origin` prüfen und die Nonce selbst verbrauchen.

### Umstellung ohne Ausfall (App für App)

1. Pro App ein neues Secret erzeugen: `openssl rand -hex 32`. Es muss sich vom
   gemeinsamen Secret und von den anderen Apps unterscheiden.
2. **App zuerst:** v2-Prüfung mit dem neuen Secret einbauen und v1 mit dem alten Secret
   vorerst weiter annehmen (`secretV2` + `secretV1` im Verifier). Deployen.
3. **Dann die Wallet:** `origin=secret` in `ORANGE_APP_LOGIN_SECRETS` ergänzen und neu
   starten. Ab jetzt bekommt diese App v2. (Wallets mit ILF-Bridge brauchen zusätzlich das
   aktuelle `contrib/ilf-mintly-bridge/ilf.js`.)
4. Login testen, dann in der App die v1-Annahme entfernen (`secretV1` weglassen).
5. Wenn alle Apps umgestellt sind: `ORANGE_APP_LOGIN_LEGACY=0` auf der Wallet setzen,
   `ORANGE_MINTLY_LOGIN_SECRET` überall löschen. Apps ohne eigenes Secret bekommen dann
   eine Fehlermeldung statt einer v1-Attestation.

Die Reihenfolge ist wichtig: Stellt die Wallet zuerst um, lehnt eine App, die nur v1
kennt, die Logins ab.

---

## 4b. Login-Parameter im Fragment (seit v1.2.5, opt-in pro App)

In der Query (`?ob_attest=…`) landet die Attestation in Server- und Proxy-Logs der App, in
der Browser-History und ggf. im `Referer`. Im Fragment (`#ob_attest=…`) nicht: Browser
senden das Fragment nie an einen Server.

- Wallet: App-Origin in `ORANGE_APP_LOGIN_FRAGMENT` eintragen (kommagetrennt). Gilt für
  `/api/auth/external` und die ILF-Bridge, für Login, Custodial-Signatur und Payout.
- App: Parameter im Frontend aus `location.hash` lesen, sofort mit
  `history.replaceState` entfernen und per POST ans Backend geben. Helfer:
  `orangeBarParamsFromUrl(href)` (Node) bzw. `params_from_url(url)` (Python) in
  `contrib/app-login-verify/` lesen Query **und** Fragment – dieselbe App funktioniert also
  vor und nach der Umstellung.
- Reihenfolge wie bei v2: erst die App, dann die Wallet. Schritt-für-Schritt: `docs/SECURITY.md`, 3.1.

---

## 5. Frontend-Tipp (SPA)

Vor dem App-Bootstrap: bei `ob_login=1` Payload in `sessionStorage` legen; URL erst nach Confirm bereinigen.

---

## 6. Betrieb / Env

| Variable | Wo |
|----------|-----|
| `ORANGE_TRUSTED_APPS` | Orange-Bar-Server |
| `ORANGE_MINTLY_LOGIN_SECRET` | Orange-Bar + App-Backend (v1, gemeinsam; ≥ 32 Zeichen, ≠ Master-Key) – auslaufend |
| `ORANGE_APP_LOGIN_SECRETS` | Orange-Bar: `origin=secret,…`; jede App kennt nur ihr eigenes Secret (v2) |
| `ORANGE_APP_LOGIN_LEGACY` | Orange-Bar: `0` = kein v1 mehr (Standard `1`) |
| `ORANGE_APP_LOGIN_FRAGMENT` | Orange-Bar: Apps, die die `ob_*`-Parameter im Fragment bekommen (4b) |
| `ORANGE_RP_ID` / `ORANGE_ORIGINS` | WebAuthn |

---

## 7. Auszahlungs-Adresse

`mode: "payout"` / `ob_payout=1` — siehe `server/routes/external.js`.

---

## Referenzen

- `docs/DEPLOY_MINTLY.de.md`
- `contrib/ilf-mintly-bridge/`
- `contrib/app-login-verify/` (Referenz-Verifier Node/Python)
- Beispiel-App: [IOTA Event Bridge](https://github.com/lohegrimmig/iotabridge)