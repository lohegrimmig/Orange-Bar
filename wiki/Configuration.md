🌐 [Deutsch](Konfiguration) · **English** · [Español](Configuracion)

Everything is controlled through environment variables. Template: [.env.example](https://github.com/lohegrimmig/Orange-Bar/blob/main/.env.example) (German).

## Server and WebAuthn

| Variable | Meaning | Default |
|---|---|---|
| `PORT` | server port | `8787` |
| `ORANGE_BIND_HOST` | listen only on this address | all |
| `ORANGE_RP_ID` | WebAuthn domain without `https://` | `localhost` |
| `ORANGE_RP_NAME` | display name | `Orange-Bar` |
| `ORANGE_ORIGINS` | allowed browser origins, comma-separated | `http://localhost:<PORT>` |
| `ORANGE_TRUST_PROXY` | `0`, number of hops or IP/CIDR list | local proxies only |
| `ORANGE_HSTS` | HSTS in seconds, `0` = off | `15552000` |
| `ORANGE_SESSION_TTL` | session lifetime in seconds | `604800` (7 days) |
| `ORANGE_TX_TTL` | time for transaction confirmation in seconds | `120` |

## Wallet, network, storage

| Variable | Meaning | Default |
|---|---|---|
| `ORANGE_CUSTODIAL_MODE` | `1` = [custodial](Wallet-Modes) | off |
| `ORANGE_IOTA_NETWORK` | network for new users: `testnet`, `devnet`, `mainnet` | `testnet` |
| `ORANGE_IOTA_RPC_TESTNET`, `ORANGE_IOTA_RPC_DEVNET`, `ORANGE_IOTA_RPC_MAINNET` | your own RPC endpoints | empty |
| `ORANGE_IOTA_RPC_URL` | alternative name for the Testnet RPC | empty |
| `ORANGE_DB_PATH` | SQLite file | `data/orange-bar.db` |
| `ORANGE_MASTER_KEY` | 32-byte hex key for encryption | generated in `data/master.key` (not in production) |
| `ORANGE_MASTER_KEY_FILE` | other path for the key file | `data/master.key` |
| `ORANGE_REQUIRE_MASTER_KEY` | `1` = never generate automatically; also applies with `NODE_ENV=production` | off |

## Apps, login and embedding

| Variable | Meaning | Default |
|---|---|---|
| `ORANGE_TRUSTED_APPS` | approved apps: login, popup access, signing, mint and burn requests | `http://localhost:5173,http://localhost:4173,https://mintlylab.com` |
| `ORANGE_ILF_ENGINE_ORIGINS` | game engines, count as approved apps | empty |
| `ORANGE_MINTLY_LOGIN_SECRET` | shared login secret (v1), ≥ 32 characters, ≠ master key | empty (v1 login off) |
| `ORANGE_ILF_LOGIN_SECRET` | alternative name for the v1 secret | empty |
| `ORANGE_APP_LOGIN_SECRETS` | own secret per app (v2): `origin=secret,…` | empty |
| `ORANGE_APP_LOGIN_LEGACY` | `0` = turn off v1 | `1` |
| `ORANGE_APP_LOGIN_FRAGMENT` | apps that receive login parameters in the URL fragment | empty |
| `ORANGE_FRAME_ANCESTORS` | pages that may embed the wallet in an iframe | nobody |
| `ORANGE_SESSION_CROSS_SITE` | `1` = additional cookie for the iframe (HTTPS only) | off |

⚠️ Set `ORANGE_TRUSTED_APPS` yourself. Otherwise the default above applies, which also includes `https://mintlylab.com`.

## Barkeeper and admins

| Variable | Meaning | Default |
|---|---|---|
| `ORANGE_BARKEEPER_MODE` | who may create projects: `open`, `allowlist`, `disabled` | `open` |
| `ORANGE_BARKEEPER_ALLOWLIST` | usernames or user IDs for `allowlist` | empty |
| `ORANGE_ADMIN_USERS` | admins (user IDs recommended) | empty |

## Notifications and facilitator

| Variable | Meaning | Default |
|---|---|---|
| `ORANGE_VAPID_PUBLIC`, `ORANGE_VAPID_PRIVATE` | web push keys | generated in `data/vapid.json` |
| `ORANGE_VAPID_SUBJECT` | contact for web push | `mailto:admin@orange-bar.local` |
| `ORANGE_WATCH_INTERVAL_MS` | check interval for incoming payments | `30000` |
| `ORANGE_DISABLE_WATCHER` | `1` = watcher off | off |
| `ORANGE_FACILITATOR_DEMO_PAYTO` | activates the demo route | empty |
| `ORANGE_FACILITATOR_DEMO_AMOUNT_NANOS` | price of the demo route | `10000000` (0.01 IOTA) |

## Legal texts

They count as "configured" with name, email, street and city. Explanation: [docs/LEGAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/LEGAL.md) (German).

| Variable | Meaning |
|---|---|
| `ORANGE_LEGAL_NAME` | operator (full name or company) |
| `ORANGE_LEGAL_EMAIL` | contact email |
| `ORANGE_LEGAL_STREET`, `ORANGE_LEGAL_ZIP`, `ORANGE_LEGAL_CITY` | postal address |
| `ORANGE_LEGAL_COUNTRY` | country (default: `Deutschland`) |
| `ORANGE_LEGAL_FORM`, `ORANGE_LEGAL_REGISTER`, `ORANGE_LEGAL_REGISTER_COURT`, `ORANGE_LEGAL_VAT_ID` | legal form, register, VAT ID |
| `ORANGE_LEGAL_PHONE`, `ORANGE_LEGAL_WEBSITE` | optional |
| `ORANGE_LEGAL_RESPONSIBLE` | responsible person (default: name) |
| `ORANGE_LEGAL_DPO_EMAIL` | data protection officer |
| `ORANGE_LEGAL_SERVICE_NAME` | name of the service (default: `ORANGE_RP_NAME`) |
| `ORANGE_LEGAL_CUSTODY_NOTE` | your own note in the custodial legal notice |

## MCP client (not the server)

| Variable | Meaning | Default |
|---|---|---|
| `ORANGE_BAR_URL` | address of the wallet | `http://localhost:8787` |
| `ORANGE_BAR_AGENT_TOKEN` | agent token | empty |
