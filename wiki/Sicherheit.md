🌐 **Deutsch** · [English](Security) · [Español](Seguridad)

## Modell

| Bereich | Schutz |
|---|---|
| Anmeldung | Passkeys (WebAuthn mit Nutzerprüfung), optional TOTP |
| Nutzer-Wallet (Standard) | Schlüssel nur PRF-verschlüsselt auf dem Server, das Gerät signiert |
| Zahlungen aus Spielen | Passkey-Bestätigung; nur die für die Anfrage gebaute Transaktion erfüllt sie |
| Server-Geheimnisse | AES-256-GCM mit dem Master-Key |
| Agenten | gehashte Tokens mit Scopes und Limits |
| Browser | CSP und weitere Security-Header, Rate-Limits |

Orange-Bar ist **kein auditiertes Produkt**. Nur kleine Beträge verwenden.

## Betreiber-Checkliste

- [ ] `ORANGE_MASTER_KEY` als Secret gesetzt, `data/master.key` entfernt, `ORANGE_REQUIRE_MASTER_KEY=1`
- [ ] `ORANGE_TRUSTED_APPS` selbst gesetzt
- [ ] HTTPS; Proxy hängt `X-Forwarded-For` an und überschreibt keine Security-Header
- [ ] Node nur über den Proxy erreichbar (`ORANGE_BIND_HOST=127.0.0.1` oder Firewall)
- [ ] Jede App mit eigenem Login-Secret (`ORANGE_APP_LOGIN_SECRETS`), danach `ORANGE_APP_LOGIN_LEGACY=0` und das gemeinsame Secret löschen
- [ ] Apps auf Fragment-Modus umgestellt (`ORANGE_APP_LOGIN_FRAGMENT`)
- [ ] Admins geprüft (`npm run admin -- list`)
- [ ] Spiele prüfen Zahlungen zusätzlich on-chain
- [ ] Deploy-Secrets inkl. `DEPLOY_KNOWN_HOSTS` gesetzt
- [ ] `npm audit` regelmäßig laufen lassen
- [ ] Nach Update von alten Versionen: die ganze Checkliste in [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) durchgehen

## Master-Key rotieren

Nötig, wenn der Key geteilt wurde, unverschlüsselt in Backups lag oder jemand mit Zugriff das Team verlassen hat. **Server vorher stoppen.**

```bash
sudo systemctl stop orange-bar
ORANGE_MASTER_KEY=<alter-key> ORANGE_DB_PATH=<pfad-zur-db> npm run rotate-master-key -- --generate
```

Neuen Key als `ORANGE_MASTER_KEY` setzen, starten, testen. Erst dann das angelegte Backup und den alten Key löschen.

## Bekannte offene Punkte

- **Login-Attest in der URL:** Ohne Fragment-Modus kann es in Logs der App landen. Umstellung je App nötig.
- **Nutzernamen** sind bei der Registrierung erkennbar (bewusst so).
- **Spiel-Fork:** Vor dem Umstieg auf diesen Stand den Live-Stand sichern und vergleichen.
- **Passkey-Prüfung** steht an mehreren Stellen im Code, ein gemeinsamer Helfer fehlt.
- **CSP** erlaubt noch Inline-Styles; das Rate-Limit liegt nur im Speicher einer Instanz.

Anleitungen und behobene Lücken: [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md)
