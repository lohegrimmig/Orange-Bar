# Integration: IOTA Identity + walt.id (Orange-Bar)

Diese Anleitung beschreibt den **End-to-End-Ablauf** von der Wallet über `did:key` / optional `did:iota` bis zu walt.id **Issuer2** (OID4VCI) und **Verifier2** (OID4VP). Sie ergänzt [IDENTITY_INTEGRATION_PLAN.md](./IDENTITY_INTEGRATION_PLAN.md) und [contrib/waltid/README.md](../contrib/waltid/README.md).

## Voraussetzungen

| Komponente | Version / Hinweis |
|------------|-------------------|
| Orange-Bar | **1.8.0**, Node 20+ |
| JDK | 21 für walt.id |
| walt.id | Repo [waltid-identity](https://github.com/walt-id/waltid-identity) |
| Wallet-Modus | **Self-Custody** für OID4VCI/OID4VP (PRF-Passkey) |
| Netzwerk | IOTA Testnet/Devnet + Gas für optionale `did:iota` |

## Umgebungsvariablen (Orange-Bar)

```env
ORANGE_RP_ID=localhost
ORANGE_ORIGINS=http://localhost:3000

# IOTA RPC (Testnet-Beispiel)
ORANGE_IOTA_NETWORK=testnet

# walt.id (lokal)
ORANGE_WALTID_ISSUER_URL=http://127.0.0.1:7005
ORANGE_WALTID_VERIFIER_URL=http://127.0.0.1:7004
ORANGE_WALTID_DEV=1
ORANGE_WALTID_PROFILE=openBadgeCredential

# Optional: Live-Smoke-Tests
# ORANGE_WALTID_E2E=1
```

Start-Log verweist auf diese Datei, sobald Issuer- oder Verifier-URL gesetzt sind.

## walt.id starten

```bash
# Terminal 1
./gradlew :waltid-services:waltid-issuer-api2:run

# Terminal 2
./gradlew :waltid-services:waltid-verifier-api2:run
```

Ports: Issuer **7005**, Verifier **7004** (Verifier v1 wäre 7003 — nicht mischen).

Schnellcheck von Orange-Bar aus:

```bash
ORANGE_WALTID_ISSUER_URL=http://127.0.0.1:7005 \
ORANGE_WALTID_VERIFIER_URL=http://127.0.0.1:7004 \
node scripts/waltid-smoke.mjs
```

Automatisiert (nur wenn Dienste laufen):

```bash
ORANGE_WALTID_E2E=1 ORANGE_WALTID_ISSUER_URL=http://127.0.0.1:7005 ORANGE_WALTID_VERIFIER_URL=http://127.0.0.1:7004 npm run test:waltid-e2e
```

## E2E-Szenario A: Credential empfangen (OID4VCI)

```mermaid
sequenceDiagram
  participant U as Nutzer / PWA
  participant OB as Orange-Bar
  participant I as Issuer2

  U->>OB: Login (Passkey)
  U->>OB: Test-Angebot / Offer einfügen
  OB->>I: token, nonce, credential (Proxy)
  U->>U: Holder-Proof signieren (PRF)
  OB->>I: Credential-Request
  OB->>OB: JWT prüfen → Vault
```

1. Wallet anlegen, **Self-Custody** aktiv (falls noch Custodial).
2. **Mehr → Identity** → **Test-Angebot erstellen** → **Nachweis empfangen** (Passkey).
3. Vault-Eintrag: `format: oid4vci-jwt-vc`, Typ z. B. `OpenBadgeCredential`.

Manuelles Offer von eurem Issuer: `openid-credential-offer://…` oder JSON in die Textarea.

## E2E-Szenario B: Credential vorlegen (OID4VP)

1. Gleiches Credential im Vault.
2. **Test-Anfrage erstellen** (Dev) oder Authorization-URL des Verifiers einfügen.
3. Credential in der Liste wählen → **An Verifier senden** (Passkey → VP signieren).
4. Antwort enthält `verifierSucceeded` und ggf. Verifier-Session-Details (`session`).

## E2E-Szenario C: Optional `did:iota` (Testnet)

1. Testnet-Gas auf der Wallet-Adresse.
2. Identity → **IOTA-DID erstellen** (Prepare → Passkey signieren → Submit).
3. **DID-Dokument anzeigen** / `GET /api/identity/iota/resolve?did=…`
4. Öffentliche Auflösung für Dritte: `GET /api/did/1.1/identifiers/{url-encoded-did}`

walt.id Verifier kann für `did:iota` diese Resolver-URL konfigurieren (siehe walt.id-Doku „DID resolution“).

## Spiel-SDK: Verify + walt.id

Zwei Wege für **Projekt-Verifizierung** (`POST /api/verify/request`):

| Weg | Wann |
|-----|------|
| **In-App Present** | Nutzer bestätigt mit Passkey; Orange-Bar prüft Vault + Policy (`age18`, …). |
| **OID4VP + Verifier** | Externer Verifier (walt.id); optional **Entitlement** koppeln. |

### Generische Policy (Welle 3/4)

```http
POST /api/verify/request
{ "projectId": "…", "policy": "cred:OpenBadgeCredential" }
```

Der Nutzer muss ein Credential dieses Typs vorlegen (Present-Flow oder OID4VP).

### OID4VP mit laufender Verify-Anfrage

Öffnet das Spiel die Wallet mit `?verify=<id>&policy=cred:OpenBadgeCredential`, kann nach erfolgreicher **OID4VP**-Übermittlung das Entitlement gesetzt werden:

- Beim `POST /api/identity/oid4vp/submit` werden optional `linkVerifyRequestId` und `credentialId` mitgesendet.
- Orange-Bar setzt das Entitlement nur, wenn der Verifier die Session als **erfolgreich** meldet (`verifierSucceeded`) **und** die Policy zum Credential passt.

Die PWA übergibt diese Felder automatisch, wenn eine Verify-Banner-Session aktiv ist.

## Architektur & Sicherheit

- **Schlüssel:** Ed25519-Seed nur im Browser (PRF); Server speichert VC verschlüsselt.
- **Vertrauen:** Empfangene Nachweise gelten erst, wenn der Betreiber den Aussteller freigibt: `ORANGE_TRUSTED_ISSUERS=OpenBadgeCredential=did:key:z6Mk…` (mehrere mit Komma). Die DID des Ausstellers steht im Nachweis (`GET /api/identity/me` → `issuerDid`) – vor dem Eintragen beim Aussteller gegenprüfen.
- **SSRF:** Issuer-/Verifier-URLs müssen zur konfigurierten Origin passen.
- **Dev-APIs:** `dev/offer`, `dev/session` nur bei `ORANGE_WALTID_DEV=1` oder `localhost`-RP.
- **Resolver:** Öffentlich rate-limited; keine Session nötig.
- **Produktion:** Issuer2/Verifier2-Management hinter Gateway; nur Wallet-Routen (`…/request`, `…/response`) öffentlich.

## Bekannte Grenzen

| Thema | Status |
|-------|--------|
| Formate | nur **jwt_vc_json** |
| SD-JWT / mDoc | nicht integriert |
| Sperrung | `did:iota`-Aussteller: `RevocationBitmap2022` ([Details](IOTA_ISSUERS.md)); `did:key`: nur JWT `exp` |
| Mainnet `did:iota` | Schreibzugriff nur mit `ORANGE_IDENTITY_ALLOW_MAINNET=1` |
| Vollständiger Browser-E2E | manuell oder `ORANGE_WALTID_E2E` Smoke (ohne Passkey) |

## Fehlerbehebung

| Symptom | Prüfen |
|---------|--------|
| Issuer/Offer 503 | `ORANGE_WALTID_ISSUER_URL`, Issuer2 läuft, `waltid-smoke.mjs` |
| Verifier parse 400 | Authorization-URL aktuell? Session abgelaufen? |
| Kein PRF / Self-Custody | Custodial-Modus unterstützt keine OID4-Proofs |
| Policy schlägt fehl (`untrusted-issuer`) | Aussteller-DID für diesen Typ in `ORANGE_TRUSTED_ISSUERS` eingetragen? Server neu gestartet? |
| `did:iota` Gas | Faucet / Projekt-Gas; Fehlercode `insufficient-gas` |

## Referenz: relevante APIs

Siehe [contrib/waltid/README.md](../contrib/waltid/README.md) für die Tabellen zu `/api/identity/oid4vci/*` und `/api/identity/oid4vp/*`.