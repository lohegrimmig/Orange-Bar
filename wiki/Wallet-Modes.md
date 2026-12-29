🌐 [Deutsch](Wallet-Modi) · **English** · [Español](Modos-de-Wallet)

Orange-Bar has two operating modes. The operator sets one for the whole instance.

| | Non-custodial (default) | Custodial (opt-in) |
|---|---|---|
| Activation | set nothing | `ORANGE_CUSTODIAL_MODE=1` |
| Who signs | your device | the server, after passkey confirmation |
| Server can read the user key | no | yes |
| Passkey PRF required | yes | no |
| Signatures for [your own apps in a popup](Integrate-Your-App#popup-access-for-your-own-apps) | yes | only after switching to self-custody |

## Non-custodial: PRF self-custody

- When you create the account, your device derives the wallet key from the passkey via the WebAuthn **PRF** extension (or takes your imported key).
- The server only holds an **encrypted** copy, which it cannot open without your passkey.
- To send, the server builds the transaction and your device signs it locally.
- If you lose your passkey **and** your key backup, the funds are gone.

## Custodial

- The server generates the key and stores it encrypted (AES-256-GCM with the master key).
- The app shows warning banners, the server warns at startup.
- ⚠️ In the EU this may require a **MiCA CASP licence**. See [Legal and Compliance](Legal-and-Compliance).

## Switching to self-custody

Possible in custodial mode and for legacy accounts on a non-custodial instance (there, sending is blocked until the switch):

1. Turn on *More → Security → Self-custody* and confirm.
2. The server hands out the key once, your device encrypts it with PRF.
3. The server **deletes** its copy. This cannot be undone.

**Gas stations** (Barkeeper projects and [agent stations](AI-Agents)) are server-side wallets in both modes. They belong to the project or account owner and are not the user wallet.

Details: [docs/CUSTODIAL.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/CUSTODIAL.md) (German)
