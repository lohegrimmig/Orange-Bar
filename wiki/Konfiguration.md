🌐 **Deutsch** · [English](Configuration) · [Español](Configuracion)

Alles läuft über Umgebungsvariablen. Vorlage: [.env.example](https://github.com/lohegrimmig/Orange-Bar/blob/main/.env.example).

## Server und WebAuthn

| Variable | Bedeutung | Standard |
|---|---|---|
| `PORT` | Server-Port | `8787` |
| `ORANGE_BIND_HOST` | nur auf dieser Adresse lauschen | alle |
| `ORANGE_RP_ID` | WebAuthn-Domain ohne `https://` | `localhost` |
| `ORANGE_RP_NAME` | Anzeigename | `Orange-Bar` |
| `ORANGE_ORIGINS` | erlaubte Browser-Origins, kommagetrennt | `http://localhost:<PORT>` |
| `ORANGE_TRUST_PROXY` | `0`, Anzahl Hops oder IP/CIDR-Liste | nur lokale Proxys |
| `ORANGE_HSTS` | HSTS in Sekunden, `0` = aus | `15552000` |
| `ORANGE_SESSION_TTL` | Sitzungsdauer in Sekunden | `604800` (7 Tage) |
| `ORANGE_TX_TTL` | Zeit für die Transaktions-Bestätigung in Sekunden | `120` |

## Wallet, Netzwerk, Speicher

| Variable | Bedeutung | Standard |
|---|---|---|
| `ORANGE_CUSTODIAL_MODE` | `1` = [Custodial](Wallet-Modi) | aus |
| `ORANGE_IOTA_NETWORK` | Netzwerk für neue Nutzer: `testnet`, `devnet`, `mainnet` | `testnet` |
| `ORANGE_IOTA_RPC_TESTNET`, `ORANGE_IOTA_RPC_DEVNET`, `ORANGE_IOTA_RPC_MAINNET` | eigene RPC-Endpunkte | leer |
| `ORANGE_IOTA_RPC_URL` | Ersatzname für den Testnet-RPC | leer |
| `ORANGE_DB_PATH` | SQLite-Datei | `data/orange-bar.db` |
| `ORANGE_MASTER_KEY` | 32-Byte-Hex-Schlüssel für die Verschlüsselung | wird in `data/master.key` erzeugt (nicht in Produktion) |
| `ORANGE_MASTER_KEY_FILE` | anderer Pfad für die Key-Datei | `data/master.key` |
| `ORANGE_REQUIRE_MASTER_KEY` | `1` = nie automatisch erzeugen; gilt auch bei `NODE_ENV=production` | aus |

## Apps, Login und Einbettung

| Variable | Bedeutung | Standard |
|---|---|---|
| `ORANGE_TRUSTED_APPS` | freigegebene Apps: Login, Popup-Zugang, Signatur-, Mint- und Burn-Anfragen | `http://localhost:5173,http://localhost:4173,https://mintlylab.com` |
| `ORANGE_ILF_ENGINE_ORIGINS` | Spiel-Engines, zählen zu den freigegebenen Apps | leer |
| `ORANGE_MINTLY_LOGIN_SECRET` | gemeinsames Login-Secret (v1), ≥ 32 Zeichen, ≠ Master-Key | leer (v1-Login aus) |
| `ORANGE_ILF_LOGIN_SECRET` | Ersatzname für das v1-Secret | leer |
| `ORANGE_APP_LOGIN_SECRETS` | eigenes Secret je App (v2): `origin=secret,…` | leer |
| `ORANGE_APP_LOGIN_LEGACY` | `0` = v1 abschalten | `1` |
| `ORANGE_APP_LOGIN_FRAGMENT` | Apps, die Login-Parameter im URL-Fragment bekommen | leer |
| `ORANGE_FRAME_ANCESTORS` | Seiten, die die Wallet per iframe einbetten dürfen | niemand |
| `ORANGE_SESSION_CROSS_SITE` | `1` = zusätzliches Cookie fürs iframe (nur HTTPS) | aus |

⚠️ Setze `ORANGE_TRUSTED_APPS` selbst. Sonst gilt der Standard oben, der auch `https://mintlylab.com` enthält.

## Barkeeper und Admins

| Variable | Bedeutung | Standard |
|---|---|---|
| `ORANGE_BARKEEPER_MODE` | wer Projekte anlegen darf: `open`, `allowlist`, `disabled` | `open` |
| `ORANGE_BARKEEPER_ALLOWLIST` | Nutzernamen oder User-IDs bei `allowlist` | leer |
| `ORANGE_ADMIN_USERS` | Admins (User-IDs empfohlen) | leer |

## Benachrichtigungen und Facilitator

| Variable | Bedeutung | Standard |
|---|---|---|
| `ORANGE_VAPID_PUBLIC`, `ORANGE_VAPID_PRIVATE` | Web-Push-Schlüssel | werden in `data/vapid.json` erzeugt |
| `ORANGE_VAPID_SUBJECT` | Kontakt für Web-Push | `mailto:admin@orange-bar.local` |
| `ORANGE_WATCH_INTERVAL_MS` | Prüfintervall für Zahlungseingänge | `30000` |
| `ORANGE_DISABLE_WATCHER` | `1` = Beobachter aus | aus |
| `ORANGE_FACILITATOR_DEMO_PAYTO` | aktiviert die Demo-Route | leer |
| `ORANGE_FACILITATOR_DEMO_AMOUNT_NANOS` | Preis der Demo-Route | `10000000` (0,01 IOTA) |

## Rechtstexte

„Konfiguriert“ sind sie mit Name, E-Mail, Straße und Ort. Erklärung: [docs/LEGAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/LEGAL.md).

| Variable | Bedeutung |
|---|---|
| `ORANGE_LEGAL_NAME` | Betreiber (voller Name oder Firma) |
| `ORANGE_LEGAL_EMAIL` | Kontakt-E-Mail |
| `ORANGE_LEGAL_STREET`, `ORANGE_LEGAL_ZIP`, `ORANGE_LEGAL_CITY` | Anschrift |
| `ORANGE_LEGAL_COUNTRY` | Land (Standard: `Deutschland`) |
| `ORANGE_LEGAL_FORM`, `ORANGE_LEGAL_REGISTER`, `ORANGE_LEGAL_REGISTER_COURT`, `ORANGE_LEGAL_VAT_ID` | Rechtsform, Register, USt-IdNr. |
| `ORANGE_LEGAL_PHONE`, `ORANGE_LEGAL_WEBSITE` | optional |
| `ORANGE_LEGAL_RESPONSIBLE` | verantwortliche Person (Standard: Name) |
| `ORANGE_LEGAL_DPO_EMAIL` | Datenschutzbeauftragte Stelle |
| `ORANGE_LEGAL_SERVICE_NAME` | Name des Dienstes (Standard: `ORANGE_RP_NAME`) |
| `ORANGE_LEGAL_CUSTODY_NOTE` | eigener Hinweis im Custodial-Impressum |

## MCP-Client (nicht der Server)

| Variable | Bedeutung | Standard |
|---|---|---|
| `ORANGE_BAR_URL` | Adresse der Wallet | `http://localhost:8787` |
| `ORANGE_BAR_AGENT_TOKEN` | Agent-Token | leer |
