🌐 [Deutsch](Recht-und-Compliance) · **English** · [Español](Legal-y-Cumplimiento)

> ⚠️ **Not legal advice.** The project authors accept no liability for completeness or accuracy. Whoever runs an instance is responsible for it. Get advice before going into production.

## Legal notice and privacy policy

Anyone who runs Orange-Bar publicly is a service provider – in every wallet mode. Set the `ORANGE_LEGAL_*` variables ([Configuration](Configuration#legal-texts)). The pages are at `/legal/impressum`, `/legal/datenschutz` and `/legal/agb`.

The bundled texts are **non-binding templates** in German. Adapt them to your actual processing. Details: [docs/LEGAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/LEGAL.md) (German)

## MiCA (crypto custody)

- **Non-custodial (default):** according to the project docs, no CASP custody arises for the user wallet.
- **Custodial** for EU users with real funds: as a rule a **CASP licence** plus anti-money-laundering duties.
- **Agent stations** for third parties who deposit to server-controlled addresses: check the CASP risk.

Details: [docs/CUSTODIAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CUSTODIAL.md) (German)

## CE and Cyber Resilience Act

Affects you if you commercially offer a **distributed app** (e.g. App Store) in the EU that embeds Orange-Bar. According to the project docs, a pure web game counts as a service, not a product.

| From | Obligation |
|---|---|
| 11 September 2026 | report vulnerabilities and severe incidents |
| 11 December 2027 | CE marking |

The obligation applies to you as the manufacturer of your app. Guide and checklist: [docs/CE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CE.md) (German)
