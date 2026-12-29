🌐 **Deutsch** · [English](Self-Hosting) · [Español](Autoalojamiento)

## Lohnt sich das für dich?

**Meist nicht.** Für Nutzer und Spiele ist die gehostete Wallet unter [wallet.mintlylab.com](https://wallet.mintlylab.com) die einfachere Wahl. Für dein Spiel reicht dort ein [Projekt](App-einbinden).

| Gehostete Wallet | Eigene Wallet |
|---|---|
| ein Konto für alle Apps dort | eigenes Konto, normalerweise auch eigene Adresse |
| nichts zu betreiben | Updates, Backups, Master-Key, Impressum und Datenschutz liegen bei dir |
| Regeln und freigegebene Apps bestimmt der Betreiber | bestimmst du |
| du vertraust dem Betreiber und seinem Server | du kontrollierst Server, Daten und ausgelieferten Code |

Selbst hosten lohnt sich, wenn du

- eigene Regeln brauchst, etwa wer Projekte anlegen darf oder welche Apps im Popup Transaktionen und Nachrichten vorlegen dürfen,
- nicht von einem fremden Server abhängen willst,
- Nutzerdaten und Marke unter deiner eigenen Domain haben willst,
- Orange-Bar testen oder weiterentwickeln willst (dafür reicht [lokal](#lokal-starten)).

## Voraussetzungen

- Node.js 20 oder neuer
- Für echte Nutzer: eigene Domain mit **HTTPS** hinter einem Reverse-Proxy (z. B. nginx oder Caddy)
- Speicherplatz für die SQLite-Datenbank (Standard: `data/orange-bar.db`)

## Lokal starten

```bash
git clone https://github.com/lohegrimmig/Orange-Bar.git
cd Orange-Bar
npm install
npm start
```

Öffne die Adresse aus dem Terminal (Standard: `http://localhost:8787`) **auf demselben Rechner**. Fürs Handy brauchst du HTTPS, z. B. über einen Tunnel (Cloudflare Tunnel, ngrok, Tailscale), und `ORANGE_RP_ID` + `ORANGE_ORIGINS` auf diese Domain.

## Produktivbetrieb

Mindestens setzen:

```bash
NODE_ENV=production
ORANGE_RP_ID=wallet.deineapp.com
ORANGE_ORIGINS=https://wallet.deineapp.com
ORANGE_MASTER_KEY=<64 Hex-Zeichen, z. B. openssl rand -hex 32>
ORANGE_TRUSTED_APPS=https://deineapp.com
ORANGE_BIND_HOST=127.0.0.1
```

- Die Variablen müssen in der **Umgebung des Prozesses** stehen (z. B. systemd `EnvironmentFile`).
- `ORANGE_RP_ID` früh festlegen: Passkeys sind an diese Domain gebunden.
- Den Master-Key sicher aufbewahren. Ein falscher Key stoppt den Start.
- Der Proxy muss `X-Forwarded-For` anhängen (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`) und darf die Security-Header der App nicht überschreiben.
- Impressum und Datenschutz einrichten: [Recht und Compliance](Recht-und-Compliance).
- Erst auf Testnet durchspielen. Danach die [Betreiber-Checkliste](Sicherheit#betreiber-checkliste) abhaken.

Alle Variablen: [Konfiguration](Konfiguration).

## Admins

Niemand wird automatisch Admin. Admins können Einträge der App-Liste ausblenden.

```bash
npm run admin -- list
npm run admin -- grant <nutzername|user-id>
npm run admin -- revoke <nutzername|user-id>
```

## Update

Vorher die Datenbank sichern.

```bash
cd /pfad/zu/Orange-Bar
git pull origin main
npm ci
bash scripts/assert-repo-complete.sh
npm test                      # empfohlen
sudo systemctl restart orange-bar
curl -sS https://wallet.deineapp.com/api/health
```

Die Antwort soll `ok: true` und die neue `version` zeigen. Installierte Apps laden das neue Frontend nach vollständigem Schließen und Neuöffnen.

## Automatischer Deploy

Der Workflow [.github/workflows/deploy.yml](https://github.com/lohegrimmig/Orange-Bar/blob/main/.github/workflows/deploy.yml) läuft bei **jedem Push auf `main`** (oder manuell), braucht aber die Secrets unten. Fehlen sie, bricht er ab und du deployst [von Hand](#update). Ablauf: Tests → SSH → `git reset --hard origin/main` → Neustart → Health-Check, bei Fehler Rollback.

| Repo-Secret | Zweck |
|---|---|
| `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_PATH` | Ziel und Zugang |
| `DEPLOY_KNOWN_HOSTS` | Host-Key des Servers (Pflicht) |
| `DEPLOY_DB_PATH` | empfohlen: Backup vor jedem Deploy |
| `DEPLOY_PORT`, `DEPLOY_SERVICE`, `DEPLOY_HEALTH_URL`, `DEPLOY_LOCAL_HEALTH_URL` | optional |

⚠️ Setze `DEPLOY_HEALTH_URL` auf deine eigene Adresse. Lokale Änderungen auf dem Server gehen beim Deploy verloren.

Anleitungen: [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (Deploy-Secrets) · [docs/DEPLOY.de.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/DEPLOY.de.md)
