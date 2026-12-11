# Orange-Bar – Sicherheit

Stand: **v1.2.5 (Dezember 2026)**. Dieses Dokument fasst das Sicherheitsmodell, die in v1.2.4
und v1.2.5 behobenen Lücken, die **noch offenen** Punkte mit Anleitungen, Schritt-für-Schritt-
Hilfen für Betreiber und eine Checkliste zusammen.

---

## Für Nutzer (v1.2.5)

Orange-Bar ist eine **Passkey-Wallet**: Dein Gerät bestätigt Zahlungen und sensible Schritte mit
Gesicht, Fingerabdruck oder PIN — der Server speichert im Standard-Modus **keinen** Klartext-Seed.

**Was in der aktuellen Version für dich gilt:**

- **Keine Phishing-Weiterleitung über Zahlungs-Links:** Wenn ein Spiel dich mit `?pay=…&return=…`
  zur Wallet schickt, leitet die App nur an **geprüfte** Rückkehr-Adressen weiter, nicht an beliebige
  fremde Seiten.
- **Schutz vor Einbettungs-Angriffen:** Security-Header (u. a. Content-Security-Policy, kein
  Framen der Wallet in fremden Seiten) erschweren Clickjacking auf Bestätigungsdialoge.
- **Self-Custody nur mit Passkey:** Umstellung auf „nur du hast den Schlüssel“ erfordert eine
  frische Passkey-Bestätigung; eine gestohlene Browser-Session allein reicht nicht.
- **Zahlungen aus Spielen:** Eine Zahlungsanfrage wird nur erfüllt, wenn die Transaktion genau
  zu dieser Anfrage passt (seit v1.2.4).
- **Wallet-Adresse:** Beim Anlegen wird nachgewiesen, dass du die Adresse wirklich beherrschst
  (seit v1.2.4).
- **Optional 2FA:** TOTP-Codes gelten pro Zeitfenster nur einmal (Replay-Schutz, v1.2.5).

Die **Versionsnummer** siehst du in der App unter **Mehr** (Fußzeile) und unter
`GET /api/health` bzw. `GET /api/config` auf dem Server (`version`). Installierte PWAs laden
Frontend-Updates nach einem Neustart der App (Service-Worker-Cache wird mit jeder Version
erhöht).

Technische Details und Betreiber-Checkliste: ab Abschnitt 1 unten. Ältere Releases: [README.de.md](../README.de.md).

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
| Server-Geheimnisse | AES-256-GCM mit `ORANGE_MASTER_KEY` für Wallet-, Stations-, Aussteller-, VC- und TOTP-Schlüssel; Key-Fingerabdruck in der DB, Rotation per Skript (v1.2.5) |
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
| Login-Attest in der URL (`ob_attest`) | Attestation landete in Server-/Proxy-Logs der App und im Referer | Opt-in pro App: `ORANGE_APP_LOGIN_FRAGMENT` legt alle `ob_*`-Parameter ins Fragment (`#`), das der Browser nie an einen Server sendet; Verifier lesen Query und Fragment (`orangeBarParamsFromUrl`, `params_from_url`). **Wirksam erst pro App nach Umstellung** – siehe 3.1. Tests: `tests/app-login-v2.test.js` |
| TOTP ohne Replay-Schutz; Setup-Secret im Klartext | Mitgelesener Code ca. 90 s mehrfach nutzbar; Secret lag während der Einrichtung unverschlüsselt in `challenges` | Jeder Zeitschritt wird genau einmal akzeptiert (atomar, `users.totp_last_step`, `server/totp-use.js`) – Login, Deaktivieren und Einrichtung; Setup-Secret verschlüsselt. Tests: `tests/hardening.test.js`, E2E (wiederverwendeter Code wird abgelehnt) |
| Nutzernamen per Login-Optionen abfragbar | `404` bei unbekanntem Namen | Gleiche Antwortform mit deterministischem Platzhalter-Passkey (HMAC aus abgeleitetem Schlüssel); App zeigt einen Hinweis, der beide Ursachen nennt. Registrierung verrät Namen weiterhin zwangsläufig – siehe 3.2. Tests: `tests/hardening.test.js` |
| Ablehnen von Zahlungs-/Verifizierungsanfragen ohne Login | Jeder mit der ID konnte ablehnen | Nur noch mit Session (die App zeigt Anfragen erst nach dem Login; das SDK lehnt nie selbst ab). Tests: `tests/hardening.test.js` |
| Master-Key automatisch erzeugt / falscher Key unbemerkt | Neuer Key über bestehende Daten → alles unlesbar; vertippter Key fiel erst bei der ersten Signatur auf; Key in `data/` landete in jedem Backup | Kein automatischer Key mehr bei `NODE_ENV=production` oder `ORANGE_REQUIRE_MASTER_KEY=1`, und nie, wenn die DB schon verschlüsselte Daten enthält; Warnung bei `data/master.key` in Produktion; Fingerabdruck in `instance_meta` → falscher Key bricht den Start ab (`server/key-check.js`). Tests: `tests/key-rotation.test.js` |
| Kein Skript zur Master-Key-Rotation | Nach einem Leck (z. B. geteiltes HMAC-Secret vor v1.2.4) keine Möglichkeit zu rotieren | `npm run rotate-master-key` – Backup, Prüfung des alten Keys, alle 7 verschlüsselten Spalten in einer Transaktion, Gegenprobe vor dem Commit; ein Test stellt sicher, dass neue verschlüsselte Spalten nicht vergessen werden. Anleitung: 4.1. Tests: `tests/key-rotation.test.js` (Ende-zu-Ende über Prozessgrenzen) |
| Deploy: Host-Key per `ssh-keyscan`, kein Rollback | Angreifer im Netz konnte sich beim ersten Kontakt als Server ausgeben; kaputter Deploy blieb live | `DEPLOY_KNOWN_HOSTS` Pflicht + `StrictHostKeyChecking=yes`; DB-Backup vor jedem Deploy (`DEPLOY_DB_PATH`, 7 behalten); lokaler Health-Check mit automatischem Rollback auf den vorherigen Commit. Anleitung: 4.2 |

Zusätzlich behoben: Bei der Self-Custody-Aktivierung konnte der Seed für einen bereits
gelöschten Passkey verschlüsselt werden (siehe `docs/CUSTODIAL.md`).

---

## 3. Noch offen – mit Anleitung

Diese Punkte lassen sich nicht allein im Wallet-Code schließen oder sind bewusst
zurückgestellt. Zu jedem steht, was zu tun ist.

### 3.1 Login-Attest in der URL – Umstellung der Apps auf den Fragment-Modus (Hoch, pro App)

Die Wallet kann es (v1.2.5), jede App muss es lesen können. Pro App, in dieser Reihenfolge:

1. **Callback-Seite der App (Frontend)** liest die Parameter aus Query *und* Fragment und
   entfernt sie sofort aus der Adresszeile:
   ```js
   const all = new URLSearchParams([...new URLSearchParams(location.search), ...new URLSearchParams(location.hash.slice(1))]);
   const ob = Object.fromEntries([...all].filter(([k]) => k.startsWith('ob_')));
   history.replaceState(null, '', location.pathname); // nichts bleibt in History/Lesezeichen
   await fetch('/api/auth/orange-bar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ob) });
   ```
2. **Backend** prüft wie bisher (`contrib/app-login-verify/`), nur aus dem POST-Body statt
   aus `req.query`. Nonce verbrauchen.
3. Callback-Seite mit `Referrer-Policy: no-referrer` ausliefern.
4. Testen, dann auf der Wallet die App-Origin in `ORANGE_APP_LOGIN_FRAGMENT` eintragen
   (kommagetrennt) und neu starten. Ab jetzt kommen die Parameter nur noch im Fragment.
5. Die Rückkehr-URL der App sollte selbst kein `#` enthalten (Hash-Router: die Parameter werden
   mit `&` angehängt).

Bis dahin begrenzen 120 s Gültigkeit, die Einmal-Nonce und (v2) die App-Bindung den Schaden.

### 3.2 Nutzernamen bei der Registrierung erkennbar (Niedrig, bewusst so)

`/register/options` muss „Name vergeben“ melden – sonst kann niemand einen freien Namen
wählen. Gegenmaßnahme ist das Rate-Limit (30/min pro IP bzw. /64). Wer das nicht möchte:
Nutzernamen nur als Anzeigename nutzen und Konten über den Passkey (discoverable credential,
Login ohne Namen) identifizieren – das ist ein größerer Umbau der Anmeldung.

### 3.3 ILF-Fork auf `wallet.mintlylab.com` (Hoch, betrieblich)

Der Live-Server läuft mit einem **ILF-Fork** (eigene `public/app.js`, `server/routes/ilf.js`,
gepflegt per `scripts/patch-*.py`). Server-Fixes aus `main` greifen dort nur, wenn die Dateien
übernommen werden; **Client-Fixes greifen nur, wenn die Fork-`app.js` sie ebenfalls enthält.**
Ohne Übernahme in den Fork bleiben insbesondere offen bzw. gehen kaputt:

| Fix | Was die Fork-`app.js` braucht |
|---|---|
| Open Redirect (`?pay`/`?verify`) | `return` nicht selbst lesen, sondern `GET …/request/:id?return=…` und nur `returnUrl` aus der Antwort verwenden (`returnQuery`/`trustedReturnUrl` aus `public/app.js`) |
| `/custody/enable` mit Ticket | `enableTicket` aus `/custody/export/verify` an `/custody/enable` durchreichen – sonst scheitert die Self-Custody-Aktivierung (sicher, aber kaputt) |
| CSP `script-src 'self'` | keine Inline-Skripte/`on…=`-Handler in der Fork-`index.html` – sonst blockiert der Browser sie |
| Escaping in `innerHTML` | Fehlermeldungen/Server-Werte mit `escHtml` |
| Reject nur angemeldet | nichts, sofern Anfragen erst nach dem Login angezeigt werden |
| Login-Hinweis ohne Namens-Abfrage | `login.noPasskey`-Meldung (optional, sonst nur generischer Abbruch-Text) |

**Empfehlung (dauerhaft):** den Fork als Branch `ilf` in dieses Repository holen, `main`
regelmäßig hineinmergen und per Git deployen. Dann entfallen die `patch-*.py`-Skripte, und
`git reset --hard` im Deploy überschreibt keine Handänderungen mehr. Bis dahin: nach jedem
Deploy prüfen, dass die Patches noch angewendet sind (die Skripte sind idempotent).

### 3.4 Gemeinsamer Helper für die Passkey-Prüfung (Architektur)

Challenge holen → Art/Nutzer/Ablauf prüfen → verbrauchen → `verifyAuthenticationResponse` →
Counter speichern steht an rund sechs Stellen (`auth.js`, `wallet.js`, `external.js`,
`agent.js`, `identity.js`). Vorschlag: `server/passkey.js` mit
`verifyFreshAssertion({ req, challengeId, kind, response })`, das alle Schritte in fester
Reihenfolge ausführt und `{ cred, verification }` liefert; dann Stelle für Stelle umstellen,
jeweils mit dem vorhandenen E2E-Test als Netz. Nicht in v1.2.5, weil es alle Bestätigungsflüsse
gleichzeitig berührt.

### 3.5 Weitere Härtungen (Niedrig)

- `style-src 'unsafe-inline'` in der CSP: `style=`-Attribute in `index.html`/`app.js` durch
  Klassen ersetzen, dann `'unsafe-inline'` streichen.
- Rate-Limit im Speicher: bei mehreren Instanzen einen gemeinsamen Store (Redis) verwenden.
- Bestehende Wallets einmalig prüfen (`address` passt zu `public_key`) – siehe Checkliste.

---

## 4. Anleitungen für Betreiber

### 4.1 Master-Key rotieren

Nötig, wenn der Key jemals geteilt wurde (z. B. Mintly-Login vor v1.2.4 ohne eigenes Secret),
in Backups ohne Verschlüsselung lag oder ein Mitarbeiter mit Zugriff gegangen ist.

```bash
sudo systemctl stop orange-bar                       # Server MUSS gestoppt sein
cd /var/www/orange-bar
sudo -u <dienst-user> env ORANGE_MASTER_KEY=<alter-key> ORANGE_DB_PATH=<pfad-zur-db> \
  npm run rotate-master-key -- --generate            # oder --new <64-hex>
# → neuen Key aus der Ausgabe als ORANGE_MASTER_KEY im Secret-Store / systemd-Env setzen
sudo systemctl start orange-bar && journalctl -u orange-bar -n 30   # kein „passt nicht“-Fehler
```

Danach anmelden, eine kleine Zahlung signieren (Custodial-/Altkonten) und 2FA testen. Erst
dann das Backup `<db>.pre-rotation-….bak` und den alten Key löschen – das Backup ist noch
mit dem alten Key verschlüsselt. Bei Problemen: Server stoppen, Backup zurückkopieren, alten
Key wieder setzen.

### 4.2 Deploy-Secrets für den GitHub-Workflow

Der Workflow bricht ab, solange diese Secrets fehlen (Settings → Secrets and variables → Actions):
`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_PATH`, **`DEPLOY_KNOWN_HOSTS`**,
empfohlen `DEPLOY_DB_PATH`, `DEPLOY_LOCAL_HEALTH_URL`.

```bash
# Deploy-Key erzeugen (lokal), öffentlichen Teil auf dem Server in ~/.ssh/authorized_keys
ssh-keygen -t ed25519 -N '' -C deploy@github -f deploy_key
# Host-Key AUF DEM SERVER auslesen (nicht übers Netz – sonst wäre der Zweck verfehlt):
ssh-keyscan -p 22 localhost 2>/dev/null | sed 's/^localhost/wallet.mintlylab.com/'   # → DEPLOY_KNOWN_HOSTS
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub       # Fingerabdruck zum Gegenprüfen
```

Bei anderem SSH-Port lautet der Eintrag `[wallet.mintlylab.com]:2222 ssh-ed25519 …`. Der
Deploy-User braucht `sudo systemctl restart orange-bar` ohne Passwort (sudoers-Eintrag nur
für diesen Befehl).

### 4.3 Master-Key aus `data/` in ein Secret verschieben

```bash
cat /var/www/orange-bar/data/master.key              # Wert als ORANGE_MASTER_KEY setzen (systemd: Environment=/EnvironmentFile mit 0600)
sudo systemctl restart orange-bar                    # startet mit Env-Key, Fingerabdruck passt
shred -u /var/www/orange-bar/data/master.key         # erst nach erfolgreichem Start
```

Danach `NODE_ENV=production` oder `ORANGE_REQUIRE_MASTER_KEY=1` setzen: Fehlt der Key später,
startet der Server nicht mehr, statt still einen neuen zu erzeugen.

---

## 5. Checkliste für Betreiber

- [ ] `ORANGE_MASTER_KEY` als Secret gesetzt, `data/master.key` entfernt, `ORANGE_REQUIRE_MASTER_KEY=1` (4.3)
- [ ] Beim ersten Start nach v1.2.5: Log „Master-Key-Fingerabdruck gespeichert“
- [ ] Master-Key rotiert, falls der Mintly-Login vor v1.2.4 ohne eigenes Secret lief (4.1)
- [ ] `ORANGE_MINTLY_LOGIN_SECRET` gesetzt, falls externer App-Login genutzt wird (≥ 32 Zeichen, ≠ Master-Key, gleicher Wert bei der App)
- [ ] Jede App mit eigenem Secret in `ORANGE_APP_LOGIN_SECRETS`, danach `ORANGE_APP_LOGIN_LEGACY=0` und `ORANGE_MINTLY_LOGIN_SECRET` entfernt
- [ ] Apps auf Fragment-Modus umgestellt und in `ORANGE_APP_LOGIN_FRAGMENT` eingetragen (3.1)
- [ ] ILF-Fork: Client-Fixes übernommen (3.3)
- [ ] Admins geprüft: `npm run admin -- list` (bestehende Flags aus der alten Erster-Nutzer-Regel bleiben erhalten); in `ORANGE_ADMIN_USERS` User-IDs statt Nutzernamen
- [ ] Bestehende Wallets geprüft: `address` passt zum gespeicherten `public_key`
- [ ] Spiele im Redirect-Modus haben ihre Origin im Projekt (oder in `ORANGE_TRUSTED_APPS`) eingetragen
- [ ] Spiele/Integrationen prüfen `ob_digest` zusätzlich on-chain (Empfänger, Betrag)
- [ ] Facilitator-Clients senden `X-Payment-Nonce` und `X-Payment-Signature`
- [ ] Reverse-Proxy hängt die Client-IP an `X-Forwarded-For` an (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, Caddy: automatisch); Start-Log „Trust proxy“ prüfen; keine Warnung „X-Forwarded-For … nicht ausgewertet“ im Log; Node mit `ORANGE_BIND_HOST=127.0.0.1` oder per Firewall nur über den Proxy erreichbar
- [ ] HTTPS am Reverse-Proxy; Security-Header setzt die App selbst (v1.2.5) – Proxy darf sie nicht überschreiben (insbesondere keine eigene, lockerere CSP)
- [ ] Deploy-Secrets inkl. `DEPLOY_KNOWN_HOSTS` gesetzt (4.2)
- [ ] `npm audit` regelmäßig prüfen (Stand v1.2.5: 0 Meldungen)

---

## 6. Tests

```bash
npm test             # Unit-Tests, darunter security-fixes, app-login-v2, admin-bootstrap, return-url,
                     # trust-proxy, security-headers, custody-enable, hardening, key-rotation
npm run test:e2e     # Browser-E2E, Custodial-Modus (inkl. Umstieg auf Self-Custody per PRF)
npm run test:e2e:nc  # Browser-E2E, Non-Custodial-Modus (Wallet-Anlage mit Besitznachweis)
```

---

*English summary: v1.2.4 fixed four critical issues (unverified wallet addresses at setup, pay requests confirmable by any transaction, facilitator proofs not bound to the payer, master key used as shared HMAC secret). v1.2.5 adds per-app login secrets with audience binding, admin bootstrap without first-user rule, open-redirect protection, safe `trust proxy`, security headers (CSP etc.), a passkey ticket for enabling self-custody, TOTP replay protection, no username enumeration on login, auth for rejecting requests, master-key startup checks and a rotation script, a pinned SSH host key plus rollback in the deploy workflow, an opt-in fragment mode for login attestations and dependency updates (`npm audit` 0). Still open (section 3, with step-by-step guidance): switching each app to fragment mode, porting client fixes into the ILF fork running on wallet.mintlylab.com, a shared passkey-verification helper, and minor hardening (inline styles, shared rate-limit store).*
