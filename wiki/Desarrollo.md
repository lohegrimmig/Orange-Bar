🌐 [Deutsch](Entwicklung) · [English](Development) · **Español**

Node.js 20+, Express, better-sqlite3, `@simplewebauthn/server`, `web-push`, `@iota/iota-sdk` 1.13. El frontend no necesita build (módulos ES vanilla, PWA). Licencia: [MIT](https://github.com/lohegrimmig/Orange-Bar/blob/main/LICENSE).

## Estructura del proyecto

| Carpeta | Contenido |
|---|---|
| `server/` | backend; `routes/` API, `identity/` credenciales, `lib/` inicio de sesión en apps y rotación de claves |
| `public/` | PWA, SDK (`sdk/`), demo (`demo/`), guía de integración |
| `mcp/` | servidor MCP para agentes |
| `move/` | borrador Move de la estación de agente (no desplegado) |
| `scripts/` | administración, rotación de claves, ayudas de despliegue |
| `tests/` | tests unitarios, E2E en `e2e/` |
| `contrib/` | verificador de inicio de sesión, puente para la wallet del juego |
| `docs/` | documentación detallada |

## Comandos

```bash
npm run dev            # servidor con recarga automática
npm test               # tests unitarios (node:test)
npm run test:e2e       # E2E en navegador, modo Custodial
npm run test:e2e:nc    # E2E en navegador, modo Non-Custodial
npm run test:e2e:link  # E2E del banner de vinculación del juego
npm run icons          # volver a generar los iconos de la app
```

Los tests E2E emulan iPhone y Android en Chromium con una passkey virtual. Buscan Chrome o Edge; si no, define `CHROMIUM_PATH`. Con `SCREENSHOT_DIR` se generan capturas de pantalla.

## Contribuir

Los cambios llegan a `main` mediante pull request. Ejecuta antes `npm test`. Ten en cuenta que un push a `main` desencadena el [despliegue](Autoalojamiento#despliegue-automático).

## Roadmap

Pendiente según el [README](https://github.com/lohegrimmig/Orange-Bar/blob/main/README.md) (en inglés):

- Estación de agente con límites on-chain (solo borrador)
- Conexión de NFT de juegos (criaturas directamente en Orange-Bar)
- Identity: `did:iota`, SD-JWT/BBS+ y emisores reales ([Identity](Identity-Espanol))
