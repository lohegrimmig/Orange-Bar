🌐 **Deutsch** · [English](Identity-English) · [Español](Identity-Espanol)

Identity ist eine **Demo** für Altersbeschränkungen in Barkeeper-Projekten.

> ⚠️ Der Altersnachweis beruht **allein auf deiner eigenen Angabe**. Er ist keine echte Altersprüfung und wird auf Mainnet-Projekten abgelehnt.

## Implementiert

- `did:key` aus dem Public Key der Wallet (nicht on-chain)
- Speicher für Nachweise (Vault), verschlüsselt auf dem Server
- Demo-Aussteller der Instanz: Altersnachweis als JWT-VC, 180 Tage gültig. Das Geburtsdatum wird nicht gespeichert, nur „über 16“ / „über 18“.
- Altersbeschränkung je Projekt: **Aus, 16+ oder 18+**. Sie wird bei Zahlungsanfragen des Projekts durchgesetzt.
- Vorlegen mit Passkey-Bestätigung; gespeichert wird nur das Ergebnis je Projekt
- Verifizierungsanfragen für Spiele (`requestVerification` im SDK, Popup oder Redirect)

## So nutzt du es

**Nutzer:** *Mehr → Identity* → Geburtsdatum → „(Demo) Alters-Nachweis erstellen“.

**Spiel:**

```js
const ob = new OrangeBar('https://wallet.mintlylab.com', { projectId: 'proj_…' });
const r = await ob.requestVerification({ policy: 'age18' });
if (r.status === 'verified') { /* Inhalt freischalten */ }
```

Endpunkte: [API-Referenz](API-Referenz#identity-und-verifizierung)

## Nur geplant (nicht implementiert)

- On-Chain-Identitäten (`did:iota`)
- Selektive Offenlegung (SD-JWT, BBS+ Zero-Knowledge)
- Echte eID-/KYC-Aussteller
- Widerruf von Nachweisen durch Aussteller
- Weitere Regeln wie Region, KYC-Stufe, Mitgliedschaft oder Kindersicherung
- Barkeeper als Aussteller, verifizierte Barkeeper, spielübergreifende Reputation, nachweisbeschränkter Handel

Der Entwurf [docs/IDENTITY_ARCHITECTURE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/IDENTITY_ARCHITECTURE.md) beschreibt das Zielbild. Sein Kopf sagt „nothing here is implemented yet“ – das ist für die oben genannten Punkte überholt.
