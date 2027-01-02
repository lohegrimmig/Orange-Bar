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
2. Nach dem Scan kommt das Gerät, auf dem gescannt wurde, mit `?agecheck=<Einmal-Code>` zurück. Ergebnis-Angaben in der Adresse zählen nicht.
3. `POST /api/identity/age-check/refresh` holt das Ergebnis serverseitig ab.
4. Der Nutzer bestätigt per Passkey (`…/confirm/options`, `…/confirm`). Erst dann wird der Nachweis einmalig ausgestellt.
5. Der Nachweis erfüllt `age16`/`age18` wie gewohnt per Passkey-Bestätigung.

| | Sandbox (`sk_test_…`) | Live (`sk_live_…`) |
|---|---|---|
| Aussteller | Demo-Aussteller | eigener Schlüssel für geprüfte Nachweise |
| Mainnet-Projekte | abgelehnt | gültig |
| Gültigkeit | 180 Tage | 1 Jahr |

## Schutz vor weitergeleiteten Links

Ohne Schutz könnte jemand eine Prüfung starten, den Link oder QR-Code einer anderen Person schicken
und deren Alter als eigenen Nachweis erhalten. Dagegen gilt:

- **Einmal-Code:** Er steht nur in der Rückkehr-Adresse, die Datenbank enthält nur seinen Hash.
- **Scan-Gerät:** `callback_method: completer` leitet das Gerät zurück, auf dem gescannt wurde, nicht das mit dem QR-Code.
- **Konto und Passkey:** Ohne Code, passendes Konto und Passkey gibt es keinen Nachweis. Kehrt ein anderes Konto zurück, wird die Prüfung ungültig.

Wer am PC beginnt und am Handy scannt, meldet sich am Handy im selben Konto an und bestätigt dort.
Ohne Bestätigung verfällt die Prüfung und muss (kostenpflichtig) neu gestartet werden.

**Grenzen:** Nicht verhindert wird, dass jemand bewusst mitmacht, also die Rückkehr-Adresse weitergibt
oder auf dem Gerät des anderen scannt. Der Schutz setzt außerdem voraus, dass Didit die Rückkehr-Adresse
nur nach Abschluss und nur an das Scan-Gerät gibt. **Vor dem Livebetrieb testen:** Prüfung starten, Link auf einem
zweiten Gerät abschließen, danach auf dem ersten Gerät den Link erneut öffnen. Dort darf kein Nachweis entstehen.

## Datenschutz und Kosten

- Didit erhält eine Zufalls-ID, weder Nutzernamen noch Wallet-Adresse.
- Gespeichert werden nur „über 16/18: ja/nein“, Status und Zeitpunkt, keine Ausweisdaten.
- Didit verarbeitet Ausweisdaten und Bilder: vor dem Livebetrieb Auftragsverarbeitung, Speicherort und
  Löschfristen klären. Die Datenschutzseite nennt Didit automatisch, sobald die Prüfung aktiv ist.
- Höchstens 5 Prüfungen je Nutzer in 24 Stunden; eine offene Prüfung wird fortgesetzt statt neu angelegt.
- Für Inhalte mit gesetzlicher Alterssperre (z. B. Pornografie, Glücksspiel) vorab klären, ob das Verfahren genügt.
