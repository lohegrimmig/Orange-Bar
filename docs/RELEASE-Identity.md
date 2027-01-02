# Release-Checkliste: Identity v1.8.0

Orange-Bar **1.8.0** ergänzt IOTA-Identity (`did:iota`), walt.id **OID4VCI/OID4VP** (jwt_vc_json) und UX für Spiel-Verifizierung — ohne den bestehenden Demo-Altersnachweis zu brechen.

## Version

- `package.json` / `/api/health` → **1.8.0**
- Changelog: `README.md` / `README.de.md` (Abschnitt v1.8.0)

## Vor dem Tag / Deploy

- [ ] `npm test` (Unit, inkl. `oid4vci`, `oid4vp`, `did-resolver`, `iota-did`, `identity`)
- [ ] Optional: `npm run test:e2e` und `npm run test:e2e:nc`
- [ ] Optional mit laufendem walt.id: `npm run waltid:smoke` bzw. `ORANGE_WALTID_E2E=1 npm run test:waltid-e2e`
- [ ] Manuell laut [INTEGRATION_IOTA_WALTID.md](./INTEGRATION_IOTA_WALTID.md) (mind. Spiel-Verify + Demo; optional walt.id + Testnet-DID)

## Konfiguration (Produktion)

- [ ] `ORANGE_WALTID_DEV=0` (außer bewusst nur localhost)
- [ ] `ORANGE_WALTID_ISSUER_URL` / `ORANGE_WALTID_VERIFIER_URL` nur wenn Dienste betrieben werden; Management-APIs nicht öffentlich
- [ ] `ORANGE_TRUSTED_ISSUERS` für jeden externen Aussteller setzen, dessen Nachweise zählen sollen (sonst `untrusted-issuer`)
- [ ] `ORANGE_IDENTITY_IOTA` nach Bedarf; Mainnet-Schreiben nur mit `ORANGE_IDENTITY_ALLOW_MAINNET=1`
- [ ] Resolver `GET /api/did/1.1/identifiers/*` in walt.id/Drittanbieter eintragen, falls `did:iota` geprüft werden soll

## Bekannte Grenzen (1.8.0)

- Nur **JWT-VC** (`jwt_vc_json`); kein SD-JWT/mDoc
- **Self-Custody** für OID4-Proofs und `did:iota`-Erstellung
- Vault weiterhin server-seitig verschlüsselt (PRF-Vault → Architektur-Roadmap)
- Vollautomatischer Playwright-E2E über walt.id: **nicht** in diesem Release

## Dokumentation

| Dokument | Zweck |
|----------|--------|
| [INTEGRATION_IOTA_WALTID.md](./INTEGRATION_IOTA_WALTID.md) | E2E Betrieb |
| [IDENTITY_INTEGRATION_PLAN.md](./IDENTITY_INTEGRATION_PLAN.md) | Architektur-Stand |
| [contrib/waltid/README.md](../contrib/waltid/README.md) | Kurzreferenz Issuer/Verifier |

## Nach dem Release (optional)

- Wiki-Versionen (`wiki/Home.md` etc.) an 1.8.0 anpassen oder `scripts/sync-github-wiki.ps1` nutzen
- Identity-Kurzabschnitt in API-Wiki, wenn öffentliche API-Doku gepflegt wird