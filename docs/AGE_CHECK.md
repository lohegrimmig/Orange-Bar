# Altersprüfung mit Ausweis (Didit)

Nutzer weisen ihr Alter einmal mit dem Ausweis nach. Den Scan übernimmt der Prüfdienst
[Didit](https://docs.didit.me), Orange-Bar stellt danach selbst ein `AgeCredential` aus.
Ohne die beiden Variablen ist die Funktion aus.

## Einrichten

1. Didit-Konto anlegen, Workflow mit **Ausweis, Lebenderkennung und Gesichtsvergleich** wählen.
   Fehlt eine der drei Prüfungen im Ergebnis, lehnt Orange-Bar ab. Reine Altersschätzung genügt nicht.
2. API-Schlüssel mit Sessions: Write und Decisions: Read anlegen. Bilder (Media) werden nicht gebraucht.
3. In `.env` eintragen und den Server neu starten:

```env
ORANGE_DIDIT_API_KEY=sk_test_…
ORANGE_DIDIT_WORKFLOW_ID=…
```

`ORANGE_ORIGINS` muss stimmen: Dorthin kehrt der Nutzer nach dem Scan zurück.

## Ablauf

1. `POST /api/identity/age-check/start` legt eine Sitzung an und liefert den Link zu `verify.didit.me`.
2. Nach dem Scan kommt der Nutzer mit `?agecheck=1` zurück. Angaben in dieser Adresse zählen nicht.
3. `POST /api/identity/age-check/refresh` holt das Ergebnis serverseitig ab und stellt den Nachweis einmalig aus.
4. Der Nachweis erfüllt `age16`/`age18` wie gewohnt per Passkey-Bestätigung.

| | Sandbox (`sk_test_…`) | Live (`sk_live_…`) |
|---|---|---|
| Aussteller | Demo-Aussteller | eigener Schlüssel für geprüfte Nachweise |
| Mainnet-Projekte | abgelehnt | gültig |
| Gültigkeit | 180 Tage | 1 Jahr |

## Datenschutz und Kosten

- Didit erhält eine Zufalls-ID, weder Nutzernamen noch Wallet-Adresse.
- Gespeichert werden nur „über 16/18: ja/nein“, Status und Zeitpunkt, keine Ausweisdaten.
- Didit verarbeitet Ausweisdaten und Bilder: vor dem Livebetrieb Auftragsverarbeitung, Speicherort und
  Löschfristen klären. Die Datenschutzseite nennt Didit automatisch, sobald die Prüfung aktiv ist.
- Höchstens 5 Prüfungen je Nutzer in 24 Stunden; eine offene Prüfung wird fortgesetzt statt neu angelegt.
- Für Inhalte mit gesetzlicher Alterssperre (z. B. Pornografie, Glücksspiel) vorab klären, ob das Verfahren genügt.
