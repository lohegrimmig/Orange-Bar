# walt.id Community Stack (lokal) + Orange-Bar Identity

Orange-Bar integriert **OpenID4VCI** (Empfang) und **OpenID4VP** (Präsentation) gegen walt.id **Issuer2** / **Verifier2**. Holder-Proofs und VPs werden im Browser mit dem Wallet-Key (PRF) signiert; der Server **proxied** nur zu eurer walt.id-Instanz (SSRF-Schutz per Origin-Allowlist).

**Vollständige E2E-Anleitung:** [docs/INTEGRATION_IOTA_WALTID.md](../../docs/INTEGRATION_IOTA_WALTID.md) · Smoke: `npm run waltid:smoke`

## Services starten

Im [waltid-identity](https://github.com/walt-id/waltid-identity)-Repository (JDK 21 + Gradle):

```bash
./gradlew :waltid-services:waltid-issuer-api2:run
./gradlew :waltid-services:waltid-verifier-api2:run
```

| Service | Standard-Port |
|---------|----------------|
| Issuer2 | **7005** |
| Verifier2 | **7004** |

`issuer-service.conf` / `verifier-service.conf`: `baseUrl` bzw. `urlPrefix` auf die lokalen URLs setzen.

Docker: offizielles Compose aus dem walt.id-Repo — Ports an `.env` anpassen.

## Orange-Bar konfigurieren

```env
ORANGE_WALTID_ISSUER_URL=http://127.0.0.1:7005
ORANGE_WALTID_VERIFIER_URL=http://127.0.0.1:7004
ORANGE_WALTID_DEV=1
ORANGE_WALTID_PROFILE=openBadgeCredential
ORANGE_TRUSTED_ISSUERS=OpenBadgeCredential=did:key:z6Mk…   # DID eures Issuers
```

- Nur URLs von diesen **Origins** werden akzeptiert.
- `ORANGE_WALTID_DEV=1` (oder `ORANGE_RP_ID=localhost`): UI-Buttons **Test-Angebot** / **Test-Präsentationsanfrage**.

### did:iota für den Verifier

Verifier2 löst Holder-/Issuer-DIDs per HTTP auf. Orange-Bar stellt bereit:

`GET /api/did/1.1/identifiers/{percent-encoded-did}`

In walt.id die Universal-Resolver- oder Custom-DID-URL auf eure Orange-Bar-Instanz zeigen (siehe walt.id-Doku „DID resolution“). Unterstützt: **did:key**, **did:iota** (wenn `ORANGE_IDENTITY_IOTA` aktiv).

## OID4VCI (Welle 2)

1. Self-Custody-Wallet (did:key).
2. **Mehr → Identity** → Test-Angebot oder Issuer-Offer einfügen → **Nachweis empfangen** (Passkey).
3. Vault: `format: oid4vci-jwt-vc`.

## OID4VP (Welle 3)

1. Credential im Vault (z. B. nach OID4VCI).
2. **Test-Anfrage erstellen** oder Authorization-URL des Verifiers einfügen.
3. Vault-Credential wählen → **An Verifier senden** (Passkey → VP signieren → Proxy an Verifier2).

## SDK: Policies jenseits age18

Verifizierungsanfragen können generische Policies nutzen:

`POST /api/verify/request` mit `"policy": "cred:OpenBadgeCredential"`

Der Nutzer legt ein passendes Credential per bestehendem **present**-Flow (Passkey) oder OID4VP vor; Orange-Bar prüft Typ + Aussteller (`ORANGE_TRUSTED_ISSUERS`; `cred:` = nur Typ, kein Claim-Prädikat).

## API-Übersicht

**OID4VCI** (`/api/identity/oid4vci/*`): status, parse, token, nonce, credential, store, dev/offer.

**OID4VP** (`/api/identity/oid4vp/*`): status, parse, present/options, present/confirm, submit, dev/session.

## Sicherheit

- Issuer2 `/issuer2/*` und Verifier2 Session-Management **nicht öffentlich** ohne Gateway/Auth.
- Nutzer-Schlüssel bleiben im Browser; Server sieht JWT-VCs nur nach Passkey für VP-Bau.

## Grenzen

- **jwt_vc_json** nur (kein SD-JWT/mDoc in dieser Integration).
- Kein automatischer Entitlement-Grant nach erfolgreichem walt.id-Verify (Verifier läuft separat vom Spiel-`verify`-SDK).