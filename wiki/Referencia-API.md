🌐 [Deutsch](API-Referenz) · [English](API-Reference) · **Español**

Todas las rutas de [server/routes](https://github.com/lohegrimmig/Orange-Bar/blob/main/server/routes/wallet.js) y [server/index.js](https://github.com/lohegrimmig/Orange-Bar/blob/main/server/index.js), versión v1.7.3.

**Auth:** **–** abierto · **Session** cookie de inicio de sesión · **Bearer** token de agente con el scope indicado.

Accesibles desde orígenes externos (CORS, sin cookies): `/api/pay`, `/api/projects`, `/api/verify`, `/api/facilitator`, `/api/agent`.

## General

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| GET | `/api/health` | estado, versión, modo | – |
| GET | `/api/config` | configuración para el frontend | – |
| GET | `/api/legal` | datos del operador | – |
| GET | `/legal/impressum`, `/legal/datenschutz`, `/legal/agb` | páginas legales | – |

## Cuenta

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| POST | `/api/auth/register/options`, `/api/auth/register/verify` | registro | – |
| POST | `/api/auth/login/options`, `/api/auth/login/verify` | inicio de sesión | – |
| POST | `/api/auth/login/2fa` | código TOTP al iniciar sesión | ticket del inicio de sesión |
| GET | `/api/auth/me` | usuario actual (si no, `null`) | – |
| POST | `/api/auth/logout` | cerrar sesión | – |
| GET | `/api/auth/credentials` | listar passkeys | Session |
| POST | `/api/auth/credentials/add/options`, `…/add/verify` | añadir passkey | Session |
| POST | `/api/auth/credentials/:id/rename` | renombrar | Session |
| DELETE | `/api/auth/credentials/:id` | eliminar | Session |
| POST | `/api/2fa/setup`, `/api/2fa/enable`, `/api/2fa/disable` | 2FA | Session |
| GET | `/api/push/vapid` | clave pública de push | – |
| POST | `/api/push/subscribe`, `/api/push/unsubscribe` | suscripción push | Session |

## Wallet

Todas con Session.

| Método | Ruta | Finalidad |
|---|---|---|
| GET | `/api/wallet/summary` | dirección y saldo |
| POST | `/api/wallet/network` | cambiar de red |
| GET | `/api/wallet/nfts`, `/api/wallet/activity` | NFT, transacciones |
| POST | `/api/wallet/setup` | crear wallet Non-Custodial |
| POST | `/api/wallet/tx/build`, `/api/wallet/tx/submit` | construir, ejecutar firmada (self-custody) |
| POST | `/api/wallet/tx/inspect` | simulación para transacciones de apps |
| POST | `/api/wallet/tx/prepare`, `/api/wallet/tx/confirm` | enviar con passkey (solo Custodial) |
| GET | `/api/wallet/custody` | estado de self-custody |
| POST | `/api/wallet/custody/export/options`, `…/export/verify` | entregar la clave para el cambio (solo con clave en el servidor) |
| POST | `/api/wallet/custody/enable` | activar self-custody |
| POST | `/api/wallet/custody/enroll` | habilitar otra passkey para enviar (nunca sustituye una clave existente) |

## Pagos e inicio de sesión en apps

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| POST | `/api/pay/request` | crear solicitud de pago | – (lista de orígenes del proyecto) |
| GET | `/api/pay/request/:id` | estado | – |
| POST | `/api/pay/request/:id/reject` | rechazar | Session |
| GET | `/api/app-login/info` | datos para la página de confirmación | – |
| POST | `/api/app-login/token` | canjear el código de inicio de sesión | ID del proyecto + secret + código |
| POST | `/api/auth/external/login/prepare`, `…/confirm` | inicio de sesión en apps externas | Session |
| POST | `/api/ilf/shop-link/complete`, `/api/ilf/market/payload` | conexión con la wallet del juego | Session |

## Proyectos (Barkeeper)

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| GET | `/api/projects/:id/public` | datos públicos del proyecto | – |
| POST | `/api/projects/claim-gas` | obtener gas para una solicitud de pago | Session |
| GET, POST | `/api/projects` | listar y crear proyectos propios | Session |
| PATCH, DELETE | `/api/projects/:id` | modificar, borrar | Session (propietario) |
| GET | `/api/projects/:id/balance`, `/api/projects/:id/grants` | saldo de la estación, registro de gas | Session (propietario) |
| POST | `/api/projects/:id/secret` | nuevo secret | Session (propietario) |
| GET, POST, DELETE | `/api/projects/:id/listing` | entrada en la lista de apps | Session (propietario) |
| GET | `/api/directory` | lista de apps | – |
| POST | `/api/directory/:id/report` | denunciar | Session |
| POST | `/api/directory/:id/hide` | ocultar / mostrar | Admin |

## Agentes

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| POST | `/api/agent/tokens/prepare`, `…/confirm` | crear token con passkey | Session |
| POST | `/api/agent/tokens` | solo responde con `passkey-required` | Session |
| GET | `/api/agent/tokens` | listar tokens | Session |
| DELETE | `/api/agent/tokens/:id` | revocar | Session |
| POST | `/api/agent/stations/prepare`, `…/confirm` | crear estación con passkey | Session |
| GET | `/api/agent/stations` | estaciones propias | Session |
| PATCH, DELETE | `/api/agent/stations/:id` | modificar, borrar | Session |
| GET | `/api/agent/stations/:id/payments` | pagos de la estación | Session |
| GET | `/api/agent/wallet/summary` | saldo | Bearer `read` |
| POST | `/api/agent/pay/request` | proponer un pago | Bearer `pay_request` |
| GET | `/api/agent/pay/request/:id` | estado | Bearer `read` o `pay_request` |
| GET | `/api/agent/stations/list` | estaciones para el agente | Bearer `read` o `station_spend` |
| POST | `/api/agent/station/pay` | pagar desde la estación | Bearer `station_spend` |

## Identity y verificación

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| POST | `/api/verify/request` | crear solicitud de verificación | – (proyecto, origen) |
| GET | `/api/verify/request/:id` | estado | – |
| POST | `/api/verify/request/:id/reject` | rechazar | Session |
| GET | `/api/identity/me` | DID, credenciales, autorizaciones | Session |
| POST | `/api/identity/demo-issue` | crear credencial de demo | Session |
| DELETE | `/api/identity/credentials/:id` | borrar credencial | Session |
| GET | `/api/identity/status/:projectId` | ¿requisito cumplido? | Session |
| POST | `/api/identity/present/options`, `…/present/confirm` | presentar con passkey | Session |
| POST | `/api/identity/share/:verifyRequestId` | compartir lo ya verificado | Session |

## Facilitator

| Método | Ruta | Finalidad | Auth |
|---|---|---|---|
| GET | `/api/facilitator/supported` | redes y assets | – |
| POST | `/api/facilitator/nonce` | nonce de un solo uso | – |
| POST | `/api/facilitator/verify` | comprobar pago | – |
| POST | `/api/facilitator/settle` | comprobar y consumir | – |
| GET | `/api/facilitator/demo/resource` | demo (solo si está configurada) | justificante de pago |
