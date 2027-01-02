# did:iota-Aussteller und Sperrprüfung

Orange-Bar akzeptiert Nachweise (JWT-VC, EdDSA) von Ausstellern, deren Identität als `did:iota` auf
der IOTA-Blockchain steht. Auf der Blockchain liegen nur Schlüssel und Sperrliste des Ausstellers.
Der Nachweis selbst bleibt verschlüsselt in der Wallet des Nutzers.

## Aussteller freigeben

```env
ORANGE_TRUSTED_ISSUERS=MemberCredential=did:iota:0x…
```

Die DID muss genau so geschrieben sein wie `iss` im Nachweis und wie sie die Blockchain liefert
(`GET /api/did/1.1/identifiers/{DID}` → `didDocument.id`), im Testnet also `did:iota:testnet:0x…`. Der Nachweis muss auf die `did:key` der
Wallet lauten. Vor dem Eintragen beim Aussteller gegenprüfen.
Ein Projekt verlangt den Nachweis mit der Policy `cred:MemberCredential`. Dabei zählen nur Typ und
Aussteller, nicht einzelne Angaben (Ausnahme: `age16`/`age18` mit `AgeCredential`).

In die Wallet kommt der Nachweis derzeit nur über einen konfigurierten walt.id-Issuer
([Anleitung](INTEGRATION_IOTA_WALTID.md)), der mit dem Schlüssel der `did:iota` signiert.

## Was geprüft wird

| Prüfung | Folge |
|---|---|
| Signatur passt zu einem Schlüssel im aktuellen DID-Dokument | sonst abgelehnt |
| Aussteller stillgelegt oder Schlüssel entfernt | alle betroffenen Nachweise ungültig |
| `RevocationBitmap2022` in `credentialStatus` | gesperrter Nachweis ungültig |
| Anderes Sperrverfahren (z. B. `StatusList2021Entry`) | abgelehnt, nicht übergangen |
| Aussteller im Testnet/Devnet, Projekt im Mainnet | abgelehnt |

Ohne `credentialStatus` lässt sich ein Nachweis nicht einzeln sperren. Aussteller sollten ihn immer setzen:

```json
"credentialStatus": {
  "id": "did:iota:0x…?index=5#revocation",
  "type": "RevocationBitmap2022",
  "revocationBitmapIndex": "5"
}
```

Bei `did:key`-Ausstellern wird `credentialStatus` weiterhin **nicht** ausgewertet; dort zählt nur das Ablaufdatum.

## Wann eine Sperrung wirkt

Erteilte Freigaben werden beim nächsten Zugriff nachgeprüft, wenn die letzte Prüfung älter als 5 Minuten ist.
Ist der IOTA-Knoten nicht erreichbar, zählt die letzte erfolgreiche Prüfung noch 1 Stunde, danach wird der
Zugang verweigert. Das Ergebnis, das ein Spiel bereits erhalten hat, wird nicht zurückgerufen: Für dauerhafte
Rechte sollte es regelmäßig neu anfragen.

## Datenschutz

- Keine Namen, Geburtsdaten oder Nachweise auf die Blockchain: Sie sind dort nicht löschbar.
- Die Sperrliste zeigt öffentlich, welche Nummern gesperrt sind. Aussteller sollten die Nummern zufällig
  vergeben und die Zuordnung zu Personen nur intern führen.
