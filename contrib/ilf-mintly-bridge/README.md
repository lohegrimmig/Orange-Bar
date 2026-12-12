# ILF-Wallet-Fork: Mintly-Apps mit `api=…/api`

Für Deployments mit ILF-`app.js` und `POST /api/ilf/shop-link/complete` (z. B. `wallet.mintlylab.com`). Standard-`main` ohne ILF nutzt **`/api/auth/external`** — siehe `docs/EXTERNAL_APP_LOGIN.md`.

## Problem

ILF-Parser akzeptierten nur `…/api/shop/orange-bar/link/<id>`. Apps wie die **IOTA Event Bridge** senden `api=https://meine-app.de/api` → **„Engine-API-Pfad ist ungültig“**.

## Lösung

Gemeinsame Logik liegt in **`server/lib/mintlyShopLink.js`** (`resolveShopLink`, HMAC wie `external.js`).

Fertige Fork-Datei: **`ilf.js`** in diesem Ordner → nach `server/routes/ilf.js` (zusammen mit `server/lib/mintlyShopLink.js` aus `main`). Alternativ nur den Handler aus `ilf-shop-link-handler.snippet.js` mergen.

## Ops

- ILF-`app.js` und `ilf.js` zusammen deployen.
- **`main`-`app.js` nicht blind über einen ILF-Build legen** (schwarzer Bildschirm / falscher Flow).
- `ORANGE_TRUSTED_APPS` + `ORANGE_MINTLY_LOGIN_SECRET` setzen; ab v1.2.5 pro App ein eigenes Secret in `ORANGE_APP_LOGIN_SECRETS` (v2). `ilf.js` muss zusammen mit `server/lib/mintlyShopLink.js` deployt werden.

## Smoke-Test

Nach Passkey-Session:

```bash
curl -sS -X POST https://wallet.example.com/api/ilf/shop-link/complete \
  -H 'Content-Type: application/json' \
  -H 'Cookie: orange_session=…' \
  -d '{"api":"https://my-app.example.com/api","return":"https://my-app.example.com/"}'
```

Erwartung: JSON mit `redirect` und `ob_login=1`.