🌐 [Deutsch](Konfiguration) · [English](Configuration) · **Español**

Todo se controla con variables de entorno. Plantilla: [.env.example](https://github.com/lohegrimmig/Orange-Bar/blob/main/.env.example).

## Servidor y WebAuthn

| Variable | Significado | Estándar |
|---|---|---|
| `PORT` | puerto del servidor | `8787` |
| `ORANGE_BIND_HOST` | escuchar solo en esta dirección | todas |
| `ORANGE_RP_ID` | dominio WebAuthn sin `https://` | `localhost` |
| `ORANGE_RP_NAME` | nombre visible | `Orange-Bar` |
| `ORANGE_ORIGINS` | orígenes de navegador permitidos, separados por comas | `http://localhost:<PORT>` |
| `ORANGE_TRUST_PROXY` | `0`, número de saltos o lista de IP/CIDR | solo proxies locales |
| `ORANGE_HSTS` | HSTS en segundos, `0` = desactivado | `15552000` |
| `ORANGE_SESSION_TTL` | duración de la sesión en segundos | `604800` (7 días) |
| `ORANGE_TX_TTL` | tiempo para confirmar la transacción en segundos | `120` |

## Wallet, red y almacenamiento

| Variable | Significado | Estándar |
|---|---|---|
| `ORANGE_CUSTODIAL_MODE` | `1` = [Custodial](Modos-de-Wallet) | desactivado |
| `ORANGE_IOTA_NETWORK` | red para usuarios nuevos: `testnet`, `devnet`, `mainnet` | `testnet` |
| `ORANGE_IOTA_RPC_TESTNET`, `ORANGE_IOTA_RPC_DEVNET`, `ORANGE_IOTA_RPC_MAINNET` | endpoints RPC propios | vacío |
| `ORANGE_IOTA_RPC_URL` | nombre alternativo para el RPC de Testnet | vacío |
| `ORANGE_DB_PATH` | archivo SQLite | `data/orange-bar.db` |
| `ORANGE_MASTER_KEY` | clave hex de 32 bytes para el cifrado | se genera en `data/master.key` (no en producción) |
| `ORANGE_MASTER_KEY_FILE` | otra ruta para el archivo de clave | `data/master.key` |
| `ORANGE_REQUIRE_MASTER_KEY` | `1` = no generarla nunca automáticamente; también se aplica con `NODE_ENV=production` | desactivado |

## Apps, inicio de sesión e incrustación

| Variable | Significado | Estándar |
|---|---|---|
| `ORANGE_TRUSTED_APPS` | apps autorizadas: inicio de sesión, acceso por popup, solicitudes de firma, mint y burn | `http://localhost:5173,http://localhost:4173,https://mintlylab.com` |
| `ORANGE_ILF_ENGINE_ORIGINS` | motores de juego, cuentan como apps autorizadas | vacío |
| `ORANGE_MINTLY_LOGIN_SECRET` | secret de inicio de sesión compartido (v1), ≥ 32 caracteres, ≠ clave maestra | vacío (inicio de sesión v1 desactivado) |
| `ORANGE_ILF_LOGIN_SECRET` | nombre alternativo para el secret v1 | vacío |
| `ORANGE_APP_LOGIN_SECRETS` | secret propio por app (v2): `origin=secret,…` | vacío |
| `ORANGE_APP_LOGIN_LEGACY` | `0` = desactivar v1 | `1` |
| `ORANGE_APP_LOGIN_FRAGMENT` | apps que reciben los parámetros de inicio de sesión en el fragmento de la URL | vacío |
| `ORANGE_FRAME_ANCESTORS` | páginas que pueden incrustar la wallet en un iframe | nadie |
| `ORANGE_SESSION_CROSS_SITE` | `1` = cookie adicional para el iframe (solo HTTPS) | desactivado |

⚠️ Define tú `ORANGE_TRUSTED_APPS`. Si no, se aplica el estándar de arriba, que incluye también `https://mintlylab.com`.

## Barkeeper y administradores

| Variable | Significado | Estándar |
|---|---|---|
| `ORANGE_BARKEEPER_MODE` | quién puede crear proyectos: `open`, `allowlist`, `disabled` | `open` |
| `ORANGE_BARKEEPER_ALLOWLIST` | nombres de usuario o IDs de usuario con `allowlist` | vacío |
| `ORANGE_ADMIN_USERS` | administradores (se recomiendan IDs de usuario) | vacío |

## Notificaciones y Facilitator

| Variable | Significado | Estándar |
|---|---|---|
| `ORANGE_VAPID_PUBLIC`, `ORANGE_VAPID_PRIVATE` | claves de Web Push | se generan en `data/vapid.json` |
| `ORANGE_VAPID_SUBJECT` | contacto para Web Push | `mailto:admin@orange-bar.local` |
| `ORANGE_WATCH_INTERVAL_MS` | intervalo de comprobación de pagos entrantes | `30000` |
| `ORANGE_DISABLE_WATCHER` | `1` = observador desactivado | desactivado |
| `ORANGE_FACILITATOR_DEMO_PAYTO` | activa la ruta de demo | vacío |
| `ORANGE_FACILITATOR_DEMO_AMOUNT_NANOS` | precio de la ruta de demo | `10000000` (0,01 IOTA) |

## Textos legales

Se consideran «configurados» con nombre, correo, calle y localidad. Explicación: [docs/LEGAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/LEGAL.md) (en alemán).

| Variable | Significado |
|---|---|
| `ORANGE_LEGAL_NAME` | operador (nombre completo o empresa) |
| `ORANGE_LEGAL_EMAIL` | correo de contacto |
| `ORANGE_LEGAL_STREET`, `ORANGE_LEGAL_ZIP`, `ORANGE_LEGAL_CITY` | dirección postal |
| `ORANGE_LEGAL_COUNTRY` | país (estándar: `Deutschland`) |
| `ORANGE_LEGAL_FORM`, `ORANGE_LEGAL_REGISTER`, `ORANGE_LEGAL_REGISTER_COURT`, `ORANGE_LEGAL_VAT_ID` | forma jurídica, registro, número de IVA |
| `ORANGE_LEGAL_PHONE`, `ORANGE_LEGAL_WEBSITE` | opcional |
| `ORANGE_LEGAL_RESPONSIBLE` | persona responsable (estándar: el nombre) |
| `ORANGE_LEGAL_DPO_EMAIL` | delegado de protección de datos |
| `ORANGE_LEGAL_SERVICE_NAME` | nombre del servicio (estándar: `ORANGE_RP_NAME`) |
| `ORANGE_LEGAL_CUSTODY_NOTE` | aviso propio en el aviso legal Custodial |

## Cliente MCP (no el servidor)

| Variable | Significado | Estándar |
|---|---|---|
| `ORANGE_BAR_URL` | dirección de la wallet | `http://localhost:8787` |
| `ORANGE_BAR_AGENT_TOKEN` | token de agente | vacío |
