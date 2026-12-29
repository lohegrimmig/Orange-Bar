🌐 **Deutsch** · [English](Wallet-Modes) · [Español](Modos-de-Wallet)

Orange-Bar hat zwei Betriebsarten. Der Betreiber legt sie für die ganze Instanz fest.

| | Non-Custodial (Standard) | Custodial (Opt-in) |
|---|---|---|
| Aktivierung | nichts setzen | `ORANGE_CUSTODIAL_MODE=1` |
| Wer signiert | dein Gerät | der Server, nach Passkey-Bestätigung |
| Server kann den Nutzer-Schlüssel lesen | nein | ja |
| Passkey-PRF nötig | ja | nein |
| Unterschriften für [eigene Apps im Popup](App-einbinden#popup-zugang-für-eigene-apps) | ja | erst nach Umstieg auf Self-Custody |

## Non-Custodial: PRF-Self-Custody

- Beim Anlegen leitet dein Gerät den Wallet-Schlüssel über die WebAuthn-Erweiterung **PRF** aus dem Passkey ab (oder nimmt deinen importierten Schlüssel).
- Auf dem Server liegt nur eine **verschlüsselte** Kopie, die er ohne deinen Passkey nicht öffnen kann.
- Zum Senden baut der Server die Transaktion, dein Gerät signiert lokal.
- Verlierst du Passkey **und** Schlüssel-Backup, ist das Guthaben weg.

## Custodial

- Der Server erzeugt den Schlüssel und speichert ihn verschlüsselt (AES-256-GCM mit dem Master-Key).
- Die App zeigt Warnbanner, der Server warnt beim Start.
- ⚠️ In der EU kann dafür eine **MiCA-CASP-Zulassung** nötig sein. Siehe [Recht und Compliance](Recht-und-Compliance).

## Umstieg auf Self-Custody

Möglich im Custodial-Modus und für Altkonten auf einer Non-Custodial-Instanz (dort ist Senden bis zum Umstieg gesperrt):

1. *Mehr → Sicherheit → Self-Custody* einschalten und bestätigen.
2. Der Server gibt den Schlüssel einmalig heraus, dein Gerät verschlüsselt ihn mit PRF.
3. Der Server **löscht** seine Kopie. Das lässt sich nicht rückgängig machen.

**Gas Stationen** (Barkeeper-Projekte und [Agent-Stationen](KI-Agenten)) sind in beiden Modi serverseitige Wallets. Sie gehören dem Projekt bzw. Kontoinhaber und sind nicht die Nutzer-Wallet.

Details: [docs/CUSTODIAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CUSTODIAL.md)
