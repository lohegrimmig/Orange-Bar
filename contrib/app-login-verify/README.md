# Orange-Bar App-Login prüfen (Referenz-Verifier)

Kleine, abhängigkeitsfreie Verifier für App-Backends, die den Orange-Bar-Login
(Redirect mit `ob_login=1`) annehmen. Beide rechnen byte-identisch zum Wallet-Server
(abgesichert in `tests/app-login-v2.test.js`).

| Datei | Sprache | Funktion |
|---|---|---|
| `verify.mjs` | Node ≥ 18 | `verifyOrangeBarLogin(params, { appOrigin, secretV2, secretV1 })` |
| `verify.py` | Python ≥ 3.8 | `verify_orange_bar_login(params, app_origin, secret_v2=…, secret_v1=…)` |

```js
import { verifyOrangeBarLogin } from './verify.mjs';

const r = verifyOrangeBarLogin(Object.fromEntries(url.searchParams), {
  appOrigin: 'https://mintlylab.com',              // eigene Origin – muss ob_aud entsprechen
  secretV2: process.env.ORANGE_BAR_LOGIN_SECRET_V2, // eigenes Secret dieser App
  secretV1: process.env.ORANGE_BAR_LOGIN_SECRET,    // nur während der Umstellung, danach weglassen
});
if (!r.ok) return res.status(401).json({ error: r.error });
// r.address, r.nonce, r.version
```

**Danach selbst erledigen:** die `nonce` muss eine sein, die diese App ausgestellt hat, und
wird genau einmal verbraucht (sonst Replay innerhalb von `ob_exp`).

## Format v2 (seit v1.2.5)

```
HMAC-SHA256(secret_der_App,
  "orange-bar-app-login-v2\n<app-origin>\n<adresse lower case>\n<nonce>\n<exp unix>")
```

Zusätzliche Query-Parameter: `ob_attest_v=2`, `ob_aud=<app-origin>`. Die Audience ist
die Origin der Rückkehr-URL. Eine Attestation für App A ist bei App B damit wertlos, und
eine kompromittierte App kann keine Logins für andere Apps erzeugen.

v1 (ohne `ob_attest_v`): `HMAC-SHA256(gemeinsames_secret, "<adresse>:<nonce>:<exp>")`.
Nur annehmen, solange die Umstellung läuft.
