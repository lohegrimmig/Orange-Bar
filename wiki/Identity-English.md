🌐 [Deutsch](Identity) · **English** · [Español](Identity-Espanol)

Identity is a **demo** for age restrictions in Barkeeper projects.

> ⚠️ The age proof rests **solely on your own statement**. It is not a real age check and is rejected on mainnet projects.

## Implemented

- `did:key` from the wallet's public key (not on-chain)
- Storage for credentials (vault), encrypted on the server
- Demo issuer of the instance: age proof as a JWT-VC, valid for 180 days. The date of birth is not stored, only "over 16" / "over 18".
- Age restriction per project: **Off, 16+ or 18+**. It is enforced on the project's payment requests.
- Presentation with passkey confirmation; only the result per project is stored
- Verification requests for games (`requestVerification` in the SDK, popup or redirect)

## How to use it

**User:** *More → Identity* → Date of birth → "(Demo) Create age proof".

**Game:**

```js
const ob = new OrangeBar('https://wallet.mintlylab.com', { projectId: 'proj_…' });
const r = await ob.requestVerification({ policy: 'age18' });
if (r.status === 'verified') { /* unlock content */ }
```

Endpoints: [API Reference](API-Reference#identity-and-verification)

## Only planned (not implemented)

- On-chain identities (`did:iota`)
- Selective disclosure (SD-JWT, BBS+ zero-knowledge)
- Real eID/KYC issuers
- Revocation of credentials by issuers
- Further rules such as region, KYC level, membership or parental controls
- Barkeeper as issuer, verified Barkeepers, cross-game reputation, credential-restricted trading

The draft [docs/IDENTITY_ARCHITECTURE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/IDENTITY_ARCHITECTURE.md) describes the target picture. Its header says "nothing here is implemented yet" – that is outdated for the points listed above.
