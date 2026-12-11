# Externe Apps mit Orange-Bar anbinden

Orange-Bar kann als **Passkey-Wallet** für Drittanbieter-Apps dienen. Die App leitet den Nutzer zur Wallet weiter; nach **Passkey-Login** und **expliziter Bestätigung** im Banner kehrt der Nutzer mit signierten Query-Parametern zur App zurück.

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

HMAC-Payload (Non-Custodial): `<address lower case>:<nonce>:<exp unix>` — wie in `server/routes/external.js`.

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

## 5. Frontend-Tipp (SPA)

Vor dem App-Bootstrap: bei `ob_login=1` Payload in `sessionStorage` legen; URL erst nach Confirm bereinigen.

---

## 6. Betrieb / Env

| Variable | Wo |
|----------|-----|
| `ORANGE_TRUSTED_APPS` | Orange-Bar-Server |
| `ORANGE_MINTLY_LOGIN_SECRET` | Orange-Bar + App-Backend (Pflicht, ≥ 32 Zeichen, ≠ Master-Key) |
| `ORANGE_RP_ID` / `ORANGE_ORIGINS` | WebAuthn |

---

## 7. Auszahlungs-Adresse

`mode: "payout"` / `ob_payout=1` — siehe `server/routes/external.js`.

---

## Referenzen

- `docs/DEPLOY_MINTLY.de.md`
- `contrib/ilf-mintly-bridge/`
- Beispiel-App: [IOTA Event Bridge](https://github.com/lohegrimmig/iotabridge)