# Orange-Bar – Sicherheit

Stand: **v1.2.4 (Dezember 2026)**. Dieses Dokument fasst das Sicherheitsmodell, die in v1.2.4
behobenen Lücken, die **noch offenen** Punkte aus dem Security-Review und eine
Betreiber-Checkliste zusammen.

---

## 1. Sicherheitsmodell in Kürze

| Bereich | Mechanismus |
|---|---|
| Anmeldung | Passkeys (WebAuthn, `userVerification: required`), optional TOTP-2FA |
| Nutzer-Wallet (Standard) | Non-Custodial: Seed per WebAuthn-PRF abgeleitet, auf dem Server nur PRF-verschlüsselt; der Browser signiert |
| Besitz einer Adresse | Personal-Message-Signatur beim Wallet-Setup, Adresse serverseitig aus dem Public Key abgeleitet (v1.2.4) |
| Zahlungen aus Spielen | Pay-Request → Passkey-Bestätigung; Status nur über die für diese Anfrage gebaute Transaktion (v1.2.4) |
| Agenten | Gehashte Bearer-Tokens mit Scopes, Limits, Allowlists; Ausgaben nur aus separater Agent-Station |
| Facilitator (x402) | Verify-only; Beweis = Digest + Einmal-Nonce + Signatur des Tx-Absenders (v1.2.4) |
| Server-Geheimnisse | AES-256-GCM mit `ORANGE_MASTER_KEY` für Wallet-, Stations- und TOTP-Schlüssel |
| Externer App-Login | HMAC nie mit dem Master-Key (v1.2.4); v2: eigenes Secret pro App, App-Origin im HMAC (v1.2.5) |

---

## 2. Behoben in v1.2.4

Alle Punkte sind mit Regressionstests in `tests/security-fixes.test.js` abgesichert.

| # | Lücke | Auswirkung vorher | Fix |
|---|---|---|---|
| 1 | Wallet-Setup übernahm Adresse und Public Key ungeprüft vom Client | Fremde Adresse als eigene registrierbar → per App-Login (Mintly) als Opfer anmelden | Adresse wird aus dem Public Key abgeleitet; Signatur über Instanz, Nutzer und Adresse ist Pflicht (`server/proof.js`, `initSelfCustodyWallet`) |
| 2 | `/api/wallet/tx/submit` setzte jede Zahlungsanfrage per beliebiger Tx auf `confirmed` | Spiel liefert Ware ohne Bezahlung aus (auch für fremde Anfragen) | Tx-Bytes werden in `/tx/build` an Anfrage und Nutzer gebunden und vor der Ausführung geprüft (`server/pay-binding.js`); Endzustände sind unveränderlich; NFT-Transfers erfüllen keine Anfrage |
| 3 | Facilitator prüfte nur „irgendwann genug an `payTo` gezahlt“ | Front-Running fremder Zahlungen, Wiederverwenden alter Zahlungen, „Verbrennen“ fremder Belege über das öffentliche `/settle` | Einmal-Nonce + Signatur des Tx-Absenders + Tx jünger als Nonce; Nonce und Digest atomar verbraucht (`server/facilitator.js`) – **Breaking Change**, siehe `docs/FACILITATOR.md` |
| 4 | Mintly-HMAC fiel ohne eigenes Secret auf `ORANGE_MASTER_KEY` zurück | Master-Key mit Drittanbieter geteilt | Kein Fallback; Secret Pflicht, ≥ 32 Zeichen, ≠ Master-Key (`mintlyLoginSecretFromEnv`) |

### Behoben in v1.2.5

| Lücke | Auswirkung vorher | Fix |
|---|---|---|
| Ein Login-Secret für alle Apps, ohne Angabe der Ziel-App im HMAC | Wer das Secret einer App erbeutet, meldet sich bei allen Apps als beliebige Adresse an; Attestationen lassen sich zwischen Apps übertragen | App-Login v2: eigenes Secret pro App (`ORANGE_APP_LOGIN_SECRETS`), App-Origin im HMAC (`ob_aud`); v1 abschaltbar mit `ORANGE_APP_LOGIN_LEGACY=0`. Tests: `tests/app-login-v2.test.js`. Wirksam erst, wenn alle Apps umgestellt sind (siehe `docs/EXTERNAL_APP_LOGIN.md`, 4a) |
| Erster registrierter Nutzer wurde Admin; `ORANGE_ADMIN_USERS` per Nutzername | Wer eine frisch deployte Instanz zuerst erreichte (bzw. den eingetragenen Namen zuerst registrierte), bekam das Admin-Flag. *Einordnung:* Seit dem Entfernen des Admin-Routers (Juli 2026) schaltet das Flag keine Server-Funktion frei – die Lücke war latent und hätte jede künftige Admin-Funktion geerbt | Keine Rechte mehr per Registrierung. Admin nur per `npm run admin -- grant <nutzer>` auf dem Server oder User-ID in `ORANGE_ADMIN_USERS`; zur Laufzeit ausgewertet (`server/admin.js`, `requireAdmin` für künftige Routen); Start-Warnung bei noch freien Nutzernamen. Tests: `tests/admin-bootstrap.test.js`, E2E |
| Open Redirect über `?pay=…&return=…` und `?verify=…&return=…` | Weiterleitung von der Wallet-Domain auf beliebige Seiten (Phishing); bei bereits abgeschlossenen Anfragen sofort, ohne Klick | Server prüft `return` (`server/return-url.js`): nur absolute http(s)-URLs ohne Zugangsdaten an die eigenen Origins, `ORANGE_TRUSTED_APPS` oder die `allowed_origins` des Projekts. Die gespeicherte Anfrage-`origin` zählt bewusst nicht (Origin-Header ist außerhalb des Browsers fälschbar). Die App leitet nur an die geprüfte `returnUrl` weiter. Tests: `tests/return-url.test.js`, E2E |
| Kein `trust proxy` | Hinter dem Reverse-Proxy teilten sich alle Nutzer ein Rate-Limit → Login/Registrierung per Bot für alle blockierbar | `trust proxy` mit sicherem Standard: X-Forwarded-For nur von lokalen Gegenübern (loopback, privat, Docker), sonst ignoriert – kein Fälschen, wenn Node direkt erreichbar ist. Anpassbar per `ORANGE_TRUST_PROXY`; IPv6 wird pro /64 begrenzt; einmalige Warnung, wenn ein Proxy-Header ankommt, aber nicht ausgewertet wird; `ORANGE_BIND_HOST` (`server/client-ip.js`). Tests: `tests/trust-proxy.test.js` |
| Keine Security-Header | Kein CSP, HSTS oder Frame-Schutz; Clickjacking auf Bestätigungsdialoge möglich | `server/security-headers.js`: CSP mit `script-src 'self'` (kein Inline-JS, Demo-Skript ausgelagert), `frame-ancestors 'none'` + `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS über HTTPS (`ORANGE_HSTS`), `Cache-Control: no-store` für `/api`. Bewusst ohne COOP (Popup-Modus braucht `window.opener`) und CORP (SDK wird fremd eingebunden). Zusätzlich alle Fehlermeldungen und Server-Werte in `innerHTML` escaped. Tests: `tests/security-headers.test.js`; E2E prüft Header, blockiert ein Inline-Skript und sammelt CSP-Verstöße über den ganzen Lauf |
| `/custody/enable` ohne frische Passkey-Bestätigung | Mit einer gestohlenen Session ließ sich ein unbrauchbarer Blob speichern und der Server-Schlüssel löschen → Guthaben verloren | Einmal-Ticket aus `/custody/export/verify` (Passkey-Bestätigung, 5 min, an Nutzer **und** Passkey gebunden); Blob-Format geprüft (60 Byte); App prüft vor dem Aktivieren, dass sich der Blob wieder öffnen lässt. Tests: `tests/custody-enable.test.js`, E2E |
| Abhängigkeiten (`npm audit`: 3 Meldungen) | `proxy-addr` (kritisch: IP-Spoofing über IPv4-gemappte IPv6 – relevant, seit `trust proxy` aktiv ist), `body-parser` (DoS), `qs` (DoS) | `npm audit fix`; `qs` per `overrides` auf ≥ 6.16.3 (Express pinnt `~6.15`). Stand: 0 Meldungen |
| `fetch` zur App-API ohne Timeout | Hängende App-API blockiert Login-Anfragen | `AbortSignal.timeout(10 s)` in `external.js`, `mintlyShopLink.js` und der ILF-Bridge |

Zusätzlich behoben: Bei der Self-Custody-Aktivierung konnte der Seed für einen bereits
gelöschten Passkey verschlüsselt werden (siehe `docs/CUSTODIAL.md`).

---

## 3. Noch offen (aus dem Security-Review)

Nach Priorität. Diese Punkte sind **nicht** behoben – vor Mainnet-Betrieb mit echtem Wert
einplanen.

### Hoch

| Punkt | Risiko | Vorschlag |
|---|---|---|
| Login-Attest in der URL (`ob_attest`) | Landet in History, Server-Logs der App und ggf. im Referrer der App-Seite. *Abgemildert:* 120 s gültig, Nonce einmalig (Pflicht in der App), v2 an die App gebunden | Fragment (`#`) oder Code-Austausch per Backchannel – braucht Änderungen in allen vier Apps; bis dahin: App entfernt die Parameter sofort aus der URL (`history.replaceState`) und setzt `Referrer-Policy: no-referrer` auf der Callback-Seite |

### Mittel

- Login-Optionen mit Nutzername antworten bei unbekanntem Namen mit `404` → Nutzernamen erratbar.
- `POST /api/pay/request/:id/reject` ohne Authentifizierung (Einordnung: Die ID ist eine zufällige UUID, nur Spiel und Nutzer kennen sie – Risiko gering).
- TOTP ohne Replay-Schutz (derselbe Code ist ca. 90 s gültig); TOTP-Secret liegt während der Einrichtung im Klartext in `challenges`.
- Master-Key wird ohne `ORANGE_MASTER_KEY` automatisch neben der Datenbank (`data/`) abgelegt – in Produktion sollte der Start ohne Variable scheitern.
- Deploy-Workflow vertraut dem SSH-Host-Key beim ersten Kontakt (`ssh-keyscan`) und hat kein Rollback.
- Kein Skript zur Rotation des Master-Keys.

### Architektur (Wartbarkeit mit Sicherheitsbezug)

- Die Passkey-Prüfung (Challenge holen, prüfen, verbrauchen, verifizieren) ist an rund sechs Stellen kopiert – ein gemeinsamer Helper verhindert, dass ein Fix nur an einem Teil der Stellen landet.
- Server-Patches per `scripts/patch-*.py` direkt auf dem Produktionsserver widersprechen dem Git-basierten Deploy (`git reset --hard`).

---

## 4. Checkliste für Betreiber

- [ ] `ORANGE_MASTER_KEY` als Secret gesetzt (nicht die automatisch erzeugte `data/master.key`)
- [ ] `ORANGE_MINTLY_LOGIN_SECRET` gesetzt, falls externer App-Login genutzt wird (≥ 32 Zeichen, ≠ Master-Key, gleicher Wert bei der App)
- [ ] Jede App mit eigenem Secret in `ORANGE_APP_LOGIN_SECRETS`, danach `ORANGE_APP_LOGIN_LEGACY=0` und `ORANGE_MINTLY_LOGIN_SECRET` entfernt
- [ ] Master-Key rotiert, falls der Mintly-Login vor v1.2.4 ohne eigenes Secret lief
- [ ] Admins geprüft: `npm run admin -- list` (bestehende Flags aus der alten Erster-Nutzer-Regel bleiben erhalten); in `ORANGE_ADMIN_USERS` User-IDs statt Nutzernamen
- [ ] Bestehende Wallets geprüft: `address` passt zum gespeicherten `public_key`
- [ ] Spiele im Redirect-Modus haben ihre Origin im Projekt (oder in `ORANGE_TRUSTED_APPS`) eingetragen
- [ ] Spiele/Integrationen prüfen `ob_digest` zusätzlich on-chain (Empfänger, Betrag)
- [ ] Facilitator-Clients senden `X-Payment-Nonce` und `X-Payment-Signature`
- [ ] Reverse-Proxy hängt die Client-IP an `X-Forwarded-For` an (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, Caddy: automatisch); Start-Log „Trust proxy“ prüfen; keine Warnung „X-Forwarded-For … nicht ausgewertet“ im Log; Node mit `ORANGE_BIND_HOST=127.0.0.1` oder per Firewall nur über den Proxy erreichbar
- [ ] HTTPS am Reverse-Proxy; Security-Header setzt die App selbst (v1.2.5) – Proxy darf sie nicht überschreiben (insbesondere keine eigene, lockerere CSP)
- [ ] `npm audit` regelmäßig prüfen (Stand v1.2.5: 0 Meldungen)

---

## 5. Tests

```bash
npm test             # Unit-Tests inkl. tests/security-fixes.test.js tests/app-login-v2.test.js, tests/admin-bootstrap.test.js , tests/return-url.test.js, tests/trust-proxy.test.js, tests/security-headers.test.js und tests/custody-enable.test.js
npm run test:e2e     # Browser-E2E, Custodial-Modus (inkl. Umstieg auf Self-Custody per PRF)
npm run test:e2e:nc  # Browser-E2E, Non-Custodial-Modus (Wallet-Anlage mit Besitznachweis)
```

---

*English summary: v1.2.4 fixes four critical issues – unverified wallet addresses at setup (account takeover via external login), pay requests confirmable by any transaction, facilitator proofs not bound to the payer (front-running/replay/burning), and the master key used as a shared HMAC secret. Section 3 lists the review findings that are still open (admin bootstrap, `/custody/enable` without fresh passkey, open redirect, missing `trust proxy` and security headers, attestation in URL, and medium items); plan them before running on mainnet with real value.*
