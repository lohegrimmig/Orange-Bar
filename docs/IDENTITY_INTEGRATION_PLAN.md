# Orange-Bar × IOTA Identity × walt.id — Integrationsplan

**Stand:** 2026-01-02 · **Phase:** Bestandsaufnahme (1) + walt.id-Recherche (2) abgeschlossen; Implementierung folgt schrittweise.

Dieses Dokument ergänzt [IDENTITY_ARCHITECTURE.md](./IDENTITY_ARCHITECTURE.md) (Zielbild) mit dem **tatsächlichen** Code-Stand in Orange-Bar **v1.8.0** und einem umsetzbaren Integrations- und Risikoplan. Release-Checkliste: [RELEASE-Identity.md](./RELEASE-Identity.md).

---

## 1. Ist-Architektur Orange-Bar (verifiziert im Quellcode)

### 1.1 Stack und Abhängigkeiten

| Paket | Version | Rolle |
|-------|---------|--------|
| `@iota/iota-sdk` | 1.13 | RPC, Transaktionen, Ed25519-Keypairs |
| `@noble/ed25519` | ^2.3.0 | Server: JWT-VC-Signaturprüfung; Client: Signieren in `iota-sign.js` |
| `@simplewebauthn/server` | ^13.3.2 | Passkey-Registrierung/Login, Tx-/Present-Challenges |
| `better-sqlite3` | ^12 | Persistenz, Migrationen bis **v16** |
| `express` | ^4.22 | API + statische PWA |

**Nicht installiert:** `@iota/identity-wasm`, walt.id-Clients, OpenID4VCI/VP-Bibliotheken.

### 1.2 Server-Topologie

Einstieg: `server/index.js` — statische PWA unter `public/`, JSON-API unter `/api/*`.

Relevante Router:

| Präfix | Datei | Zweck |
|--------|-------|--------|
| `/api/auth` | `server/routes/auth.js` | WebAuthn Register/Login, Passkey-Verwaltung |
| `/api/wallet` | `server/routes/wallet.js` | Custodial: `tx/prepare` + `tx/confirm`; Non-Custodial: `setup`, `tx/build`, `tx/submit`, PRF-`custody/*` |
| `/api/identity` | `server/routes/identity.js` | Vault, Demo-Issuer, Present-Flow, Entitlements |
| `/api/verify` | `server/routes/identity.js` (`verifyRouter`) | SDK-Verifizierungsanfragen (CORS, kein Cookie) |

Netzwerke: `testnet` | `devnet` | `mainnet` in `server/config.js` (`iotaNetworks`), Nutzer-Präferenz in `users.network`.

### 1.3 Schlüsseltypen und Lebenszyklus

| Zweck | Algorithmus | Wo erzeugt | Wo gespeichert | Verlässt Gerät? |
|-------|-------------|------------|----------------|-----------------|
| WebAuthn | COSE (meist ES256/EdDSA) | Authenticator | `credentials.public_key` | Nein (nur Public Key) |
| IOTA-Wallet | Ed25519 (32-Byte-Seed) | Client (PRF) oder Server (Custodial) | PRF: `self_custody_keys.wrapped` + leeres `key_ciphertext`; Custodial: AES-GCM in `wallets.key_ciphertext` | **Nein** im Non-Custodial-Standard |
| JWT-VC Demo-Issuer | Ed25519 | Server | `instance_issuer.key_ciphertext` | Issuer-Geheimnis nur Server (Demo) |
| did:key (Subject) | Ed25519 Pubkey | abgeleitet aus Wallet | `wallets.public_key` (auch Self-Custody bei `/wallet/setup`) | Nur Public Key |

**PRF:** `public/prf.js` — Salt `orange-bar/self-custody/v1`, AES-256-GCM über Wallet-Seed.

**Client-Signierung:** `public/iota-sign.js` — Intent + BLAKE2b-256 + Ed25519, kompatibel zu `@iota/iota-sdk` (abgesichert durch `tests/iota-sign.test.js`).

**Besitznachweis beim Wallet-Setup:** `server/proof.js` — Personal Message, signiert mit Wallet-Key (`initSelfCustodyWallet` in `server/wallet.js`).

### 1.4 Bestehende Identity-Implementierung (Phase 1–2, produktiv)

Module unter `server/identity/`:

| Datei | Funktion |
|-------|----------|
| `didkey.js` | `did:key` aus 32-Byte-Ed25519-Pubkey (Multicodec 0xed01) |
| `vc.js` | JWT-VC signieren/prüfen (EdDSA), Demo-Flag |
| `issuer.js` | Instanz-Demo-Issuer, `getUserDid()`, `issueDemoAgeCredential()` |
| `policy.js` | Policies `age16` / `age18`, Trust-Registry, Entitlements |

API (`server/routes/identity.js`): `/me`, `/demo-issue`, `/present/options|confirm`, `/share/:id`, `/status/:projectId`; SDK: `POST/GET /api/verify/request`.

UI: `public/app.js` (Abschnitt Identity ~Zeile 4216), Wiki [Identity.md](../wiki/Identity.md).

**Wichtig:** Kommentar in `identity.js` („DID null bei Self-Custody Phase 3“) ist **veraltet** — `getUserDid()` nutzt `wallets.public_key`, das bei `initSelfCustodyWallet` gesetzt wird (`server/wallet.js:306`).

**Explizit nicht implementiert (laut Code/Kommentare):** `did:iota`, SD-JWT/BBS+, OID4VCI/VP, externe eID-Aussteller, Revocation on-chain.

### 1.5 Datenbank (Identity-relevant, Migration v7)

- `credentials_vault` — verschlüsselte VCs (Master-Key; **nicht** PRF-wrapped für Vault — Self-Custody-Nutzer: Server kann Vault-Inhalt mit Master-Key lesen; siehe Risiko §4)
- `entitlements`, `trusted_issuers`, `verify_requests`, `instance_issuer`
- `projects.age_policy` — Alters-Gate bei Zahlungen/Verify

Geplant im Architektur-Dokument, **fehlt in DB:** `dids`-Tabelle für `did:iota`, erweiterte `project_policies`.

### 1.6 In-App-SDK

`public/sdk/orange-bar-sdk.js`: `createVerifyRequest`, `requestVerification` — analog zu Payments (Popup/Redirect).

### 1.7 Tests

- `tests/identity.test.js` — did:key, JWT-VC, Policy, Demo-Issue (custodial)
- `tests/prf.test.js`, `tests/iota-sign.test.js`, `tests/custody-*.test.js`
- E2E: `tests/e2e/mobile.e2e.js` (Self-Custody-Pfad)
- **Keine** Tests für IOTA Identity WASM oder walt.id

---

## 2. Schlüssel-Kompatibilität (IOTA DID vs. Wallet vs. VC)

| Funktion | Gleicher Ed25519-Wallet-Seed? | Anmerkung |
|----------|-------------------------------|-----------|
| IOTA L1-Transaktionen | Ja | Standard in Orange-Bar |
| `did:key` Subject | Ja | Pubkey = Wallet-Pubkey |
| `did:iota` Verification Method | Ja (empfohlen) | IOTA Identity: JWK aus demselben Ed25519; **nicht** WebAuthn-COSE-Key |
| VC als JWT (EdDSA) | Gleiche Kurve, **eigener Kontext** | Heute: Issuer signiert mit Instanz-Key; Holder-`sub` = did:key |
| OpenID4VP Holder-Binding | Oft separater Key / KB-JWT | walt.id erwartet proof-of-possession; mit Wallet-Key abbildbar, aber **nicht** identisch mit Tx-Signatur |

**Fazit:** Ein Seed für L1 + `did:iota`-Controller ist technisch sinnvoll; OID4VP-Proofs und Tx-Signatures bleiben **getrennte Operationen** mit derselben Passkey-Freigabe.

---

## 3. walt.id Community Stack (Recherche)

Repository: [walt-id/waltid-identity](https://github.com/walt-id/waltid-identity).

### 3.1 IOTA-Unterstützung

| Aspekt | Befund | Kategorie |
|--------|--------|-----------|
| `did:iota` in Wallet API | `POST .../dids/iota` in `DidCreation.kt` | **A. Teilweise nativ** (über Wallet-Service; **eigene Schlüsselverwaltung**) |
| Web-Wallet UI | `create/iota.vue` im Dev-Wallet | A |
| Issuer API v2 | `issuerDid` in Profilen; OpenID4VCI 1.0 (`/issuer2/*`, `/.well-known/openid-credential-issuer/openid4vci`) | B/C — Issuer löst DIDs über **waltid-did** / konfigurierte Resolver |
| Universal Resolver | In Community Stack konfigurierbar; **IOTA Rebased** prüfen pro Deployment | Ggf. **C. Adapter** nötig |

**Kritisch für Orange-Bar:** walt.id **Wallet API v2** erzeugt/verwahrt DIDs eigenständig — **nicht** mit Orange-Bar-PRF-Keys kombinieren. Integration über:

- **Holder:** Orange-Bar empfängt/speichert/präsentiert VCs (OID4VCI/VP im Client + Vault).
- **Verifier:** Verifier API v2 aufrufen; bei `did:iota` ggf. **eigener Resolver-Endpoint** (IOTA Identity WASM + Nutzer-RPC).
- **Issuer (optional):** Profil mit `issuerDid: did:iota:…` — Aussteller-Key **nicht** aus Orange-Bar-Nutzer-Wallets.

### 3.2 Architekturentscheidung (Schritt B)

**Empfehlung: Adapter-Schicht**, kein Ersetzen der Orange-Bar-Wallet durch walt.id Wallet API.

```
public/identity-oid4.js     ← OID4VCI/VP URLs, QR, Callbacks (PWA)
server/identity/waltid.js   ← HTTP-Client Issuer2/Verifier2 (keine Nutzer-Secrets)
server/identity/iota-did.js ← @iota/identity-wasm: Document bauen, resolve, Tx bytes
server/identity/resolver.js ← did:iota für walt.id / interne Prüfung
```

**Begründung:** Non-Custodial-Prinzip, vorhandenes PRF- und `tx/build`-Muster, bestehende Identity-Vault-/Present-APIs erweiterbar; walt.id als **Austauschprotokoll**, nicht als Key Store.

---

## 4. Sicherheitsbewertung

### 4.1 Stärken (beibehalten)

- Non-Custodial-Standard, Tx-Signatur nur nach Passkey + PRF
- Present-Flow: WebAuthn-Challenge gebunden an Credential/Projekt (`present/options|confirm`)
- Demo-VC auf Mainnet gesperrt (`policy.js`)
- Verify-Requests: Origin-Check wie Payments, TTL 10 Min
- Master-Key-Pflicht optional (`checkMasterKey`)

### 4.2 Risiken / Lücken

| Risiko | Schwere | Maßnahme in Integration |
|--------|---------|-------------------------|
| Vault-Ciphertext mit Server-Master-Key (auch Self-Custody) | Hoch | PRF-Verschlüsselung für `credentials_vault` analog Seed; Server nur Metadaten |
| Veraltete Doku (`IDENTITY_ARCHITECTURE.md` Kopf „nothing implemented“) | Mittel | Doku synchronisieren (Wiki bereits korrekt) |
| `@iota/identity-wasm@1.9.7` verlangt `@iota/iota-sdk@^1.14`, Projekt hat **1.13** | Mittel | Entweder SDK auf ≥1.14 heben + Regressionstests, oder `identity-wasm@1.9.5-beta.1` (peer ^1.13) bis Bump |
| Beta-Status IOTA Identity Rebased | Mittel | Isolation in `server/identity/iota-*.js`, Feature-Flag, nur Testnet default |
| walt.id Issuer2 Management API **ohne Auth** | Hoch (ops) | Nur internes Netz / Reverse-Proxy-Auth; keine öffentliche Exposure |
| Mainnet-DID-Erstellung | Hoch | `ORANGE_IDENTITY_ALLOW_MAINNET=0` Default; explizite UI-Warnung + Netzwerk-Match |
| OID4VP Phishing | Hoch | Request-Anzeige, Issuer/Verifier-Allowlist, kein Auto-Present |

### 4.3 Nicht verhandelbar (aus Auftrag)

- Keine privaten Nutzerkeys an walt.id/Backend-Resolver
- Keine automatische Signierung ohne Passkey
- Testnet für Entwicklung/E2E

---

## 5. Technische Risiken

1. **WASM-Größe** im PWA-Bundle — lazy load (`public/vendor/identity-wasm/`), nur Identity-Tab.
2. **Gas** für Identity-Erstellung — Nutzer-Wallet zahlt im Non-Custodial-Modus (Barkeeper-Sponsoring optional später).
3. **DID-Netzwerk-Suffix** — strikte Validierung `did` ↔ `users.network`.
4. **Format-Mix** — JWT-VC (heute) + SD-JWT von walt.id; Vault-Feld `format` erweitern, polymorphe Verifikation.
5. **Peer-Dependency-Churn** — iota-sdk + identity-wasm gemeinsam pin-nen.

---

## 6. Implementierungsreihenfolge (Schritt C)

### Welle 1 — IOTA DID (Testnet)

1. Abhängigkeiten: `@iota/identity-wasm` (Version laut §4.2), ggf. `@iota/iota-sdk` Bump.
2. DB Migration v17: `user_iota_dids` (user_id, network, did, object_id, status, created_at).
3. `server/identity/iota-did.js`: `prepareCreateDid`, `resolveDid`, Netzwerk-Parsing.
4. API: `POST /api/identity/iota/create/prepare`, `POST .../submit` (Reuse `tx/submit`-Muster), `GET .../resolve`.
5. Client: Identity-Tab erweitern (Dashboard laut Auftrag §6).
6. Tests: Unit mit gemocktem IdentityClient; Integration optional gegen Testnet.

### Welle 2 — walt.id OID4VCI ✅ (Stand Jan 2026)

1. ~~Docker-Compose~~ → **Anleitung** `contrib/waltid/README.md` (Issuer2 Port **7005**, Gradle/Docker optional).
2. ✅ `server/identity/waltid-client.js`, `oid4vci.js`, `oid4vci-vault.js` — Offer, Proxy, JWT→Vault; Vertrauen nur über `ORANGE_TRUSTED_ISSUERS`.
3. ✅ API unter `/api/identity/oid4vci/*` (parse, token, nonce, credential, store, dev/offer); Holder-Proof **Client** (`public/identity-oid4.js`).
4. ✅ Identity-UI (Offer-Textarea, tx_code, Receive, Test-Offer bei Dev/localhost), i18n DE/EN/ES, `sw.js`-Cache.

### Welle 3 — OpenID4VP + Verifier ✅ (Stand Jan 2026)

1. ✅ JWT-VP im Client (`signOid4vpJwt`), Vault-Credential nach Passkey.
2. ✅ `waltid-verifier-client.js`, `oid4vp.js`, Verifier2-Proxy `/api/identity/oid4vp/*`, Dev-Session.
3. ✅ Öffentlicher Resolver `GET /api/did/1.1/identifiers/*` (did:key + did:iota).
4. ✅ SDK-Policies `cred:<Typ>` (z. B. `cred:OpenBadgeCredential`) in `policy.js`.

**Backlog:** SD-JWT/mDoc.

### Welle 4 — E2E, Doku, Härtung ✅ (Stand Jan 2026)

- ✅ [docs/INTEGRATION_IOTA_WALTID.md](./INTEGRATION_IOTA_WALTID.md) — manuelle E2E-Szenarien A–C, SDK/Verify-Kopplung.
- ✅ `scripts/waltid-smoke.mjs`, `npm run test:waltid-e2e` (optional `ORANGE_WALTID_E2E=1`).
- ✅ Start-Hinweise `waltid-startup.js`; OID4VP-`submit` + `linkVerifyRequestId` → Entitlement bei `verifierSucceeded`.
- **Backlog:** Playwright-E2E über gesamte walt.id-Kette; SD-JWT/mDoc.

---

## 10. Backlog (post–1.8.0)

- SD-JWT VC / mDoc in OID4VCI & OID4VP
- PRF-gestützter Credential-Vault (ohne Server-Master-Key für VC-Klartext)
- Playwright-E2E: Issue → Vault → Present → Verify
- `identity-wasm` / SDK-Version anheben, sobald mit `@iota/iota-sdk` harmonisiert

---

## 7. Betroffene / neue Dateien (Vorschau)

| Aktion | Pfad |
|--------|------|
| Neu | `server/identity/iota-did.js`, `iota-storage.js`, `waltid-client.js`, `resolver.js` |
| Neu | `public/identity-iota.js`, `public/identity-oid4.js` |
| Erweitern | `server/routes/identity.js`, `server/db.js`, `server/config.js`, `public/app.js`, `public/i18n.js` |
| Erweitern | `tests/identity.test.js`, neu `tests/iota-did.test.js`, `tests/waltid-adapter.test.js` |
| Neu | `contrib/waltid/README.md`, `.env.example` Erweiterung (`ORANGE_WALTID_*`) |
| Doku | Dieses Dokument, später `INTEGRATION_IOTA_WALTID.md` |

---

## 8. Definition of Done — Gap-Analyse

| Kriterium | Aktuell |
|-----------|---------|
| Wallet funktioniert | ✓ |
| Non-Custodial-Signierung | ✓ |
| IOTA-DID Testnet erstellen | ✓ (Self-Custody, Welle 1) |
| DID auflösen | ✓ did:iota + did:key |
| walt.id Credentials empfangen/verifizieren | ✓ OID4VCI + OID4VP (jwt_vc_json) |
| Tests + vollständige Betriebsdoku | ✓ Unit + optionale Live-Smoke; E2E-Doku |

---

## 9. Fortschritt (aktualisiert)

| Teil | Status |
|------|--------|
| `@iota/identity-wasm@1.9.5-beta.1` + Migration v17 | ✓ |
| `GET /api/identity/iota/resolve`, `/iota/me` | ✓ |
| `POST /api/identity/iota/create/prepare` + `/submit` | ✓ (Self-Custody, Testnet/Devnet; Gas nötig) |
| PWA Identity-Dashboard (did:key + did:iota) | ✓ |
| walt.id Issuer2-Anleitung | ✓ `contrib/waltid/README.md` |
| OID4VCI Empfang + Vault | ✓ |
| OpenID4VP / Verifier2 | ✓ (jwt_vc_json) |
| DID-Resolver (öffentlich) | ✓ `/api/did/1.1/identifiers/*` |
| `tests/oid4vci.test.js`, `oid4vp`, `did-resolver`, `waltid-*` | ✓ |
| `docs/INTEGRATION_IOTA_WALTID.md` | ✓ |