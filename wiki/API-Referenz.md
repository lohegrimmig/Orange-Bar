🌐 **Deutsch** · [English](API-Reference) · [Español](Referencia-API)

Alle Pfade aus [server/routes](https://github.com/lohegrimmig/Orange-Bar/blob/main/server/routes/wallet.js) und [server/index.js](https://github.com/lohegrimmig/Orange-Bar/blob/main/server/index.js), Stand v1.7.2.

**Auth:** **–** offen · **Session** Login-Cookie · **Bearer** Agent-Token mit dem genannten Scope.

Von fremden Origins (CORS, ohne Cookies) erreichbar: `/api/pay`, `/api/projects`, `/api/verify`, `/api/facilitator`, `/api/agent`.

## Allgemein

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/health` | Status, Version, Modus | – |
| GET | `/api/config` | Konfiguration fürs Frontend | – |
| GET | `/api/legal` | Angaben zum Betreiber | – |
| GET | `/legal/impressum`, `/legal/datenschutz`, `/legal/agb` | Rechtsseiten | – |

## Konto

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| POST | `/api/auth/register/options`, `/api/auth/register/verify` | Registrierung | – |
| POST | `/api/auth/login/options`, `/api/auth/login/verify` | Login | – |
| POST | `/api/auth/login/2fa` | TOTP-Code beim Login | Ticket aus Login |
| GET | `/api/auth/me` | aktueller Nutzer (sonst `null`) | – |
| POST | `/api/auth/logout` | abmelden | – |
| GET | `/api/auth/credentials` | Passkeys auflisten | Session |
| POST | `/api/auth/credentials/add/options`, `…/add/verify` | Passkey hinzufügen | Session |
| POST | `/api/auth/credentials/:id/rename` | umbenennen | Session |
| DELETE | `/api/auth/credentials/:id` | entfernen | Session |
| POST | `/api/2fa/setup`, `/api/2fa/enable`, `/api/2fa/disable` | 2FA | Session |
| GET | `/api/push/vapid` | öffentlicher Push-Schlüssel | – |
| POST | `/api/push/subscribe`, `/api/push/unsubscribe` | Push-Abo | Session |

## Wallet

Alle mit Session.

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/api/wallet/summary` | Adresse und Guthaben |
| POST | `/api/wallet/network` | Netzwerk wechseln |
| GET | `/api/wallet/nfts`, `/api/wallet/activity` | NFTs, Transaktionen |
| POST | `/api/wallet/setup` | Non-Custodial-Wallet anlegen |
| POST | `/api/wallet/tx/build`, `/api/wallet/tx/submit` | bauen, signiert ausführen (Self-Custody) |
| POST | `/api/wallet/tx/inspect` | Probelauf für App-Transaktionen |
| POST | `/api/wallet/tx/prepare`, `/api/wallet/tx/confirm` | Senden mit Passkey (nur Custodial) |
| GET | `/api/wallet/custody` | Self-Custody-Status |
| POST | `/api/wallet/custody/export/options`, `…/export/verify` | Schlüssel für den Umstieg herausgeben (nur mit Server-Schlüssel) |
| POST | `/api/wallet/custody/enable` | Self-Custody aktivieren |
| POST | `/api/wallet/custody/enroll` | weiteren Passkey zum Senden freischalten (ersetzt nie einen vorhandenen Schlüssel) |

## Zahlungen und App-Login

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| POST | `/api/pay/request` | Zahlungsanfrage anlegen | – (Origin-Liste des Projekts) |
| GET | `/api/pay/request/:id` | Status | – |
| POST | `/api/pay/request/:id/reject` | ablehnen | Session |
| GET | `/api/app-login/info` | Daten für die Bestätigungsseite | – |
| POST | `/api/app-login/token` | Login-Code einlösen | Projekt-ID + Secret + Code |
| POST | `/api/auth/external/login/prepare`, `…/confirm` | Login bei externen Apps | Session |
| POST | `/api/ilf/shop-link/complete`, `/api/ilf/market/payload` | Anbindung Spiel-Wallet | Session |

## Projekte (Barkeeper)

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/projects/:id/public` | öffentliche Projektdaten | – |
| POST | `/api/projects/claim-gas` | Gas zu einer Zahlungsanfrage holen | Session |
| GET, POST | `/api/projects` | eigene Projekte auflisten, anlegen | Session |
| PATCH, DELETE | `/api/projects/:id` | ändern, löschen | Session (Eigentümer) |
| GET | `/api/projects/:id/balance`, `/api/projects/:id/grants` | Stations-Guthaben, Gas-Protokoll | Session (Eigentümer) |
| POST | `/api/projects/:id/secret` | neues Secret | Session (Eigentümer) |
| GET, POST, DELETE | `/api/projects/:id/listing` | Eintrag in der App-Liste | Session (Eigentümer) |
| GET | `/api/directory` | App-Liste | – |
| POST | `/api/directory/:id/report` | melden | Session |
| POST | `/api/directory/:id/hide` | ausblenden / zeigen | Admin |

## Agenten

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| POST | `/api/agent/tokens/prepare`, `…/confirm` | Token mit Passkey erstellen | Session |
| POST | `/api/agent/tokens` | antwortet nur mit `passkey-required` | Session |
| GET | `/api/agent/tokens` | Tokens auflisten | Session |
| DELETE | `/api/agent/tokens/:id` | widerrufen | Session |
| POST | `/api/agent/stations/prepare`, `…/confirm` | Station mit Passkey erstellen | Session |
| GET | `/api/agent/stations` | eigene Stationen | Session |
| PATCH, DELETE | `/api/agent/stations/:id` | ändern, löschen | Session |
| GET | `/api/agent/stations/:id/payments` | Zahlungen der Station | Session |
| GET | `/api/agent/wallet/summary` | Guthaben | Bearer `read` |
| POST | `/api/agent/pay/request` | Zahlung vorschlagen | Bearer `pay_request` |
| GET | `/api/agent/pay/request/:id` | Status | Bearer `read` oder `pay_request` |
| GET | `/api/agent/stations/list` | Stationen für den Agenten | Bearer `read` oder `station_spend` |
| POST | `/api/agent/station/pay` | aus der Station zahlen | Bearer `station_spend` |

## Identity und Verifizierung

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| POST | `/api/verify/request` | Verifizierungsanfrage anlegen | – (Projekt, Origin) |
| GET | `/api/verify/request/:id` | Status | – |
| POST | `/api/verify/request/:id/reject` | ablehnen | Session |
| GET | `/api/identity/me` | DID, Nachweise, Freigaben | Session |
| POST | `/api/identity/demo-issue` | Demo-Nachweis erstellen | Session |
| DELETE | `/api/identity/credentials/:id` | Nachweis löschen | Session |
| GET | `/api/identity/status/:projectId` | Anforderung erfüllt? | Session |
| POST | `/api/identity/present/options`, `…/present/confirm` | mit Passkey vorlegen | Session |
| POST | `/api/identity/share/:verifyRequestId` | bereits Verifiziertes teilen | Session |

## Facilitator

| Methode | Pfad | Zweck | Auth |
|---|---|---|---|
| GET | `/api/facilitator/supported` | Netzwerke und Assets | – |
| POST | `/api/facilitator/nonce` | Einmal-Nonce | – |
| POST | `/api/facilitator/verify` | Zahlung prüfen | – |
| POST | `/api/facilitator/settle` | prüfen und verbrauchen | – |
| GET | `/api/facilitator/demo/resource` | Demo (nur wenn konfiguriert) | Zahlungsbeleg |
