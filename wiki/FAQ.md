🌐 **Deutsch** · [English](FAQ-English) · [Español](Preguntas-Frecuentes)

## Mein Gerät kann kein Wallet anlegen (kein PRF)

Passkeys allein reichen im Standard-Modus nicht, es braucht **PRF**. Fehlt es am PC, zeigt die Anmeldeseite ganz oben einen Hinweis mit QR-Code fürs Handy. Möglichkeiten:

- Die Seite auf dem Handy öffnen (Safari ab iOS 18 oder aktuelles Chrome).
- Windows auf 24H2 oder neuer aktualisieren.
- Am PC die Erweiterung IOTA Wallet nutzen.
- Den Betreiber nach dem [Custodial-Modus](Wallet-Modi) fragen.

## Muss ich zweimal bestätigen?

Beim Anlegen kann das vorkommen, vor allem auf dem iPhone. Das ist normal.

## „Kein passender Passkey“

Nutzernamen prüfen oder das Feld leer lassen und einen Passkey dieses Geräts wählen.

## „Nicht genug Guthaben für Betrag und Gas“

Zum Betrag kommt die Netzwerkgebühr. Guthaben aufladen – bei Spiel-Zahlungen gibt es eventuell „Gas holen“.

## Mein Guthaben ist weg

Prüfe das **Netzwerk** (oben rechts). Die Adresse ist überall gleich, Guthaben und NFTs nicht.

## „Kein verschlüsselter Schlüssel für diesen Passkey“

Du nutzt einen Passkey, für den kein Wallet-Schlüssel hinterlegt ist. Nimm den Passkey, mit dem du das Wallet angelegt hast. Den anderen schaltest du unter *Mehr → Deine Geräte & Passkeys* mit „Senden freischalten“ frei. Siehe [Wiederherstellung](Erste-Schritte#wiederherstellung).

## Ich habe meinen Passkey verloren

Hast du einen weiteren Passkey, der senden kann, melde dich damit an. Hast du den privaten Schlüssel gesichert, importiere ihn in die IOTA Wallet. Willst du weiter Orange-Bar nutzen, lege ein neues Konto **ohne** Import an und sende dein Guthaben von der IOTA Wallet an die neue Adresse. Ein Import in ein neues Konto auf derselben Orange-Bar wird abgelehnt („Für dieses Wallet gibt es hier schon ein Konto“). Ohne einen Passkey, der senden kann, und ohne Schlüssel ist das Guthaben im Standard-Modus weg.

## Nach einem Update sehe ich die alte Oberfläche

Tab oder App **ganz schließen** und neu öffnen. Hilft das nicht, die Website-Daten löschen.

## Spiel: „Diese Herkunft ist für das Projekt nicht freigegeben“

Die Adresse beim Projekt muss genau stimmen: mit `https://`, ohne Pfad.

## Spiel: „Projekt-ID oder Secret falsch“

Beim Projekt „Neues Secret“ erzeugen und auf deinem Server eintragen.

## Spiel: Nach der Zahlung bleibt der Spieler in der Wallet

Im Redirect-Modus muss die Rückkehr-Adresse beim Projekt oder in `ORANGE_TRUSTED_APPS` stehen.

## „Diese App ist für diese Wallet nicht freigegeben“

Der Betreiber muss die App in `ORANGE_TRUSTED_APPS` eintragen und die Wallet neu starten.

## Server startet nicht wegen des Master-Keys

In Produktion wird kein Key erzeugt: `ORANGE_MASTER_KEY` setzen. Passt der Key nicht zu den Daten, den ursprünglichen Key verwenden.

## Soll ich Orange-Bar selbst hosten?

Meist nicht. Nutzer und Spiele kommen mit [wallet.mintlylab.com](https://wallet.mintlylab.com) aus. Wann es sich lohnt, steht unter [Selbst hosten](Selbst-hosten#lohnt-sich-das-für-dich).
