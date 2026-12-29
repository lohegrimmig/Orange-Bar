🌐 [Deutsch](Sicherheit) · **English** · [Español](Seguridad)

## Model

| Area | Protection |
|---|---|
| Login | passkeys (WebAuthn with user verification), optional TOTP |
| User wallet (default) | keys on the server only PRF-encrypted, the device signs |
| Payments from games | passkey confirmation; only the transaction built for the request fulfils it |
| Server secrets | AES-256-GCM with the master key |
| Agents | hashed tokens with scopes and limits |
| Browser | CSP and further security headers, rate limits |

Orange-Bar is **not an audited product**. Use small amounts only.

## Operator checklist

- [ ] `ORANGE_MASTER_KEY` set as a secret, `data/master.key` removed, `ORANGE_REQUIRE_MASTER_KEY=1`
- [ ] `ORANGE_TRUSTED_APPS` set yourself
- [ ] HTTPS; the proxy appends `X-Forwarded-For` and does not overwrite security headers
- [ ] Node reachable only through the proxy (`ORANGE_BIND_HOST=127.0.0.1` or firewall)
- [ ] Every app with its own login secret (`ORANGE_APP_LOGIN_SECRETS`), then `ORANGE_APP_LOGIN_LEGACY=0` and delete the shared secret
- [ ] Apps switched to fragment mode (`ORANGE_APP_LOGIN_FRAGMENT`)
- [ ] Admins checked (`npm run admin -- list`)
- [ ] Games additionally check payments on-chain
- [ ] Deploy secrets incl. `DEPLOY_KNOWN_HOSTS` set
- [ ] Run `npm audit` regularly
- [ ] After updating from old versions: go through the whole checklist in [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (German)

## Rotate the master key

Necessary if the key was shared, was stored unencrypted in backups, or someone with access has left the team. **Stop the server first.**

```bash
sudo systemctl stop orange-bar
ORANGE_MASTER_KEY=<old-key> ORANGE_DB_PATH=<path-to-db> npm run rotate-master-key -- --generate
```

Set the new key as `ORANGE_MASTER_KEY`, start, test. Only then delete the backup that was created and the old key.

## Known open points

- **Login attestation in the URL:** without fragment mode it can end up in the app's logs. Each app has to be switched.
- **Usernames** can be detected at registration (intentionally so).
- **Game fork:** before switching to this version, back up and compare the live version.
- **Passkey verification** appears in several places in the code, a common helper is missing.
- **CSP** still allows inline styles; the rate limit only lives in the memory of one instance.

Guides and fixed gaps: [docs/SECURITY.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md) (German)
