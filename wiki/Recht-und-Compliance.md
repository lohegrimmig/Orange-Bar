🌐 **Deutsch** · [English](Legal-and-Compliance) · [Español](Legal-y-Cumplimiento)

> ⚠️ **Keine Rechtsberatung.** Die Projektautoren haften nicht für Vollständigkeit oder Richtigkeit. Wer eine Instanz betreibt, ist selbst verantwortlich. Lass dich vor dem Produktivbetrieb beraten.

## Impressum und Datenschutz

Wer Orange-Bar öffentlich betreibt, ist Diensteanbieter – in jedem Wallet-Modus. Setze die `ORANGE_LEGAL_*`-Variablen ([Konfiguration](Konfiguration#rechtstexte)). Die Seiten liegen unter `/legal/impressum`, `/legal/datenschutz` und `/legal/agb`.

Die mitgelieferten Texte sind **unverbindliche Vorlagen** auf Deutsch. Passe sie an deine tatsächliche Verarbeitung an. Details: [docs/LEGAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/LEGAL.md)

## MiCA (Kryptoverwahrung)

- **Non-Custodial (Standard):** Laut Projektdoku fällt für die Nutzer-Wallet keine CASP-Verwahrung an.
- **Custodial** für EU-Nutzer mit echtem Guthaben: in der Regel **CASP-Zulassung** plus Geldwäsche-Pflichten.
- **Agent-Stationen** für Dritte, die auf serverkontrollierte Adressen einzahlen: CASP-Risiko prüfen.

Details: [docs/CUSTODIAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CUSTODIAL.md)

## CE und Cyber Resilience Act

Betrifft dich, wenn du eine **vertriebene App** (z. B. App Store) kommerziell in der EU anbietest, die Orange-Bar einbettet. Ein reines Web-Spiel gilt laut Projektdoku als Dienst, nicht als Produkt.

| Ab | Pflicht |
|---|---|
| 11.09.2026 | Schwachstellen und schwere Vorfälle melden |
| 11.12.2027 | CE-Kennzeichnung |

Die Pflicht trifft dich als Hersteller deiner App. Anleitung und Checkliste: [docs/CE.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CE.md)
