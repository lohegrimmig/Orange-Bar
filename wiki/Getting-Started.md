🌐 [Deutsch](Erste-Schritte) · **English** · [Español](Primeros-Pasos)

For users. Open **[wallet.mintlylab.com](https://wallet.mintlylab.com)**. The hosted Orange-Bar runs there, you do not have to run anything yourself. If someone runs their own Orange-Bar, you get the address from them. Accounts are only ever valid for the address under which you created them.

## Create a wallet

1. Open the wallet and choose a **username** (3–32 characters: a–z, 0–9, dot, underscore, hyphen).
2. Tap **"Create account with passkey"** and confirm with face, fingerprint or device code.
3. You may have to confirm once more ("Confirm once more"). On the iPhone this is normal.

In the default mode your device must support **passkey PRF**. The login screen checks this and shows you the result. If it does not work, see the [FAQ](FAQ-English).

**Use an existing IOTA wallet:** Before creating the account, expand "Use an existing IOTA wallet (optional)" and paste the private key (`iotaprivkey1…`, Ed25519 only). The address stays the same. This only works for a **new** account.

**Install as an app:** Android: "Add to Home screen". iPhone: Share → "Add to Home Screen".

## Sign in

Tap **"I already have a passkey"**. If no passkey matches, check the username, or leave the field empty and pick a passkey on this device.

## Receive and send

- **Receive:** The tab shows your address with a QR code, to copy or share.
- **Send:** choose **IOTA** or **NFT** at the top, enter the destination address (and amount), **"Confirm with passkey & send"**.
- You need some balance for the network fee (gas).
- **Network:** pill at the top right or *More → Network*. On Testnet the money is only for trying things out. **Mainnet is real IOTA.**

## NFTs

- In the **NFTs** tab, tap an NFT to send it (or via **Send → NFT**).
- **Destroy:** tick "Send to burn address (destroy NFT)". The wallet asks once more.
- **Destroy several:** "Destroy several …", mark up to 50 NFTs, "Destroy marked NFTs".

⚠️ Destroyed NFTs are gone **for good**.

## Phone and PC

If your PC cannot use a passkey with PRF, use the **IOTA Wallet** browser extension there (Chrome, Edge, Brave). That way you have the same address on both:

- **From Orange-Bar to the PC:** *More → Security → "Show private key"* and import it into the IOTA Wallet.
- **From the IOTA Wallet to Orange-Bar:** paste its private key when creating a new account (see above).

⚠️ Anyone who has your private key can empty your whole wallet – even without a passkey. Never share it, do not take a screenshot.

## Recovery

**Back up your wallet before something happens.** In the default mode the server cannot restore it.

- **Synced passkey** (e.g. via iCloud Keychain, Bitwarden or Proton Pass): whether it arrives on your new device and can do PRF there depends on the device and the passkey store.
- **Keep your private key safe** (see above). With it you can get back to your balance through the IOTA Wallet. It cannot be imported into a new account on the **same** Orange-Bar as long as the old account exists there: each address can belong to only one account there.
- **Additional passkey** (*More → Your devices & passkeys → "＋ Add another device"*): confirm with the new passkey and with one that can already send. After that the new one can send too, if it supports PRF. If the list says **"Can only sign in, not send yet"**, tap **"Enable sending"**. You still need the old passkey for this, so do it in good time. The last passkey, and the only one that can send, cannot be removed.

## Two-factor (2FA)

*More → Security → Two-factor authentication*: scan the QR code with an authenticator app (e.g. Google Authenticator, Aegis, 1Password) and enter the first code. After that every login also needs the code. To turn it off you need a current code.

## Notifications

*More → Security → Notifications*: push to your device when a payment arrives.
