# 🟠 Orange-Bar

**Deine Wallet. Dein Gesicht ist der Schlüssel.**

*(English version: [README.md](README.md) · Die App-Oberfläche startet auf Englisch und gibt es in 16 Sprachen.)*

## 🎮 Wallet in App oder Spiel einbinden

**Für alle, die Orange-Bar in ihre App oder ihr Spiel einbauen wollen.** Der Einbau kostet nichts, und der Wallet-Betreiber muss nichts eintragen.

1. **Projekt anlegen:** in der Wallet unter **Mehr** → „Neues Projekt erstellen“ und dort die Internetadresse deines Spiels eintragen.
2. **Code kopieren:** beim Projekt auf **„Code zum Einbinden“** tippen. Deine Projekt-ID steht schon drin.
3. **Einfügen:** in die Seite und auf den Server deines Spiels. Fertig: Spieler können sich anmelden und mit IOTA bezahlen.
4. **Gefunden werden, wenn du willst:** Mit einem Häkchen beim Projekt erscheint dein Spiel im Reiter **„Apps“** der Wallet. Ohne Häkchen bleibt es geheim.

👉 **Die einfache Anleitung mit fertigem Code steht unter [wallet.mintlylab.com/einbinden.html](https://wallet.mintlylab.com/einbinden.html).** Betreibst du eine eigene Wallet, findest du sie dort unter `/einbinden.html`. Technische Einzelheiten: [Login](docs/EXTERNAL_APP_LOGIN.md) · [Zahlungen](#in-game-zahlungen-sdk)

## Sicherheit – aktuelle Version **v1.8.0** (Januar 2026)

Orange-Bar ist als **Passkey-Wallet** gebaut: Zahlungen und kritische Schritte bestätigst du mit
deinem Gerät, nicht mit einem klassischen Passwort auf dem Server.

| Thema | Was du davon hast |
|--------|-------------------|
| **Anmeldung** | WebAuthn/Passkey; optional Zwei-Faktor (TOTP) |
| **Dein Geld (Standard)** | Non-Custodial: Schlüssel material bleibt beim Passkey; Server sieht nur verschlüsselte Daten |
| **Spiele & Zahlungslinks** | Kein Weiterleiten auf beliebige Phishing-URLs bei `?pay`/`?verify` (v1.2.5) |
| **Bestätigungsdialogs** | Schutz vor Einbetten/Fremd-Frames (Security-Header, v1.2.5) |
| **Self-Custody** | Aktivierung nur nach Passkey-Bestätigung (v1.2.5) |
| **Bekannte kritische Lücken (Review)** | Behoben in v1.2.4/v1.2.5, mit automatisierten Tests abgesichert (194 Unit-, 58 E2E-Checks pro Modus) |

**Mehr in verständlicher Sprache:** [docs/SECURITY.md – Für Nutzer](docs/SECURITY.md#für-nutzer-v130) ·
**Technik & Betrieb:** [docs/SECURITY.md](docs/SECURITY.md) gesamt.

In der **installierten Wallet** steht die Version in der Fußzeile unter **Mehr** (und auf dem Server in `/api/health`).

---

---

---

---

## v1.8.0 (Januar 2026) — Identity: IOTA-DID & walt.id

- **did:iota** (Testnet/Devnet, Self-Custody): anlegen, auflösen; öffentlicher DID-Resolver für `did:key` / `did:iota`.
- **walt.id:** Credentials empfangen (OID4VCI) und an Prüfstellen senden (OID4VP, jwt_vc_json); Anleitung unter `docs/INTEGRATION_IOTA_WALTID.md`.
- **Spiele:** Verify-UI für `cred:*`-Policies; Identity-Bereich unter Mehr mit klarer Trennung „Für Spiele“ / „Erweitert“.
- Release-Checkliste: `docs/RELEASE-Identity.md`.

## v1.7.3 (Dezember 2026) — Oberfläche vollständig auf Spanisch

- Alle Texte der allgemeinen Oberfläche gibt es jetzt auf Spanisch. Rund 300 erschienen dort noch auf Englisch.
- Die Zwei-Faktor-Einrichtung und einige Beschriftungen waren immer Deutsch. Sie folgen jetzt der gewählten Sprache.

## v1.7.2 (Dezember 2026) — Deutlicher Hinweis am PC ohne PRF

- Am PC ohne Passkey-PRF steht jetzt ein großer Hinweis ganz oben auf der Anmeldeseite, mit QR-Code fürs Handy und der Browser-Erweiterung IOTA Wallet.
- Diese Hinweise und die zum Freischalten von Passkeys gibt es jetzt auch auf Spanisch.

## v1.7.1 (Dezember 2026) — Zusätzliche Passkeys können senden

- **Gerät hinzufügen:** Ein neuer Passkey bekommt jetzt auch den verschlüsselten Wallet-Schlüssel. Er kann damit senden, nicht nur anmelden. Du bestätigst mit dem neuen Passkey und mit einem, der schon senden kann.
- **Vorhandene Passkeys:** Mehr → Deine Geräte & Passkeys markiert Passkeys, die nur anmelden können, und bietet „Senden freischalten“ an.
- **Schutz:** Der einzige Passkey, der den Wallet-Schlüssel öffnen kann, lässt sich nicht mehr entfernen.

## v1.7.0 (Dezember 2026) — Dasselbe Wallet am Handy und am PC

- **PC ohne Passkey-PRF:** Die Anmeldeseite verweist jetzt auf die Browser-Erweiterung IOTA Wallet.
- **Import:** Ein neues Konto kann den privaten Schlüssel eines vorhandenen IOTA-Wallets nutzen (`iotaprivkey1…`, Ed25519). Die Adresse bleibt gleich.
- **Export:** Unter Mehr → Sicherheit erscheint der private Schlüssel nach einer Passkey-Bestätigung, für die Nutzung in der IOTA Wallet. Er geht nie lesbar an den Server.

## v1.6.1 (Dezember 2026) — Zurück zur App, auch mit installierter Wallet

- Öffnet Android statt des Fensters die installierte Wallet, zeigt sie die Anfrage jetzt trotzdem und führt danach zurück zur App.

## v1.6.0 (Dezember 2026) — Die Wallet in anderen Apps nutzen

- **Verbinden:** Freigegebene Apps können die Wallet in einem Fenster öffnen und nach der Adresse fragen.
- **Unterschreiben:** Sie können auch Transaktionen und Nachrichten vorlegen. Die Wallet macht zuerst einen Probelauf und zeigt Aktionen, Gebühr und Änderung des Guthabens. Du bestätigst jede einzeln mit deinem Passkey.
- **Für Betreiber:** Zugang haben nur Apps in `ORANGE_TRUSTED_APPS`. Anleitung: [docs/APP_CONNECT.md](docs/APP_CONNECT.md).

## v1.5.0 (Dezember 2026) — Alte NFTs aufräumen

- **Mehrere vernichten:** Im Reiter „NFTs“ bis zu 50 NFTs markieren und nach einer Rückfrage zusammen vernichten, mit nur einer Passkey-Bestätigung.
- **Startseite vollständig:** Auch bei mehr als 50 NFTs erscheinen dort alle Figuren.
- **Sammlungen unterscheidbar:** Haben zwei Sammlungen denselben Namen, steht der Vertrag dabei.

## v1.4.0 (Dezember 2026) — NFTs direkt über „Senden“

- **IOTA oder NFT:** Unter „Senden“ wählst du oben, was du verschicken willst.
- **NFT vernichten:** Ein Häkchen schickt das NFT an die Burn-Adresse. Vorher warnt die Wallet und fragt noch einmal nach.

## v1.3.0 (Dezember 2026) — Eine Wallet für alle Apps

- **Zurück zur App:** Nach der Bestätigung führt ein Knopf „Zurück zu …“ angemeldet in die App, aus der man kam.
- **Anmelden in fremden Spielen:** über ein eigenes Projekt, ohne Eintrag in der `.env` des Wallet-Betreibers.
- **Einfache Anleitung zum Einbinden:** `/einbinden.html` mit fertigem Code zum Kopieren.
- **Neuer Reiter „Apps“:** Betreiber zeigen ihr Spiel dort per Häkchen (Standard: geheim), Nutzer können Einträge melden, Admins sie ausblenden.

### Upgrade-Hinweise für v1.3.0

1. Mint-, Burn- und Signatur-Anfragen nimmt die Wallet nur noch von Apps in `ORANGE_TRUSTED_APPS` an. Eigene Apps dort vollständig eintragen.
2. Die Datenbank wird beim ersten Start automatisch erweitert. Vorher ein Backup machen.
3. Das Admin-Recht hat jetzt eine Wirkung: Es erlaubt, Einträge der App-Liste auszublenden. Prüfen mit `npm run admin -- list`.

## v1.2.5 (Dezember 2026) — Eigenes Login-Secret pro App, Admin-Bootstrap, kein Open Redirect, trust proxy, Security-Header, Härtung

**Kurz:** Der externe App-Login (HMAC-Attestation im Non-Custodial-Modus) nutzte **ein** Secret für alle Apps, und die Attestation sagte nicht, für welche App sie gilt. Wer das Secret einer App erbeutete, konnte sich bei allen Apps als beliebige Adresse anmelden. v1.2.5 bringt **Login v2**: Jede App hat ein eigenes Secret, und die App-Origin (Audience) steht im HMAC.

- Neu: `ORANGE_APP_LOGIN_SECRETS=https://app-a=secret,https://app-b=secret`. Dort eingetragene Apps bekommen v2 (`ob_attest_v=2`, `ob_aud`), alle anderen weiter v1 mit `ORANGE_MINTLY_LOGIN_SECRET` – das Update bricht also nichts.
- Neu: `ORANGE_APP_LOGIN_LEGACY=0` schaltet v1 ab, sobald alle Apps umgestellt sind.
- Beim Start loggt der Server, welche vertrauten Apps noch das gemeinsame Secret nutzen.
- Referenz-Verifier für App-Backends (Node und Python, ohne Abhängigkeiten): [contrib/app-login-verify/](contrib/app-login-verify/).
- Spiel-Bridge (`contrib/ilf-mintly-bridge/ilf.js`) nutzt dieselbe Logik – zusammen mit dem Server deployen.
- **Admin-Bootstrap:** Der erste registrierte Nutzer wird nicht mehr automatisch Admin. Admins gibt es nur noch per `npm run admin -- grant <nutzername|user-id>` auf dem Server (`list`, `revoke`) oder über `ORANGE_ADMIN_USERS`, am besten mit User-IDs. Der Status wird zur Laufzeit ausgewertet; ein Eintrag aus der Env zu entfernen entzieht die Rechte. Beim Start warnt der Server vor Nutzernamen in `ORANGE_ADMIN_USERS`, die noch nicht registriert sind – wer so einen Namen zuerst wählt, würde Admin. Bestehende Flags bleiben erhalten, prüfen mit `npm run admin -- list`. (Das Flag schaltet derzeit keine Server-Funktion frei; der Fix schließt eine latente Lücke, bevor neue Admin-Funktionen sie erben.)
- **Kein Open Redirect mehr:** `?pay=…&return=…` und `?verify=…&return=…` nahmen jedes Ziel an – die Wallet-Domain ließ sich für Phishing-Weiterleitungen missbrauchen, bei bereits abgeschlossenen Anfragen sogar ohne Klick. Jetzt prüft der Server `return` (`GET /api/pay/request/:id?return=…` liefert `returnUrl` oder `returnRejected`), und die App leitet nur an diese geprüfte URL weiter. Erlaubt sind die eigenen Origins der Wallet, `ORANGE_TRUSTED_APPS` und die erlaubten Origins des Projekts der Anfrage. **Spiele im Redirect-Modus** ohne Projekt oder mit leerer Origin-Liste müssen ihre Origin dort eintragen, sonst bleibt der Nutzer in der Wallet (Popup-Modus unverändert). Service-Worker-Cache v18.
- **Rate-Limit hinter dem Reverse-Proxy:** Express nutzt jetzt `trust proxy` mit sicherem Standard – `X-Forwarded-For` zählt nur, wenn der direkte Gegenüber lokal ist (loopback, privates Netz, Docker). nginx/Caddy auf demselben Host funktionieren damit ohne Konfiguration, und wer Node direkt erreicht, kann keine IP vortäuschen. Vorher teilten sich alle Nutzer hinter dem Proxy ein Rate-Limit, ein einzelner Bot konnte Login und Registrierung für alle blockieren. Anpassbar mit `ORANGE_TRUST_PROXY` (`0`, Anzahl Hops oder IP/CIDR-Liste); IPv6 wird pro /64 begrenzt; der Server warnt einmalig, wenn ein Proxy-Header ankommt, aber nicht ausgewertet wird. Neu: `ORANGE_BIND_HOST` (z. B. `127.0.0.1`), damit Node nur über den Proxy erreichbar ist.
- **Security-Header:** CSP mit `script-src 'self'` (kein Inline-JS; das Demo-Skript liegt jetzt in `/demo/game.js`), `frame-ancestors 'none'` und `X-Frame-Options: DENY` gegen Clickjacking, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS über HTTPS (`ORANGE_HSTS`, Standard 180 Tage, `0` = aus) und `Cache-Control: no-store` für `/api`. Ohne COOP (Popup-Modus braucht `window.opener`) und ohne CORP (Spiele binden das SDK ein). Fehlermeldungen und Server-Werte in `innerHTML` werden jetzt zusätzlich escaped.
- **Self-Custody-Aktivierung nur mit Passkey:** `/api/wallet/custody/enable` (löscht den Server-Schlüssel) verlangt ein Einmal-Ticket aus dem per Passkey bestätigten Seed-Export – an Nutzer und Passkey gebunden, 5 Minuten gültig. Eine gestohlene Session allein kann kein Wallet mehr unbrauchbar machen. Die App prüft außerdem vor dem unumkehrbaren Schritt, ob sich der verschlüsselte Seed wieder öffnen lässt.
- **Abhängigkeiten:** `npm audit` 0 (vorher: `proxy-addr` kritisch – IP-Spoofing, das `trust proxy` betroffen hätte, `body-parser`- und `qs`-DoS); `qs` per `overrides` fixiert. Aufrufe der App-API brechen nach 10 s ab.
- **Weitere Härtung:** TOTP-Codes gelten genau einmal (Replay-Schutz; auch das Setup-Secret liegt jetzt verschlüsselt). `/login/options` verrät nicht mehr, ob ein Nutzername existiert. Ablehnen von Zahlungs-/Verifizierungsanfragen nur mit Session. Der Master-Key wird in Produktion (`NODE_ENV=production` / `ORANGE_REQUIRE_MASTER_KEY=1`) und über bestehenden verschlüsselten Daten nie automatisch erzeugt; ein gespeicherter Fingerabdruck stoppt den Server bei falschem Key. Neu: `npm run rotate-master-key`. Deploy-Workflow: festgelegter SSH-Host-Key (`DEPLOY_KNOWN_HOSTS`, Pflicht), DB-Backup und automatischer Rollback. Opt-in `ORANGE_APP_LOGIN_FRAGMENT` liefert die Login-Parameter im URL-Fragment statt in der Query. Noch offen, mit Schritt-für-Schritt-Anleitung in [docs/SECURITY.md](docs/SECURITY.md): Apps auf Fragment-Modus umstellen, Client-Fixes in den Spiel-Fork übernehmen, gemeinsamer Passkey-Helper.
- Tests: 166 Unit-Tests (+12 in `tests/app-login-v2.test.js`, inkl. Gegenprobe mit dem Python-Verifier, +6 in `tests/admin-bootstrap.test.js`, +7 in `tests/return-url.test.js`, +7 in `tests/trust-proxy.test.js`, +4 in `tests/security-headers.test.js`, +6 in `tests/custody-enable.test.js`, +7 in `tests/hardening.test.js`, +6 in `tests/key-rotation.test.js`, +3 Fragment-Tests); E2E 39/39 in beiden Modi.

**Umstellung, App für App (Reihenfolge wichtig):** 1. App prüft v2 mit ihrem neuen Secret und nimmt v1 vorerst weiter an; 2. `origin=secret` auf der Wallet eintragen; 3. testen, dann v1 in der App entfernen; 4. wenn alle Apps umgestellt sind: `ORANGE_APP_LOGIN_LEGACY=0` und das gemeinsame Secret löschen. Details: [docs/EXTERNAL_APP_LOGIN.md](docs/EXTERNAL_APP_LOGIN.md) (Abschnitt 4a).

### Upgrade-Hinweise für v1.2.5

1. **Spiel-Fork (wallet.deineapp.com):** Die Fork-Funktionen und App-Patches sind jetzt in diesem Repository. Vor dem Umstieg Live-Stand sichern: [docs/SECURITY.md](docs/SECURITY.md) 3.3.
2. **Master-Key:** Mit `NODE_ENV=production` startet der Server ohne `ORANGE_MASTER_KEY` *und* ohne `data/master.key` nicht mehr. Mit `data/master.key` startet er, warnt aber – Key in ein Secret verschieben (SECURITY.md 4.3). Der erste Start speichert einen Key-Fingerabdruck; ein falscher Key stoppt später den Start.
3. **Deploy-Workflow:** braucht das neue Secret `DEPLOY_KNOWN_HOSTS` (SECURITY.md 4.2); empfohlen `DEPLOY_DB_PATH` für Backups.
4. **Spiele im Redirect-Modus** brauchen ihre Origin in den erlaubten Origins des Projekts oder in `ORANGE_TRUSTED_APPS`.
5. **Reverse-Proxy:** muss `X-Forwarded-For` anhängen; darf die Security-Header der App nicht überschreiben.
6. Admins nach dem Deploy prüfen: `npm run admin -- list`.
7. Eigene Login-Secrets pro App und Fragment-Modus sind opt-in – App für App umstellen (EXTERNAL_APP_LOGIN.md 4a/4b).

## v1.2.4 (Dezember 2026) — Security-Fixes

**Kurz:** Ein Security-Review hat vier kritische Lücken gefunden. Alle sind behoben und mit Regressionstests abgesichert (`tests/security-fixes.test.js`, 22 Tests). Dazu kommen ein App-Fix bei der Self-Custody-Aktivierung, verständlichere Fehlermeldungen und ein E2E-Test, der jetzt auch den Non-Custodial-Modus vollständig prüft. **Vor dem Update die Upgrade-Hinweise unten lesen** – es gibt einen Breaking Change und eine Pflicht-Variable. Sicherheitsmodell, Details und die noch offenen Review-Punkte: **[docs/SECURITY.md](docs/SECURITY.md)**.

### Sicherheit

- **Wallet-Setup mit Besitznachweis:** `POST /api/wallet/setup` leitet die Adresse serverseitig aus dem Public Key ab und verlangt eine Signatur (`proofSignatureB64`) über Instanz, Nutzer und Adresse. Vorher ließ sich eine fremde Adresse registrieren und per App-Login als eigene bestätigen.
- **Zahlungsanfragen an die gebaute Tx gebunden:** `/api/wallet/tx/submit` ändert den Status einer Zahlungsanfrage nur, wenn die Tx-Bytes genau die sind, die `/tx/build` für diese Anfrage gebaut hat. Geprüft wird, bevor irgendetwas on-chain ausgeführt wird. Endzustände (`confirmed`, `rejected`, …) werden nie überschrieben, NFT-Transfers können keine Zahlungsanfrage erfüllen. Vorher setzte jede beliebige Tx mit `payRequestId` die Anfrage auf `confirmed`.
- **Facilitator: Beweis an den Zahler gebunden (Breaking):** Einmal-Nonce in der 402-Antwort + Signatur des Tx-Absenders über Nonce und Digest + Tx jünger als die Nonce. Nonce und Digest werden gemeinsam und genau einmal verbraucht. Damit sind Front-Running, das Wiederverwenden alter Zahlungen und das „Verbrennen“ fremder Belege über `/settle` nicht mehr möglich. Neu: `POST /api/facilitator/nonce`, Header `X-Payment-Nonce`/`X-Payment-Signature`, `x402Nonce` bei `POST /api/agent/station/pay` (der Server signiert dann nur den Digest der gerade ausgeführten Zahlung). Das MCP-Tool `pay_for_resource` nutzt den neuen Ablauf automatisch. Siehe [docs/FACILITATOR.md](docs/FACILITATOR.md).
- **Kein Fallback mehr auf `ORANGE_MASTER_KEY`** für das App-Login-HMAC. `ORANGE_MINTLY_LOGIN_SECRET` ist Pflicht (≥ 32 Zeichen, ≠ Master-Key). Fehlt es, warnt der Server beim Start und der externe App-Login ist deaktiviert.

### App & API

- **Self-Custody-Aktivierung:** Das PRF-Geheimnis wird jetzt genau vom Passkey geholt, mit dem gerade bestätigt wurde. Vorher kam die Auswahl aus einer zwischengespeicherten Liste – bei mehreren Passkeys gab es eine Kontoauswahl oder einen Abbruch, im schlimmsten Fall wurde der Seed für einen bereits gelöschten Passkey verschlüsselt.
- **„Zu wenig Guthaben“ verständlich:** Statt des rohen SDK-Texts „No valid gas coins found …“ antwortet der Server mit `400` und `code: "insufficient-balance"`; die App zeigt „Nicht genug Guthaben für Betrag und Gas (Netzwerkgebühr).“ (EN/DE, andere Sprachen zeigen vorerst Englisch).
- API-Fehler liefern ihren `code` im Client jetzt als `err.code` weiter; `GET /api/config` enthält zusätzlich `rpId`.
- Service-Worker-Cache auf v17 – installierte PWAs laden die neuen Dateien beim nächsten Start.

### Tests

- 108 Unit-Tests (vorher 84), darunter die 22 Security-Regressionstests und ein Paritätstest, dass die Personal-Message-Signatur im Browser byte-identisch zum IOTA-SDK ist.
- E2E: Die virtuellen Authenticatoren unterstützen jetzt PRF. Dadurch läuft der **Non-Custodial-Modus** komplett (`npm run test:e2e:nc`, 35 Checks), und der Umstieg Custodial → Self-Custody wird im Custodial-Lauf erstmals wirklich getestet statt übersprungen (`npm run test:e2e`, 34 Checks).
- E2E unter Windows/macOS: Chrome bzw. Edge werden automatisch gefunden (sonst `CHROMIUM_PATH` setzen); der Modus lässt sich per `--non-custodial` wählen, das funktioniert auch in PowerShell.

### Upgrade-Hinweise für Betreiber

1. **`ORANGE_MINTLY_LOGIN_SECRET` setzen**, falls der App-Login genutzt wird – auf **beiden** Seiten (Orange-Bar und App-Backend) denselben Wert, z. B. `openssl rand -hex 32`. Sonst funktioniert der Login nach dem Update nicht mehr.
2. **Master-Key rotieren, falls das Secret bisher fehlte:** Dann hat die App das HMAC mit `ORANGE_MASTER_KEY` geprüft, d. h. der Master-Key ist der Gegenseite bekannt. Ein Rotations-Skript gibt es noch nicht – alle verschlüsselten Wallet-, Stations- und TOTP-Schlüssel müssen neu verschlüsselt werden.
3. **Facilitator-Clients anpassen:** Clients, die nur `X-Payment-Digest` schicken, bekommen jetzt `402`. Eigene Merchants holen die Nonce per `paywall()` oder `POST /api/facilitator/nonce`.
4. **Bestehende Wallets prüfen:** Wallets, deren `address` nicht zum gespeicherten `public_key` passt, könnten über die alte Lücke angelegt worden sein.
5. **Spiele/Integrationen:** Zusätzlich zum Status `confirmed` den zurückgegebenen `ob_digest` on-chain prüfen (Empfänger und Betrag) – als zweite Absicherung.

## v1.2.0 (Juli 2026) — Facilitator (Zahlungsempfänger für Agenten)

**Kurz:** Agent-Stationen (v1.1.0) machen Agenten zahlungsfähig – aber ohne jemanden, der IOTA annimmt, gibt es nichts zu bezahlen. v1.2.0 schließt diese Lücke mit einem minimalen, **nicht-custodialen** x402-artigen Facilitator: Agent zahlt per `station_pay` **direkt** an eine Merchant-Adresse, Orange-Bar prüft danach nur den Zahlungsbeleg (Tx-Digest) und schaltet die Ressource frei. Architektur, Ablauf & MiCA-Einordnung: **[docs/FACILITATOR.md](docs/FACILITATOR.md)**.

- `POST /api/facilitator/verify` · `POST /api/facilitator/settle` – Vorabprüfung bzw. einmaliger Verbrauch eines Zahlungsbeweises (Replay-Schutz)
- `server/paywall.js` – Middleware für eigene Routen: ohne `X-Payment-Digest` → `402` mit Zahlungsanforderungen, mit gültigem Beweis → durchlassen
- Neues MCP-Tool `pay_for_resource(url)` – ruft eine URL auf, zahlt bei `402` automatisch aus der Agent-Station und ruft erneut mit Beweis auf: der Agent bezahlt eigenständig für eine reale Ressource
- Optionale Demo-Route `GET /api/facilitator/demo/resource` (aktiv mit `ORANGE_FACILITATOR_DEMO_PAYTO`)

## v1.1.1 (Juli 2026)

- **Race Condition bei Agent-Stations-Zahlungen behoben:** zwei gleichzeitige `station_pay`-Aufrufe konnten beide das Tageslimit lesen, bevor einer seine Ausgabe verbucht hatte — das Limit ließ sich so umgehen. Limit-Prüfung und Usage-Buchung laufen jetzt in einer einzigen synchronen DB-Transaktion, bevor die On-Chain-Sendung startet; scheitert die Sendung, wird die Reservierung zurückgebucht.
- **`idempotencyKey` für `POST /api/agent/station/pay`** (und das MCP-Tool `station_pay`) ergänzt: ein Agent-Retry nach Timeout/Fehler mit demselben Key liefert das Ergebnis des ersten Versuchs zurück, statt ein zweites Mal aus dem Float zu zahlen.

## v1.1.0 (Juli 2026) — KI-Agenten

**Kurz:** Orange-Bar spricht jetzt mit KI-Agenten (Cursor, Bots, Scripts) — **ohne** die Passkey-Sicherung der User-Wallet aufzuweichen. Agenten können Guthaben lesen, Zahlungen *vorschlagen* oder aus einem optionalen **Agent-Stations-Float** zahlen. Architektur & MiCA-Hinweise: **[docs/AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md)**.

### Was ist neu?

| Fähigkeit | Was der Agent darf | Wer bestätigt? |
|---|---|---|
| **Lesen** (`read`) | Adresse, Netzwerk, Balance | — |
| **Vorschlagen** (`pay_request`) | Pay-Request anlegen (wie In-Game-SDK) | **Du** per Passkey in der PWA |
| **Stations-Float** (`station_spend`) | Aus separatem Hot-Wallet zahlen | Server (Stations-Key) innerhalb deiner Limits |

Die User-Wallet (PRF/Passkey) wird **nie** vom Agenten signiert. Die Agent-Station ist ein **bewusstes Extra-Float** (Adresse ≠ deine Wallet), analog Barkeeper-Gas — nur kleine Beträge aufladen.

### Einstellungen in der App

Pfad: **Einstellungen → Agenten**

#### 1. Agent-Token anlegen

1. „＋ Agent-Token erstellen“ öffnen  
2. Optionen setzen (siehe Tabelle)  
3. **Mit Passkey erstellen** (Face ID / Fingerabdruck / PIN)  
4. Token `oba_…` **einmalig** per Copy oder QR sichern — danach nicht mehr sichtbar  
5. Später jederzeit **widerrufen** (✕ in der Liste)

| Einstellung | Bedeutung |
|---|---|
| **Bezeichnung** | Name in der Liste und in Push-Hinweisen (z. B. „Cursor“) |
| **Berechtigungen** | `Guthaben lesen` · `Zahlungsanfragen anlegen` · `Aus Station zahlen` |
| **Max. pro Anfrage** | Obergrenze je Vorschlag/Stations-Zahlung (IOTA, leer = keines) |
| **Tageslimit** | Summe pro UTC-Tag (IOTA, leer = keines) |
| **Gültig (Tage)** | Ablauf des Tokens (1–365, Standard 30) |
| **Netzwerk-Bindung** | Nur `testnet` / `devnet` / `mainnet` — oder beliebig |
| **Projekt-ID** | Optional: nur mit diesem Barkeeper-Projekt |
| **An Station binden** | Optional: `station_spend` nur für diese Station |
| **Erlaubte Adressen** | Allowlist (eine `0x…` pro Zeile, leer = alle) |

#### 2. Agent-Station (optional, für autonome Ausgaben)

1. „＋ Station erstellen“ → Passkey  
2. Stations-**Adresse** kopieren und mit einer normalen Wallet-Überweisung aufladen  
3. Limits an der Station setzen (Max / Tag / Allowlist / Netzwerk)  
4. Token mit Scope **Aus Station zahlen** erzeugen (idealerweise an die Station gebunden)

Ohne Station bleiben Agenten im sicheren **Propose-only**-Modus: sie legen Pay-Requests an, du bestätigst in der PWA.

### So funktioniert’s mit Cursor / MCP

1. Token in den Einstellungen erzeugen und kopieren  
2. MCP konfigurieren (Beispiel):

```json
{
  "mcpServers": {
    "orange-bar": {
      "command": "node",
      "args": ["mcp/orange-bar-mcp.js"],
      "env": {
        "ORANGE_BAR_URL": "https://deine-orange-bar.example",
        "ORANGE_BAR_AGENT_TOKEN": "oba_…"
      }
    }
  }
}
```

3. Oder: `npm run mcp` mit denselben Umgebungsvariablen  

**MCP-Tools:** `get_balance` · `create_payment` · `get_payment_status` · `list_stations` · `station_pay`

### REST auf einen Blick

| Wer | Endpunkt | Zweck |
|---|---|---|
| Du (Session) | `POST /api/agent/tokens/prepare` + `/confirm` | Token mit Passkey |
| Du (Session) | `POST /api/agent/stations/prepare` + `/confirm` | Station mit Passkey |
| Agent (Bearer) | `GET /api/agent/wallet/summary` | Balance lesen |
| Agent (Bearer) | `POST /api/agent/pay/request` | Zahlung vorschlagen |
| Agent (Bearer) | `POST /api/agent/station/pay` | Aus Float zahlen |

### Sicherheit (unverändert im Kern)

- Jede Bewegung aus der **User-Wallet** braucht weiterhin frische **WebAuthn**-Bestätigung  
- Token nur als SHA-256-Hash in der DB; Klartext einmalig  
- Widerruf sofort wirksam  
- Station und User-Adresse bleiben getrennt — kein Commingling mit dem Passkey-Wallet  

## v1.0.5 (Juli 2026)

- **App-Login im Non-Custodial-Modus:** HMAC-Attestation (`ORANGE_MINTLY_LOGIN_SECRET`) statt Server-Signatur – wiederhergestellt (war auf dem Live-Server als lokaler Patch)

## v1.0.4 (Juli 2026)

- **Pack-/Spiel-Freischaltung:** Pay-Request gilt als `confirmed`, sobald ein Tx-**Digest** vorliegt (nicht erst bei perfektem Effects-Status)
- Redirect übergibt zusätzlich `ob_digest`; SDK `checkReturn()` nutzt Digest + längeres Polling — behebt „Paket gekauft, aber Öffnen führt zurück zur Auswahl“

## v1.0.3 (Juli 2026)

- **Fix In-Game-Zahlungen:** Pay-Request-Status wird nach erfolgreicher Tx zuverlässig `confirmed` (Status aus `waitForTransaction`, nicht aus der ersten RPC-Antwort)
- **SDK `checkReturn()`:** kurzes Polling, wenn Redirect `ob_status=confirmed` meldet, die API aber noch `pending` ist — behebt „Zahlung nicht bestätigt“ obwohl IOTA abgegangen sind

## v1.0.2 (Juli 2026)

**Kurz:** Non-Custodial braucht **Passkey-PRF** (Schlüsselableitung aus dem Passkey). Viele **ältere Handys** unterstützen Passkeys (PIN/Fingerabdruck), aber **kein PRF** — Registrierung im Standard-Modus scheitert dort nicht mehr erst nach der Passkey-Abfrage, sondern wird **vorher erklärt**.

### PRF-Gerätecheck auf dem Login-Bildschirm

Beim Öffnen der App (Non-Custodial-Modus) prüft Orange-Bar per `PublicKeyCredential.getClientCapabilities()`, ob der Browser **`extension:prf`** meldet:

| Anzeige | Bedeutung |
|---|---|
| **Grüner Haken ✓** | PRF verfügbar — Non-Custodial-Registrierung möglich |
| **Rotes ✗** | Kein PRF (typisch ältere Geräte/Browser) — Registrierung gesperrt, mit Hinweisen |
| **Gelbes ?** | Browser meldet PRF nicht — Registrierung versuchbar, bei Fehler gleiche Alternativen |

### Pragmatischer Ansatz (kein largeBlob)

Wir nutzen **bewusst kein** WebAuthn-`largeBlob` für Wallet-Seeds (falsches Werkzeug, fragmentierter Support). Stattdessen:

1. **PRF** — Standardweg für Non-Custodial (wie in v1.0.0)
2. **Neueres Gerät / aktueller Browser** (z. B. Chrome, Safari mit PRF)
3. **Custodial-Modus** durch den Betreiber (`ORANGE_CUSTODIAL_MODE=1`) für Geräte ohne PRF — siehe **[docs/CUSTODIAL.md](docs/CUSTODIAL.md)**

Betreiber und Nutzer sehen auf dem Login klar, ob das Gerät für Non-Custodial geeignet ist.

## v1.0.1 (Juli 2026)

- **Rechtstexte** per `ORANGE_LEGAL_*` (Impressum, Datenschutz, AGB) — **[docs/LEGAL.md](docs/LEGAL.md)**
- **Haftungsausschluss:** mitgelieferte Rechtstexte sind unverbindliche Vorlagen; keine Haftung der Projektautoren

## Was ist neu in v1.0.0? (Juli 2026)

**Kurz:** Orange-Bar ist ab Version **1.0.0** standardmäßig **Non-Custodial**. Der Server signiert keine Nutzer-Transaktionen mehr – Schlüssel werden per **Passkey-PRF** auf dem Gerät abgeleitet. Das ist eine bewusste **Architektur- und Compliance-Entscheidung**, nicht nur ein Feature-Update.

### Warum diese Änderung?

Bis v0.1.x war Orange-Bar **standardmäßig custodial**: Der Server erzeugte und hielt verschlüsselte Nutzer-Schlüssel. Für Business-Betrieb in der EU bedeutet das in der Regel **MiCA-CASP-Pflicht** (Verwahrgeschäft, u. a. ~125.000 € Eigenkapital, AML/KYC, BaFin-Zulassung). Für ein Self-Hosted-In-Game-Wallet-Projekt ohne diese Ressourcen ist das keine tragfähige Default-Annahme.

**v1.0.0 dreht das um:**

| Vorher (v0.1.x) | Jetzt (v1.0.0) |
|---|---|
| Custodial = Standard | **Non-Custodial = Standard** |
| Self-Custody optional (Toggle) | PRF-Wallet bei Registrierung |
| Server signiert nach Passkey | **Gerät signiert**, Server broadcastet nur |
| MiCA-Risiko für Betreiber hoch | **Deutlich geringer** für Nutzer-Wallets |

### Zwei Modi – ein Repository

Es gibt **keinen separaten Branch-Zwang** – beide Modi leben im gleichen Code:

| Modus | Aktivierung | Wann sinnvoll? |
|---|---|---|
| **Non-Custodial** | *(nichts setzen)* | Produktion, EU-Business, Mainnet |
| **Custodial** (Legacy) | `ORANGE_CUSTODIAL_MODE=1` | Demos, Geräte ohne PRF, bewusst mit Compliance |

Custodial zeigt **Warnbanner** in der App und **Startup-Warnungen** im Server-Log. Details: **[docs/CUSTODIAL.md](docs/CUSTODIAL.md)**.

### Impressum & Datenschutz (Betreiber-Pflicht)

Jeder, der Orange-Bar **öffentlich** hostet, muss als **Diensteanbieter** erkennbar sein – **unabhängig** vom Wallet-Modus (Non-Custodial oder Custodial). Setze die Umgebungsvariablen `ORANGE_LEGAL_*`; die App verlinkt dann Impressum, Datenschutz und AGB.

**Wichtigste Variable:** `ORANGE_LEGAL_NAME` = **dein** offizieller Firmen- oder Personenname (nicht nur „Orange-Bar“).

Vollständige Erklärung aller Felder mit Beispielen: **[docs/LEGAL.md](docs/LEGAL.md)**.

> **Haftungsausschluss:** Die mitgelieferten Rechtstexte (Impressum, Datenschutz, AGB) sind unverbindliche Vorlagen. Die Projektautoren übernehmen **keine Haftung** für deren Vollständigkeit, Richtigkeit oder rechtliche Angemessenheit. Jeder Betreiber ist selbst für rechtskonforme Texte verantwortlich.

### Migration für bestehende Deployments

1. **Neue Instanz / frische DB:** Einfach v1.0.0 deployen – neue Nutzer bekommen automatisch PRF-Wallets.
2. **Bestehende custodial Nutzer:** Alte Konten in der DB haben weiterhin Server-Keys → sie können direkt im Non-Custodial-Modus migrieren: Die App zeigt für solche Altkonten den Self-Custody-Toggle (Mehr → Sicherheit); Senden ist bis zur Migration gesperrt. Alternativ mit `ORANGE_CUSTODIAL_MODE=1` betreiben.
3. **Barkeeper-Gas-Stationen:** Unverändert – das sind **deine** Betriebs-Wallets, kein Nutzer-Custody.

### Technische Highlights v1.0.0

- `POST /api/wallet/setup` – PRF-first Wallet nach Registrierung
- `GET /api/config` – Modus für Frontend (`walletMode`, `custodialMode`)
- Client-Signatur für IOTA **und NFTs**; SDK-Zahlungen mit `payRequestId` gefixt
- Identity Phase 1–2 (Alters-Gates) bleibt erhalten; `did:key` aus Wallet-Public-Key

---

> ⚠️ **Gesunde Skepsis ist wichtig.** Orange-Bar ist bewusst für **In-Game-Währungen und
> kleine Beträge** gedacht – für ein leichtgewichtiges Spiel-/App-Erlebnis, nicht als Tresor.
> Lade **keine großen Ersparnisse** hinein. Bei jeder Wallet gilt: nur so viel einzahlen,
> wie man im Zweifel verschmerzen kann.

Orange-Bar ist eine mobile Wallet-App (PWA) für **IOTA und NFTs**, bei der alles über
**Passkeys** läuft: Konto erstellen, anmelden und **jede Transaktion mit Face ID,
Fingerabdruck oder Geräte-PIN bestätigen** – ganz ohne Seed-Phrase mit 24 Wörtern.

<p align="center">
  <img src="docs/screenshots/onboarding.png" width="230" alt="Onboarding: Deine Wallet, dein Gesicht ist der Schlüssel">
  <img src="docs/screenshots/wallet-home.png" width="230" alt="Wallet-Startseite mit Guthaben und Aktivitäts-Feed">
  <img src="docs/screenshots/barkeeper.png" width="230" alt="Barkeeper-Panel: Projekt, Gas Station, Pro-Nutzer-Limit">
  <img src="docs/screenshots/devices.png" width="230" alt="Geräte- und Passkey-Verwaltung">
</p>

## Funktionsüberblick

- 📱 **Läuft überall**: im mobilen Browser, und als installierbare App auf Android
  („Zum Startbildschirm hinzufügen“) und iPhone (Teilen → „Zum Home-Bildschirm“).
- 🔐 **Passkey statt Seed-Phrase**: Registrierung und Login per WebAuthn
  (`userVerification: required`).
- 👆 **Auch für ältere Handys**: WebAuthn akzeptiert das, womit das Gerät entsperrt
  wird – Face ID, Fingerabdruck **oder den Bildschirmsperr-Code (PIN/Muster)**.
  Handys ohne Biometrie bestätigen Transaktionen einfach mit ihrem Geräte-Code.
- 🙂 **Jede Transaktion einzeln bestätigt**: Senden von IOTA oder NFTs erzeugt eine
  Passkey-Challenge, die fest an genau diese Transaktionsdaten gebunden ist.
- 🪙 **IOTA & NFTs**: Guthaben anzeigen, empfangen, an beliebige Adressen senden
  (IOTA-Rebased-Netzwerk über `@iota/iota-sdk`).
- 🌐 **Netzwerk-Umschalter**: **Testnet / Devnet / Mainnet** direkt in der App
  wechseln (pro Nutzer gespeichert, Mainnet mit Sicherheitswarnung). Dieselbe
  Adresse gilt auf allen Netzwerken.
- 🔒 **Optionale 2FA (TOTP)**: pro Konto per Schalter aktivierbar, kompatibel mit
  Google Authenticator, Aegis, 1Password – Einrichtung per QR-Code.
- 🔑 **Mehrere Passkeys/Geräte pro Konto**: Handy, Tablet oder Ersatzschlüssel
  hinzufügen, damit du nie ausgesperrt bist; der letzte Passkey lässt sich nicht löschen.
- 🔔 **Push bei Zahlungseingang**: Web-Push-Benachrichtigung, sobald Guthaben eintrifft.
- 🍹 **Barkeeper-Modell**: Wer Orange-Bar einbindet, betreibt eine eigene Gas Station
  und legt fest, wie viel Gas jeder Nutzer beziehen darf (siehe unten).
- 🎮 **In-Game-SDK**: Spiele binden `sdk/orange-bar-sdk.js` ein und fordern Zahlungen
  an – der Nutzer bestätigt im Orange-Bar-Popup per Passkey. Popup **und**
  mobilfreundlicher Redirect-Modus.
- 🛡️ **Optionaler Self-Custody-Modus (Beta)**: non-custodial über die WebAuthn-**PRF**-
  Erweiterung – der Schlüssel wird aus dem Passkey abgeleitet, der Server löscht seine
  Kopie, und der Browser signiert Transaktionen **lokal**. Die clientseitige Signatur ist
  nachweislich byte-identisch zu `@iota/iota-sdk` (siehe `tests/iota-sign.test.js`). Nur
  für fortgeschrittene Nutzer/kleine Beträge: Passkey und Seed-Backup verloren bedeutet
  unwiederbringlich verlorene Mittel.
- 🌍 **16 Sprachen**: automatische Erkennung, Umschalter in der App, Rechts-nach-links
  für Arabisch.
- 🎨 **Modernes Mobile-UI**: Glassmorphism, Bottom-Tab-Navigation, QR-Codes,
  Aktivitäts-Feed, haptisches Feedback.

<p align="center">
  <img src="docs/screenshots/receive-qr.png" width="230" alt="Empfangen-Ansicht mit QR-Code">
  <img src="docs/screenshots/settings-i18n.png" width="230" alt="Einstellungen mit Sprachumschalter">
</p>

## Barkeeper-Modell (überall einbindbar)

Orange-Bar ist so gebaut, dass **jeder es einbinden** kann. Wer die App in sein
Spiel/Projekt integriert, wird zum **Barkeeper** – dem Admin seines eigenen Bereichs:

- Jeder angemeldete Nutzer kann unter *Mehr → Barkeeper* ein **Projekt** erstellen und
  wird damit dessen Barkeeper.
- Jedes Projekt hat eine **eigene Gas Station** (ein eigenes Wallet, das der Barkeeper
  von außen mit IOTA auflädt).
- Der Barkeeper legt **Gas pro Bezug** und die **maximale Anzahl Bezüge pro Nutzer**
  fest. So kann jeder Endnutzer von jedem Smartphone sofort loslegen, ohne selbst Gas
  zu besorgen – der Barkeeper behält das Budget in der Hand.
- Jedes Projekt hat eine **Origin-Allowlist**: nur die eigenen Seiten des Barkeepers
  dürfen Zahlungsanfragen stellen oder Gas beziehen – das schützt die Station vor
  Missbrauch.

Einbinden mit Projekt-ID:

```html
<script src="https://deine-orange-bar/sdk/orange-bar-sdk.js"></script>
<script>
  const ob = new OrangeBar('https://deine-orange-bar', { projectId: 'proj_…' });
  const result = await ob.requestPayment({ to: '0x…', amountIota: '1.5', memo: 'Schwert' });
</script>
```

Gehört eine Zahlungsanfrage zu einem Projekt, bietet Orange-Bar dem Spieler **„Gas holen"**
an (und füllt bei leerem Guthaben einmal automatisch auf) – finanziert aus der Station des
Barkeepers und begrenzt durch das Pro-Nutzer-Limit.

> Jede Station ist ein eigenes custodial Ed25519-Wallet; ihr Schlüssel wird wie die
> Nutzer-Wallets mit AES-256-GCM verschlüsselt abgelegt. Projekt-Secrets werden nur als
> SHA-256-Hash gespeichert. Das Pro-Nutzer-Limit wird race-sicher durchgesetzt (eine
> „pending"-Reservierung in einer DB-Transaktion vor der On-Chain-Auszahlung).

## Self-Custody (optional, non-custodial via WebAuthn-PRF)

Standardmäßig ist Orange-Bar **custodial** (der Server hält den verschlüsselten
Schlüssel – beste UX). Wer volle Selbstverwahrung will, aktiviert unter
*Mehr → Sicherheit → Self-Custody* den **non-custodial-Modus**:

1. Der Seed wird **einmalig** per Passkey-Bestätigung exportiert (nur solange
   noch custodial).
2. Aus dem Passkey wird über die **WebAuthn-PRF-Erweiterung** ein Geheimnis
   abgeleitet, das den Seed clientseitig mit AES-256-GCM verschlüsselt.
3. Der Server **löscht seine Kopie** des Schlüssels und speichert nur noch den
   PRF-verschlüsselten Seed. Ab dann **signiert der Browser lokal**: der Server
   baut die Transaktions-Bytes, das Gerät entschlüsselt den Seed per Passkey und
   erzeugt die Ed25519-Signatur; nur die fertige Signatur geht zurück.

Die clientseitige Signatur ist **byte-identisch** zu der des `@iota/iota-sdk`
(Intent „TransactionData" → BLAKE2b-256 → Ed25519 → 1+64+32-Byte-Signatur) –
`tests/iota-sign.test.js` beweist das gegen das SDK, ohne Netzwerk.

> **Ehrlicher Hinweis:** Non-custodial heißt volle Eigenverantwortung. Verlierst du
> Passkey **und** Seed-Backup, sind die Mittel unwiederbringlich – es gibt keine
> Server-Wiederherstellung. Deshalb ist der Modus **Beta**, opt-in und nur für
> kleine In-Game-Beträge empfohlen. Er braucht einen Browser/Authenticator mit
> PRF-Unterstützung; ohne PRF bleibt es beim (bequemeren) custodial-Modus.

### Wo wird der Passkey mit dem Seed verbunden – und wo wird das gespeichert?

Die Verbindung passiert **ausschließlich auf dem Gerät** (im Browser), nie auf dem
Server. Die komplette Logik steckt in [`public/prf.js`](public/prf.js) und
[`public/app.js`](public/app.js):

1. **PRF-Ausgabe holen** — `getPrfOutput()` (`public/prf.js`) startet eine
   WebAuthn-Abfrage mit der **PRF-Erweiterung** (fester Eval-Salt
   `orange-bar/self-custody/v1`). Der Authenticator liefert daraufhin ein
   **32-Byte-Geheimnis, das je Passkey einzigartig und stabil** ist. Dieses
   Geheimnis verlässt das Gerät nie.
2. **Seed-Ableitung (neue Konten)** — `setupNonCustodialWallet()`
   (`public/app.js`) leitet aus der PRF-Ausgabe per **HKDF-SHA-256**
   (Info `orange-bar/wallet-seed/v1`) direkt den 32-Byte-Ed25519-Wallet-Seed ab
   (`deriveSeedFromPrf()`). **Hier ist die eigentliche Verbindung Passkey ↔ Seed:**
   derselbe Passkey ergibt deterministisch immer denselben Seed.
3. **Verschlüsselung** — aus derselben PRF-Ausgabe wird ein separater
   **AES-256-GCM-Schlüssel** abgeleitet (HKDF, Info `orange-bar-aes`);
   `wrapSeed()` verschlüsselt damit den Seed zu `base64(iv‖ciphertext)`.
   Bei der Migration alter custodial Konten wird stattdessen der einmalig
   exportierte Server-Seed so verschlüsselt (Punkt 2 entfällt dann).

**Gespeichert wird Folgendes:**

| Was | Wo | Wer kann es lesen |
|---|---|---|
| Privater Passkey-Schlüssel | Nur im Secure-Element/Authenticator des Geräts | Nur das Gerät (nach Face ID/Fingerabdruck/Code) |
| PRF-verschlüsselter Seed (`wrapped`) | Server-SQLite, Tabelle `self_custody_keys` (eine Zeile pro Passkey: `user_id`, `credential_id`, `wrapped`) — Schema in [`server/db.js`](server/db.js), Migration v6 | Niemand ohne die PRF-Ausgabe des passenden Passkeys — der Server kann ihn **nicht** entschlüsseln |
| Klartext-Seed | **Nirgends dauerhaft** — er existiert nur flüchtig im Browser-RAM während Setup/Signierung und wird danach genullt (`seed.fill(0)`) | – |

**Besitznachweis beim Setup (seit v1.2.4):** Mit dem frisch abgeleiteten Seed
signiert das Gerät zusätzlich die Nachricht
`Orange-Bar wallet setup\nrp:<rpId>\nuser:<userId>\naddress:<adresse>` (IOTA Personal
Message, `signPersonalMessage()` in `public/iota-sign.js`). Der Server leitet die
Adresse selbst aus dem Public Key ab und registriert sie nur mit gültiger Signatur
(`initSelfCustodyWallet()` in `server/wallet.js`, Prüfung in `server/proof.js`).
So kann niemand eine fremde Adresse als seine eigene eintragen.

Der verschlüsselte Blob geht per `POST /api/wallet/setup` (Neuanlage) bzw.
`…/custody/enable` / `…/custody/enroll` (Migration / weiteres Gerät) an den
Server (`server/routes/wallet.js`). Beim Umschalten auf Self-Custody setzt
`enableSelfCustody()` (`server/wallet.js`) den serverseitigen Schlüssel
(`wallets.key_ciphertext`) auf einen leeren Blob — der Server kann ab dann
nicht mehr signieren. Zum Signieren entschlüsselt das Gerät den Blob lokal
(`unwrapSeed()`), signiert und schickt **nur die fertige Signatur** zurück.

## Zwei-Faktor-Authentifizierung (optional)

Unter *Mehr → Sicherheit* per Schalter aktivierbar: QR-Code scannen (oder Secret
manuell eintippen), ersten Code eingeben – fertig. Ab dann verlangt jeder Login
nach dem Passkey zusätzlich den TOTP-Code. Deaktivieren erfordert einen gültigen
aktuellen Code.

## In-Game-Zahlungen (SDK)

```html
<script src="https://deine-orange-bar-domain/sdk/orange-bar-sdk.js"></script>
<script>
  // Optional mit projectId (Barkeeper-Projekt): { projectId: 'proj_…' }
  const ob = new OrangeBar('https://deine-orange-bar-domain');
  const result = await ob.requestPayment({
    to: '0x…',                // Empfängeradresse des Spiels
    amountIota: '1.5',
    memo: 'Schwert des Feuers',
  });
  if (result.status === 'confirmed') {
    // Item freischalten – result.digest ist der Transaktions-Digest
  }
</script>
```

Das SDK legt über `POST /api/pay/request` eine Zahlungsanfrage an und liefert das
Ergebnis per `postMessage` **und** Status-Polling zurück. Über `mode` wählst du,
wie Orange-Bar geöffnet wird:

| `mode` | Verhalten | Wofür |
|---|---|---|
| `'popup'` | Orange-Bar in einem Fenster (`/?pay=<id>`) | Desktop |
| `'redirect'` | Ganze Seite navigiert zu Orange-Bar und kehrt mit `?ob_pay=<id>&ob_status=…` zurück | Mobil / In-App-Browser, die Popups blocken |
| `'auto'` (Standard) | Popup, mit automatischem Redirect-Fallback bei Blockade | überall |

Im Redirect-Modus rufst du beim Laden der Spielseite `await ob.checkReturn()` auf –
es liest das Ergebnis aus der URL, holt den finalen Status nach und bereinigt die
URL. Zahlungsanfragen lassen sich in Orange-Bar auch **ablehnen** (Reject);
im Redirect-Modus kehrt der Nutzer dann mit `ob_status=rejected` zurück.

**Rückkehrziel muss freigegeben sein (seit v1.2.5):** Die Wallet leitet nur an Origins
zurück, die in den erlaubten Origins des Projekts (`projectId` + Origins im
Barkeeper-Bereich), in `ORANGE_TRUSTED_APPS` oder bei der Wallet selbst stehen. Jedes
andere `return` wird ignoriert, der Nutzer bleibt in der Wallet; der Popup-Modus
(`postMessage`) ist davon nicht betroffen.

Eine anklickbare Demo (Popup **und** Redirect) liegt unter
[`/demo/game.html`](public/demo/game.html).

```js
// Redirect-Variante (mobilfreundlich)
await ob.requestPayment({ to, amountIota: '1.5', memo: 'Schwert', mode: 'redirect' });
// … nach Rückkehr, beim Laden der Spielseite:
const res = await ob.checkReturn(); // { id, status, digest? } oder null
```

### Wallet mit Spiel verknüpfen (Redirect)

```js
// Spiel leitet zur Orange-Bar (api + returnUrl in ORANGE_TRUSTED_APPS freischalten):
ob.openWalletLogin({
  api: 'https://deineapp.com/api',
  returnUrl: 'https://deineapp.com/auth/done',
  // mode: 'payout' — nur Adresse, ohne Login-Challenge
});

// Auf der Callback-Seite:
const auth = ob.checkLoginReturn();
// login: { kind, address, nonce, signature|attest, exp?, displayName? }
// payout: { kind: 'payout', address }
if (auth) { /* serverseitig nonce + Signatur/Attest prüfen */ }
```

## Lokal ausprobieren (nur Entwicklung)

```bash
npm install
npm start
```

Dann **auf demselben Rechner** im Browser die Adresse öffnen, die nach dem Start im Terminal steht, Nutzernamen wählen,
**„Konto mit Passkey erstellen“** – fertig. Beim Erstellen wird automatisch eine
IOTA-Adresse (testnet) angelegt.

> ⚠️ **Diese Test-Adresse geht nur auf dem eigenen Rechner.** Echte Nutzer rufen die Wallet
> unter deiner eigenen Adresse auf, zum Beispiel `https://wallet.deineapp.com`.
> - **Vom Handy aus funktioniert die Test-Adresse nicht.**
> - **Passkeys brauchen HTTPS mit einer echten Domain** (Ausnahme: der eigene Rechner). Fürs Testen vom Handy einen Tunnel (Cloudflare Tunnel, ngrok,
>   Tailscale) nutzen und `ORANGE_RP_ID` + `ORANGE_ORIGINS` auf die Domain setzen.

## Produktiv betreiben

> **Eigener Server (z. B. `wallet.deineapp.com`):** Deploy läuft **manuell auf dem Server**, nicht automatisch mit GitHub-Push. Checkliste und Live-Prüfung: **[docs/DEPLOY.de.md](docs/DEPLOY.de.md)** · `.\scripts\verify-live-deploy.ps1` · **Externe Apps / Login:** **[docs/EXTERNAL_APP_LOGIN.md](docs/EXTERNAL_APP_LOGIN.md)**

Orange-Bar ist ein **selbst zu hostender Dienst**. Für einen echten Einsatz:

1. Server hinter **HTTPS auf einer eigenen Domain** deployen (z. B. `wallet.deineapp.com`).
2. `ORANGE_RP_ID=wallet.deineapp.com`, `ORANGE_ORIGINS=https://wallet.deineapp.com`
   und einen festen `ORANGE_MASTER_KEY` (`openssl rand -hex 32`) setzen – ohne den
   Master-Key als Secret sind die (custodial) Wallet-Schlüssel nicht sicher.
3. Für **Mainnet**: die Gas Station(s) der Barkeeper-Projekte mit echten IOTA
   aufladen – Auszahlungen sind reale On-Chain-Transaktionen.
4. **Erst auf Testnet durchspielen** und vor echtem Wert ein Security-Review machen.
   Dies ist kein auditiertes Produkt; custodial heißt, der Betreiber ist für die
   Schlüssel verantwortlich (daher die Empfehlung: nur kleine In-Game-Beträge).
5. **Orange-Bar in eine kommerziell vertriebene App eingebettet?** Ab Dezember 2027
   verlangt der EU Cyber Resilience Act für solche Produkte eine CE-Kennzeichnung —
   siehe **[docs/CE.md](docs/CE.md)**: wer betroffen ist, die Selbstbewertungs-Schritte
   und die Kosten.

## Netzwerke: Testnet / Devnet / Mainnet

Der Umschalter (Pille oben rechts oder *Mehr → Netzwerk*) wechselt zwischen den
drei IOTA-Netzwerken; die Wahl wird pro Nutzer gespeichert. **Dieselbe Adresse
gilt auf allen Netzwerken** – nur Guthaben, NFTs und Aktivität unterscheiden sich.
Mainnet erfordert eine ausdrückliche Bestätigung („echtes IOTA"). Eigene
RPC-Endpunkte lassen sich je Netzwerk über `ORANGE_IOTA_RPC_{TESTNET,DEVNET,MAINNET}`
setzen.

## Wie die Sicherheit funktioniert

1. **Konto = Passkey.** Bei der Registrierung erzeugt das Gerät ein
   Passkey-Schlüsselpaar (discoverable credential); der öffentliche Schlüssel
   liegt am Server, der private bleibt in der Secure Enclave des Geräts.
2. **Wallet-Schlüssel custodial, verschlüsselt.** Pro Nutzer wird ein
   Ed25519-Keypair für IOTA erzeugt und mit AES-256-GCM (Master-Key)
   verschlüsselt in SQLite abgelegt. Der Nutzer braucht nie eine Seed-Phrase.
3. **Transaktionen sind zweistufig.** `POST /api/wallet/tx/prepare` speichert die
   Transaktionsdaten serverseitig zusammen mit einer frischen WebAuthn-Challenge
   (TTL 120 s, Einmal-Verwendung). Erst wenn `POST /api/wallet/tx/confirm` die
   Passkey-Signatur (mit User-Verification) erfolgreich prüft, wird **genau die
   gespeicherte Transaktion** signiert und ins IOTA-Netzwerk gesendet.
   Manipulation der Daten zwischen Anzeige und Bestätigung ist damit ausgeschlossen.
4. **Optionale 2FA (TOTP).** Ist sie aktiv, liefert der Passkey-Login nur ein
   kurzlebiges Ticket; erst der korrekte 6-stellige Authenticator-Code (RFC 6238,
   ±1 Zeitfenster, max. 5 Versuche) erstellt die Session. Das TOTP-Secret wird
   ebenfalls verschlüsselt gespeichert.
5. **Brute-Force-Schutz.** Auth- und 2FA-Endpunkte sind pro IP rate-limitiert
   (Sliding Window). Die In-Game-Pay-API ist bewusst CORS-offen, die
   Wallet-API strikt same-origin und session-gebunden.
6. **Gezieltes `postMessage`.** Das Popup meldet Zahlungsergebnisse nur an die
   konkrete Origin des anfragenden Spiels zurück (kein Wildcard-`*`).
7. **Mandanten-Trennung (Barkeeper).** Projekt-Secrets werden nur als SHA-256-Hash
   gespeichert; jedes Projekt hat eine Origin-Allowlist; das Pro-Nutzer-Gas-Limit wird
   race-sicher durchgesetzt (eine „pending"-Reservierung in einer DB-Transaktion vor der
   On-Chain-Auszahlung), und der Gas-Bezug hängt an einer bereits origin-geprüften
   Zahlungsanfrage. Der Gas-Endpunkt ist zusätzlich rate-limitiert.
8. **Geräte-Code für ältere Handys.** `authenticatorSelection` verlangt keine Biometrie,
   nur `userVerification: required`. Damit erfüllt auf Geräten ohne Face ID/Fingerabdruck
   der **Bildschirmsperr-Code** (PIN/Muster) die Nutzerverifikation – die App bleibt so
   auch mit älteren Smartphones kompatibel.

## Konfiguration

Alle Optionen per Umgebungsvariable, siehe [`.env.example`](.env.example):

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORT` | Server-Port | `8787` |
| `ORANGE_RP_ID` | WebAuthn-Domain (ohne Protokoll), z. B. `wallet.deineapp.com` | nur eigener Rechner |
| `ORANGE_ORIGINS` | Erlaubte Browser-Origins (kommagetrennt), z. B. `https://wallet.deineapp.com` | nur eigener Rechner |
| `ORANGE_IOTA_NETWORK` | Standard-Netzwerk für neue Nutzer | `testnet` |
| `ORANGE_IOTA_RPC_TESTNET/DEVNET/MAINNET` | Eigene RPC-Endpunkte je Netzwerk (optional) | – |
| `ORANGE_MASTER_KEY` | 32-Byte-Hex-Key für die Wallet-/2FA-Verschlüsselung (**Pflicht in Produktion**, `openssl rand -hex 32`) | wird in `data/master.key` erzeugt |
| `ORANGE_VAPID_PUBLIC/PRIVATE/SUBJECT` | Web-Push-Schlüssel | werden in `data/vapid.json` erzeugt |
| `ORANGE_DB_PATH` | SQLite-Pfad | `data/orange-bar.db` |
| `ORANGE_BARKEEPER_MODE` | Wer Projekte anlegen darf: `open` \| `allowlist` \| `disabled` | `open` |
| `ORANGE_BARKEEPER_ALLOWLIST` | Bei `allowlist`: Nutzernamen oder User-IDs (kommagetrennt) | – |

## API-Überblick

| Route | Zweck |
|---|---|
| `POST /api/auth/register/options` / `verify` | Passkey-Registrierung (legt Konto + Wallet an) |
| `POST /api/auth/login/options` / `verify` | Passkey-Login |
| `POST /api/auth/login/2fa` | Zweiter Login-Schritt bei aktiver 2FA (TOTP) |
| `GET /api/auth/me` · `POST /api/auth/logout` | Session |
| `GET /api/auth/credentials` · `POST …/add/options` · `…/add/verify` · `DELETE …/:id` | Passkeys/Geräte verwalten |
| `GET /api/push/vapid` · `POST /api/push/subscribe` · `…/unsubscribe` | Web-Push-Abos |
| `POST /api/2fa/setup` · `/enable` · `/disable` | 2FA einrichten/aktivieren/deaktivieren |
| `GET /api/wallet/summary` | Adresse + IOTA-Guthaben (aktives Netzwerk) |
| `POST /api/wallet/network` | Netzwerk umschalten (testnet/devnet/mainnet) |
| `GET /api/wallet/nfts` | Eigene NFTs/Objekte (mit Display-Metadaten) |
| `GET /api/wallet/activity` | Letzte Transaktionen |
| `POST /api/wallet/tx/prepare` / `confirm` | Senden (IOTA oder NFT) mit Passkey-Bestätigung (custodial) |
| `GET /api/wallet/custody` · `POST …/custody/export/*` · `…/custody/enable` · `…/custody/enroll` | Self-Custody: Status, Seed-Export, aktivieren, Gerät hinterlegen |
| `POST /api/wallet/tx/build` · `/tx/submit` | Self-Custody: Tx-Bytes bauen · clientseitig signierte Tx ausführen |
| `GET/POST /api/projects` · `PATCH/DELETE /api/projects/:id` | Barkeeper-Projekte verwalten |
| `POST /api/projects/:id/secret` · `POST /api/app-login/token` | Neues Projekt-Secret · Login-Code einlösen (fremde Spiele, docs/EXTERNAL_APP_LOGIN.md 0) |
| `GET /api/directory` · `POST /api/directory/:id/report` · `/:id/hide` · `GET/POST/DELETE /api/projects/:id/listing` | App-Liste lesen · melden · ausblenden (Admin) · eigener Eintrag |
| `POST /api/projects/claim-gas` | Gas aus der Projekt-Station beziehen (an Zahlungsanfrage gebunden) |
| `GET /api/projects/:id/grants` · `/:id/public` | Bezugs-Protokoll · öffentliche Projekt-Infos |
| `POST /api/pay/request` · `GET /api/pay/request/:id` | In-Game-Zahlungsanfragen (CORS-offen, optional projektgebunden) |
| `GET /api/facilitator/supported` | Unterstützte Netzwerke/Assets (x402-artig) |
| `POST /api/facilitator/nonce` | Einmal-Nonce für eine 402-Antwort ausstellen (v1.2.4) |
| `POST /api/facilitator/verify` · `/settle` | Zahlungsbeweis prüfen bzw. einmalig verbrauchen – seit v1.2.4 nur mit Nonce + Signatur des Zahlers (siehe docs/FACILITATOR.md) |

## Geräte, Wiederherstellung & Benachrichtigungen

- **Mehrere Passkeys pro Konto** (*Mehr → Deine Geräte & Passkeys*): weitere
  Geräte (zweites Handy, Tablet, Hardware-Sicherheitsschlüssel) hinzufügen,
  benennen und entfernen. Der **letzte Passkey kann nicht gelöscht werden** –
  so bleibt das Konto immer zugänglich. Damit ist der Gerätewechsel bzw. die
  Wiederherstellung abgedeckt: einfach vom neuen Gerät einen Passkey hinzufügen.
- **Push bei Zahlungseingang** (*Mehr → Sicherheit → Benachrichtigungen*): Ein
  serverseitiger Balance-Watcher pollt das Guthaben und schickt bei einem Eingang
  eine Web-Push-Nachricht an alle abonnierten Geräte des Nutzers. VAPID-Schlüssel
  werden beim ersten Start erzeugt (`data/vapid.json`) oder per Env gesetzt.

## Entwicklung

```bash
npm run dev       # Server mit Auto-Reload
npm test          # Unit-Tests (node:test): Crypto, Wallet, TOTP, Gas, Projekte, Push,
                  #   sowie iota-sign (Signatur-Parität zum SDK) und PRF-Wrapping
npm run test:e2e     # Mobile-E2E im Custodial-Modus (iPhone + Android emuliert, virtueller Passkey mit PRF)
npm run test:e2e:nc  # dasselbe im Non-Custodial-Modus (Standard in Produktion)
npm run test:e2e:club # Aussteller-Seite für Vereine (Blockchain simuliert)
npm run icons     # App-Icons neu erzeugen
```

Stack: Node.js 20+, Express, better-sqlite3, `@simplewebauthn/server`, `web-push`,
`@iota/iota-sdk` 1.13 – Frontend ist buildfrei (Vanilla-ES-Module + PWA, 16 Sprachen).

### Mobile-Kompatibilitätstests

`npm run test:e2e` startet den Server und fährt mit einem virtuellen
WebAuthn-Authenticator (User-Verification an = Face ID / Fingerabdruck) je einen
emulierten **iPhone-** und **Android-Durchlauf** (**34 Checks**, im Non-Custodial-Modus
mit `npm run test:e2e:nc` **35 Checks**). Der virtuelle Authenticator unterstützt PRF, damit
laufen auch Wallet-Anlage per PRF und der Umstieg auf Self-Custody. Geprüft werden u. a.:
Onboarding & Layout ohne Horizontal-Scroll, PWA-Manifest/Icons/iOS-Meta-Tags, Passkey-
Registrierung & -Login, **Barkeeper-Projekt-Erstellung**, **Pro-Nutzer-Gas-Limit** und
**Origin-Allowlist**, Netzwerk-Umschaltung inkl. Mainnet-Warnung, Empfangs-QR,
Sende-Flow mit Passkey, 2FA-Einrichtung + -Login (inkl. Ablehnung falscher Codes),
mehrere Geräte/Passkeys, In-Game-Zahlung (Popup **und** Redirect), **Sprachwechsel
inkl. RTL**, Rate-Limiting und Auth-Guards. Mit `SCREENSHOT_DIR=./shots` werden
Screenshots je Schritt abgelegt.

Chrome bzw. Edge wird unter Linux, Windows und macOS automatisch gesucht; sonst den Pfad
per `CHROMIUM_PATH` setzen (PowerShell: `$env:CHROMIUM_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"`).
Ist das IOTA-Netz erreichbar, endet der Sende-Check mit leerem Test-Wallet bei „Nicht genug
Guthaben“ – das ist das erwartete Ergebnis.

> Die Emulation nutzt Chromium mit iPhone-/Android-Viewport & -UserAgent. Für einen
> echten **WebKit/Safari**-Lauf `npx playwright install webkit` (Mac/Linux) und den
> Runner auf `webkit` umstellen.

## Roadmap

- [x] QR-Code für die Empfangsadresse
- [x] Netzwerk-Umschalter Testnet/Devnet/Mainnet
- [x] Optionale 2FA (TOTP)
- [x] Mehrere Passkeys pro Konto (Gerätewechsel/Backup) & Konto-Wiederherstellung
- [x] Push-Benachrichtigungen bei eingehenden Zahlungen
- [x] Redirect-Modus des SDK (mobilfreundlich, ohne Popup) + Reject-Flow
- [x] Multi-Tenant „Barkeeper"-Modell: eigene Gas Station je Projekt, Pro-Nutzer-Limit
- [x] Mehrsprachigkeit (16 Sprachen, Startsprache Englisch, RTL) + englische Doku
- [x] Geräte-Code-Kompatibilität für ältere Handys ohne Biometrie
- [ ] **Agent-Station Phase 4 (Architektur-Entwurf):** On-Chain durchgesetzte Ausgabe-Limits per Move-Objekt (`Balance` gekapselt in einem Shared Object, `SpendCap`/`AdminCap`) — ein geleakter Server-Key kann dadurch höchstens ein Epochen-Limit abschöpfen, nie das ganze Float. Siehe [docs/AGENT_STATION_ONCHAIN.md](docs/AGENT_STATION_ONCHAIN.md) und `move/agent_station/`. Noch nicht kompiliert/deployed/verdrahtet.
- [x] **v1.2.0:** Facilitator (nicht-custodial, x402-artig) – Zahlungsempfänger für Agenten, docs/FACILITATOR.md
- [x] **v1.1.1:** Race Condition beim Tageslimit behoben + Idempotency-Key bei Agent-Stations-Zahlungen
- [x] **v1.1.0:** KI-Agenten (Tokens, Policies, PWA, Agent-Station, MCP) – docs/AGENT_ARCHITECTURE.md
- [x] **v1.0.5:** Non-Custodial-Login für externe Apps per HMAC-Attestation
- [x] **v1.0.4:** Pay-Confirm mit Digest für In-Game-Freischaltung (Pack öffnen)
- [x] **v1.0.3:** Fix Pay-Request-Bestätigung nach In-Game-Zahlung (SDK checkReturn + Chain-Status)
- [x] **v1.0.2:** PRF-Gerätecheck im Login (grüner Haken / Alternativen-Hinweis)
- [x] **v1.0.1:** Rechtstexte per `ORANGE_LEGAL_*`, Haftungsausschluss für Vorlagen (docs/LEGAL.md)
- [x] **v1.0.0:** Non-Custodial als Standard; Custodial nur per `ORANGE_CUSTODIAL_MODE=1` (siehe docs/CUSTODIAL.md)
- [x] Optional non-custodial: Signieren mit WebAuthn-PRF (clientseitige Signatur) – jetzt Standard
- [x] Architektur für die **IOTA-Identity**-Integration – Altersbeschränkungen durch
      den Barkeeper, verifizierte Barkeeper, portable Cross-Game-Reputation,
      credential-beschränkter Handel: siehe
      [docs/IDENTITY_ARCHITECTURE.md](docs/IDENTITY_ARCHITECTURE.md)
      (mit deutscher Zusammenfassung)
- [x] Identity Phase 1–2 umgesetzt (Credential Vault, Policy-Engine, Alters-Gate) –
      Demo-Stufe: `did:key` + selbst ausgestelltes JWT-VC, klar als "(in Entwicklung)"
      markiert und auf Mainnet-Projekten abgelehnt; On-Chain-`did:iota`, SD-JWT/BBS+
      und echte eID-/KYC-Aussteller folgen, sobald Framework bzw. Aussteller
      veröffentlicht sind
- [x] **KI-Agenten Phase 1:** Agent-Tokens + `/api/agent/*` + MCP (Propose-only) – [docs/AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md)
- [x] **KI-Agenten Phase 2:** WebAuthn-Mint, PWA-UI, Tageslimit / Netzwerk / Projekt
- [x] **KI-Agenten Phase 3:** Agent-Station (Hot-Wallet-Float, `station_spend`)
- [x] **KI-Agenten Phase 4:** Facilitator (nicht-custodial, x402-artig: verify/settle, Merchant-Paywall-Middleware, MCP-Tool `pay_for_resource`) – [docs/FACILITATOR.md](docs/FACILITATOR.md)
- [ ] Anbindung von Spiel-NFTs (Kreaturen direkt in Orange-Bar)
