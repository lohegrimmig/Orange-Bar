🌐 [Deutsch](API-Referenz) · **English** · [Español](Referencia-API)

All paths from [server/routes](https://github.com/lohegrimmig/Orange-Bar/blob/main/server/routes/wallet.js) and [server/index.js](https://github.com/lohegrimmig/Orange-Bar/blob/main/server/index.js), as of v1.7.2.

**Auth:** **–** open · **Session** login cookie · **Bearer** agent token with the named scope.

Reachable from other origins (CORS, without cookies): `/api/pay`, `/api/projects`, `/api/verify`, `/api/facilitator`, `/api/agent`.

## General

| Method | Path | Purpose | Auth |
|---|---|---|---|
| GET | `/api/health` | status, version, mode | – |
| GET | `/api/config` | configuration for the frontend | – |
| GET | `/api/legal` | operator details | – |
| GET | `/legal/impressum`, `/legal/datenschutz`, `/legal/agb` | legal pages | – |

## Account

| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/api/auth/register/options`, `/api/auth/register/verify` | registration | – |
| POST | `/api/auth/login/options`, `/api/auth/login/verify` | login | – |
| POST | `/api/auth/login/2fa` | TOTP code at login | ticket from login |
| GET | `/api/auth/me` | current user (otherwise `null`) | – |
| POST | `/api/auth/logout` | sign out | – |
| GET | `/api/auth/credentials` | list passkeys | Session |
| POST | `/api/auth/credentials/add/options`, `…/add/verify` | add passkey | Session |
| POST | `/api/auth/credentials/:id/rename` | rename | Session |
| DELETE | `/api/auth/credentials/:id` | remove | Session |
| POST | `/api/2fa/setup`, `/api/2fa/enable`, `/api/2fa/disable` | 2FA | Session |
| GET | `/api/push/vapid` | public push key | – |
| POST | `/api/push/subscribe`, `/api/push/unsubscribe` | push subscription | Session |

## Wallet

All require a session.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/wallet/summary` | address and balance |
| POST | `/api/wallet/network` | switch network |
| GET | `/api/wallet/nfts`, `/api/wallet/activity` | NFTs, transactions |
| POST | `/api/wallet/setup` | create non-custodial wallet |
| POST | `/api/wallet/tx/build`, `/api/wallet/tx/submit` | build, execute signed (self-custody) |
| POST | `/api/wallet/tx/inspect` | dry run for app transactions |
| POST | `/api/wallet/tx/prepare`, `/api/wallet/tx/confirm` | send with passkey (custodial only) |
| GET | `/api/wallet/custody` | self-custody status |
| POST | `/api/wallet/custody/export/options`, `…/export/verify` | hand out key for the switch (only with a server key) |
| POST | `/api/wallet/custody/enable` | enable self-custody |
| POST | `/api/wallet/custody/enroll` | enable another passkey for sending (never replaces an existing key) |

## Payments and app login

| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/api/pay/request` | create payment request | – (project's origin list) |
| GET | `/api/pay/request/:id` | Status | – |
| POST | `/api/pay/request/:id/reject` | reject | Session |
| GET | `/api/app-login/info` | data for the confirmation page | – |
| POST | `/api/app-login/token` | redeem login code | Project ID + secret + code |
| POST | `/api/auth/external/login/prepare`, `…/confirm` | login to external apps | Session |
| POST | `/api/ilf/shop-link/complete`, `/api/ilf/market/payload` | game wallet integration | Session |

## Projects (Barkeeper)

| Method | Path | Purpose | Auth |
|---|---|---|---|
| GET | `/api/projects/:id/public` | public project data | – |
| POST | `/api/projects/claim-gas` | get gas for a payment request | Session |
| GET, POST | `/api/projects` | list and create your own projects | Session |
| PATCH, DELETE | `/api/projects/:id` | change, delete | Session (owner) |
| GET | `/api/projects/:id/balance`, `/api/projects/:id/grants` | station balance, gas log | Session (owner) |
| POST | `/api/projects/:id/secret` | new secret | Session (owner) |
| GET, POST, DELETE | `/api/projects/:id/listing` | entry in the app list | Session (owner) |
| GET | `/api/directory` | app list | – |
| POST | `/api/directory/:id/report` | report | Session |
| POST | `/api/directory/:id/hide` | hide / show | Admin |

## Agents

| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/api/agent/tokens/prepare`, `…/confirm` | create token with passkey | Session |
| POST | `/api/agent/tokens` | only replies with `passkey-required` | Session |
| GET | `/api/agent/tokens` | list tokens | Session |
| DELETE | `/api/agent/tokens/:id` | revoke | Session |
| POST | `/api/agent/stations/prepare`, `…/confirm` | create station with passkey | Session |
| GET | `/api/agent/stations` | your own stations | Session |
| PATCH, DELETE | `/api/agent/stations/:id` | change, delete | Session |
| GET | `/api/agent/stations/:id/payments` | the station's payments | Session |
| GET | `/api/agent/wallet/summary` | balance | Bearer `read` |
| POST | `/api/agent/pay/request` | propose payment | Bearer `pay_request` |
| GET | `/api/agent/pay/request/:id` | Status | Bearer `read` or `pay_request` |
| GET | `/api/agent/stations/list` | stations for the agent | Bearer `read` or `station_spend` |
| POST | `/api/agent/station/pay` | pay from the station | Bearer `station_spend` |

## Identity and verification

| Method | Path | Purpose | Auth |
|---|---|---|---|
| POST | `/api/verify/request` | create verification request | – (project, origin) |
| GET | `/api/verify/request/:id` | Status | – |
| POST | `/api/verify/request/:id/reject` | reject | Session |
| GET | `/api/identity/me` | DID, credentials, shares | Session |
| POST | `/api/identity/demo-issue` | create demo credential | Session |
| DELETE | `/api/identity/credentials/:id` | delete credential | Session |
| GET | `/api/identity/status/:projectId` | requirement met? | Session |
| POST | `/api/identity/present/options`, `…/present/confirm` | present with passkey | Session |
| POST | `/api/identity/share/:verifyRequestId` | share already verified | Session |

## Facilitator

| Method | Path | Purpose | Auth |
|---|---|---|---|
| GET | `/api/facilitator/supported` | networks and assets | – |
| POST | `/api/facilitator/nonce` | one-time nonce | – |
| POST | `/api/facilitator/verify` | check payment | – |
| POST | `/api/facilitator/settle` | check and consume | – |
| GET | `/api/facilitator/demo/resource` | demo (only if configured) | payment receipt |
