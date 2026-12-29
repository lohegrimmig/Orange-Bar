🌐 **Deutsch** · [English](Development) · [Español](Desarrollo)

Node.js 20+, Express, better-sqlite3, `@simplewebauthn/server`, `web-push`, `@iota/iota-sdk` 1.13. Das Frontend braucht keinen Build (Vanilla-ES-Module, PWA). Lizenz: [MIT](https://github.com/lohegrimmig/Orange-Bar/blob/main/LICENSE).

## Projektstruktur

| Ordner | Inhalt |
|---|---|
| `server/` | Backend; `routes/` API, `identity/` Nachweise, `lib/` App-Login und Key-Rotation |
| `public/` | PWA, SDK (`sdk/`), Demo (`demo/`), Einbinde-Anleitung |
| `mcp/` | MCP-Server für Agenten |
| `move/` | Move-Entwurf Agent-Station (nicht deployed) |
| `scripts/` | Admin, Key-Rotation, Deploy-Helfer |
| `tests/` | Unit-Tests, E2E in `e2e/` |
| `contrib/` | Login-Verifier, Brücke für die Spiel-Wallet |
| `docs/` | ausführliche Dokumentation |

## Befehle

```bash
npm run dev            # Server mit Auto-Reload
npm test               # Unit-Tests (node:test)
npm run test:e2e       # Browser-E2E, Custodial-Modus
npm run test:e2e:nc    # Browser-E2E, Non-Custodial-Modus
npm run test:e2e:link  # E2E Spiel-Verknüpfungs-Banner
npm run icons          # App-Icons neu erzeugen
```

Die E2E-Tests emulieren iPhone und Android in Chromium mit virtuellem Passkey. Chrome oder Edge werden gesucht, sonst `CHROMIUM_PATH` setzen. Mit `SCREENSHOT_DIR` entstehen Screenshots.

## Beitrag

Änderungen kommen als Pull Request nach `main`. Vorher `npm test` laufen lassen. Beachte: Ein Push auf `main` löst den [Deploy](Selbst-hosten#automatischer-deploy) aus.

## Roadmap

Offen laut [README](https://github.com/lohegrimmig/Orange-Bar/blob/main/README.de.md):

- Agent-Station mit On-Chain-Limits (nur Entwurf)
- Anbindung von Spiel-NFTs (Kreaturen direkt in Orange-Bar)
- Identity: `did:iota`, SD-JWT/BBS+ und echte Aussteller ([Identity](Identity))
