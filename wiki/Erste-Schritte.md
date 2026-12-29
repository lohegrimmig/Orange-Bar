🌐 **Deutsch** · [English](Getting-Started) · [Español](Primeros-Pasos)

Für Nutzer. Öffne **[wallet.mintlylab.com](https://wallet.mintlylab.com)**. Dort läuft die gehostete Orange-Bar, du musst nichts selbst betreiben. Betreibt jemand eine eigene Orange-Bar, bekommst du die Adresse von dort. Konten gelten immer nur für die Adresse, unter der du sie angelegt hast.

## Wallet anlegen

1. Wallet öffnen und einen **Nutzernamen** wählen (3–32 Zeichen: a–z, 0–9, Punkt, Unterstrich, Bindestrich).
2. Auf **„Konto mit Passkey erstellen“** tippen und mit Gesicht, Fingerabdruck oder Geräte-Code bestätigen.
3. Eventuell musst du noch einmal bestätigen („Jetzt noch einmal bestätigen“). Auf dem iPhone ist das normal.

Im Standard-Modus muss dein Gerät **Passkey-PRF** können. Der Login-Bildschirm prüft das und zeigt dir das Ergebnis. Klappt es nicht, siehe [FAQ](FAQ).

**Vorhandenes IOTA-Wallet nutzen:** Klappe vor dem Erstellen „Vorhandenes IOTA-Wallet verwenden (optional)“ auf und füge den privaten Schlüssel ein (`iotaprivkey1…`, nur Ed25519). Die Adresse bleibt gleich. Das geht nur für ein **neues** Konto.

**Als App installieren:** Android: „Zum Startbildschirm hinzufügen“. iPhone: Teilen → „Zum Home-Bildschirm“.

## Anmelden

Tippe auf **„Ich habe schon einen Passkey“**. Passt kein Passkey, prüfe den Nutzernamen oder lass das Feld leer und wähle einen Passkey dieses Geräts.

## Empfangen und senden

- **Empfangen:** Der Reiter zeigt deine Adresse mit QR-Code, zum Kopieren oder Teilen.
- **Senden:** oben **IOTA** oder **NFT** wählen, Zieladresse (und Betrag) eingeben, **„Mit Passkey bestätigen & senden“**.
- Für die Netzwerkgebühr (Gas) brauchst du etwas Guthaben.
- **Netzwerk:** Pille oben rechts oder *Mehr → Netzwerk*. Im Testnet ist das Geld nur zum Ausprobieren. **Mainnet ist echtes IOTA.**

## NFTs

- Im Reiter **NFTs** ein NFT antippen, um es zu senden (oder über **Senden → NFT**).
- **Vernichten:** Häkchen „An Burn-Adresse senden (NFT vernichten)“. Die Wallet fragt noch einmal nach.
- **Mehrere vernichten:** „Mehrere vernichten …“, bis zu 50 NFTs markieren, „Markierte vernichten“.

⚠️ Vernichtete NFTs sind **endgültig** weg.

## Handy und PC

Kann dein PC keinen Passkey mit PRF, nimm dort die Browser-Erweiterung **IOTA Wallet** (Chrome, Edge, Brave). So hast du auf beiden dieselbe Adresse:

- **Von Orange-Bar zum PC:** *Mehr → Sicherheit → „Privaten Schlüssel anzeigen“* und in die IOTA Wallet importieren.
- **Von der IOTA Wallet zu Orange-Bar:** deren privaten Schlüssel beim Erstellen eines neuen Kontos einfügen (siehe oben).

⚠️ Wer deinen privaten Schlüssel hat, kann dein ganzes Wallet leeren – auch ohne Passkey. Nie weitergeben, keinen Screenshot machen.

## Wiederherstellung

**Sichere dein Wallet, bevor etwas passiert.** Der Server kann es im Standard-Modus nicht wiederherstellen.

- **Synchronisierter Passkey** (z. B. über iCloud-Schlüsselbund, Bitwarden oder Proton Pass): Ob er auf deinem neuen Gerät ankommt und dort PRF kann, hängt von Gerät und Passkey-Speicher ab.
- **Privaten Schlüssel sicher aufbewahren** (siehe oben). Damit kommst du über die IOTA Wallet wieder an dein Guthaben. In ein neues Konto auf **derselben** Orange-Bar lässt er sich nicht importieren, solange das alte Konto dort besteht: Jede Adresse kann dort nur zu einem Konto gehören.
- **Weiterer Passkey** (*Mehr → Deine Geräte & Passkeys → „＋ Weiteres Gerät hinzufügen“*): Bestätige mit dem neuen Passkey und mit einem, der schon senden kann. Danach kann auch der neue senden, wenn er PRF unterstützt. Steht in der Liste **„Kann nur anmelden, noch nicht senden“**, tippe auf **„Senden freischalten“**. Dafür brauchst du den alten Passkey noch, also erledige das rechtzeitig. Der letzte Passkey und der einzige, der senden kann, lassen sich nicht entfernen.

## Zwei-Faktor (2FA)

*Mehr → Sicherheit → Zwei-Faktor-Authentifizierung*: QR-Code mit einer Authenticator-App (z. B. Google Authenticator, Aegis, 1Password) scannen und den ersten Code eingeben. Danach braucht jede Anmeldung zusätzlich den Code. Zum Ausschalten brauchst du einen aktuellen Code.

## Benachrichtigungen

*Mehr → Sicherheit → Benachrichtigungen*: Push aufs Gerät, wenn eine Zahlung eingeht.
