🌐 [Deutsch](Selbst-hosten) · **English** · [Español](Autoalojamiento)

## Is it worth it for you?

**Usually not.** For users and games, the hosted wallet at [wallet.mintlylab.com](https://wallet.mintlylab.com) is the simpler choice. For your game, a [project](Integrate-Your-App) there is enough.

| Hosted wallet | Your own wallet |
|---|---|
| one account for all apps there | a separate account, normally also a separate address |
| nothing to run | updates, backups, master key, legal notice and privacy policy are your responsibility |
| the operator decides rules and approved apps | you decide |
| you trust the operator and their server | you control server, data and delivered code |

Self-hosting is worth it if you

- need your own rules, e.g. who may create projects or which apps may submit transactions and messages in the popup,
- do not want to depend on someone else's server,
- want user data and brand under your own domain,
- want to test or further develop Orange-Bar ([running locally](#run-locally) is enough for that).

## Requirements

- Node.js 20 or newer
- For real users: your own domain with **HTTPS** behind a reverse proxy (e.g. nginx or Caddy)
- Disk space for the SQLite database (default: `data/orange-bar.db`)

## Run locally

```bash
git clone https://github.com/lohegrimmig/Orange-Bar.git
cd Orange-Bar
npm install
npm start
```

Open the address from the terminal (default: `http://localhost:8787`) **on the same computer**. For your phone you need HTTPS, e.g. through a tunnel (Cloudflare Tunnel, ngrok, Tailscale), and `ORANGE_RP_ID` + `ORANGE_ORIGINS` set to that domain.

## Production

Set at least:

```bash
NODE_ENV=production
ORANGE_RP_ID=wallet.deineapp.com
ORANGE_ORIGINS=https://wallet.deineapp.com
ORANGE_MASTER_KEY=<64 hex characters, e.g. openssl rand -hex 32>
ORANGE_TRUSTED_APPS=https://deineapp.com
ORANGE_BIND_HOST=127.0.0.1
```

- The variables must be in the **environment of the process** (e.g. systemd `EnvironmentFile`).
- Set `ORANGE_RP_ID` early: passkeys are bound to this domain.
- Keep the master key safe. A wrong key stops the startup.
- The proxy must append `X-Forwarded-For` (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`) and must not overwrite the app's security headers.
- Set up the legal notice and privacy policy: [Legal and Compliance](Legal-and-Compliance).
- Run through everything on Testnet first. Then tick off the [operator checklist](Security#operator-checklist).

All variables: [Configuration](Configuration).

## Admins

Nobody becomes admin automatically. Admins can hide entries in the app list.

```bash
npm run admin -- list
npm run admin -- grant <username|user-id>
npm run admin -- revoke <username|user-id>
```

## Update

Back up the database first.

```bash
cd /path/to/Orange-Bar
git pull origin main
npm ci
bash scripts/assert-repo-complete.sh
npm test                      # recommended
sudo systemctl restart orange-bar
curl -sS https://wallet.deineapp.com/api/health
```

The response should show `ok: true` and the new `version`. Installed apps load the new frontend after being fully closed and reopened.

## Automatic deploy

The workflow [.github/workflows/deploy.yml](https://github.com/lohegrimmig/Orange-Bar/blob/main/.github/workflows/deploy.yml) runs on **every push to `main`** (or manually), but needs the secrets below. If they are missing, it aborts and you deploy [by hand](#update). Flow: tests → SSH → `git reset --hard origin/main` → restart → health check, rollback on failure.

| Repo secret | Purpose |
|---|---|
| `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_PATH` | target and access |
| `DEPLOY_KNOWN_HOSTS` | host key of the server (required) |
| `DEPLOY_DB_PATH` | recommended: backup before every deploy |
| `DEPLOY_PORT`, `DEPLOY_SERVICE`, `DEPLOY_HEALTH_URL`, `DEPLOY_LOCAL_HEALTH_URL` | optional |

⚠️ Set `DEPLOY_HEALTH_URL` to your own address. Local changes on the server are lost on deploy.

Guides: [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (German; deploy secrets) · [docs/DEPLOY.de.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/DEPLOY.de.md) (German)
