🌐 [Deutsch](Entwicklung) · **English** · [Español](Desarrollo)

Node.js 20+, Express, better-sqlite3, `@simplewebauthn/server`, `web-push`, `@iota/iota-sdk` 1.13. The frontend needs no build (vanilla ES modules, PWA). Licence: [MIT](https://github.com/lohegrimmig/Orange-Bar/blob/main/LICENSE).

## Project structure

| Folder | Contents |
|---|---|
| `server/` | backend; `routes/` API, `identity/` credentials, `lib/` app login and key rotation |
| `public/` | PWA, SDK (`sdk/`), demo (`demo/`), integration guide |
| `mcp/` | MCP server for agents |
| `move/` | Move draft of the agent station (not deployed) |
| `scripts/` | admin, key rotation, deploy helpers |
| `tests/` | unit tests, E2E in `e2e/` |
| `contrib/` | login verifier, bridge for the game wallet |
| `docs/` | detailed documentation |

## Commands

```bash
npm run dev            # server with auto-reload
npm test               # unit tests (node:test)
npm run test:e2e       # browser E2E, custodial mode
npm run test:e2e:nc    # browser E2E, non-custodial mode
npm run test:e2e:link  # E2E game linking banner
npm run icons          # regenerate app icons
```

The E2E tests emulate iPhone and Android in Chromium with a virtual passkey. Chrome or Edge are looked for, otherwise set `CHROMIUM_PATH`. With `SCREENSHOT_DIR`, screenshots are created.

## Contributing

Changes come to `main` as a pull request. Run `npm test` first. Note: a push to `main` triggers the [deploy](Self-Hosting#automatic-deploy).

## Roadmap

Open according to the [README](https://github.com/lohegrimmig/Orange-Bar/blob/main/README.md):

- Agent station with on-chain limits (draft only)
- Integration of game NFTs (creatures directly in Orange-Bar)
- Identity: `did:iota`, SD-JWT/BBS+ and real issuers ([Identity](Identity-English))
