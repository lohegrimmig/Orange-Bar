🌐 [Deutsch](FAQ) · **English** · [Español](Preguntas-Frecuentes)

## My device cannot create a wallet (no PRF)

Passkeys alone are not enough in the default mode, **PRF** is needed. If it is missing on the PC, the login page shows a notice at the very top with a QR code for your phone. Options:

- Open the page on your phone (Safari from iOS 18 or a current Chrome).
- Update Windows to 24H2 or newer.
- Use the IOTA Wallet extension on the PC.
- Ask the operator about [custodial mode](Wallet-Modes).

## Do I have to confirm twice?

This can happen when creating the account, especially on the iPhone. That is normal.

## "No matching passkey"

Check the username, or leave the field empty and pick a passkey on this device.

## "Not enough balance for the amount plus gas"

The network fee is added to the amount. Top up your balance – for game payments there may be "Get gas".

## My balance is gone

Check the **network** (top right). The address is the same everywhere, balance and NFTs are not.

## "No encrypted key for this passkey on this device"

You are using a passkey for which no wallet key is stored. Use the passkey you created the wallet with. Enable the other one under *More → Your devices & passkeys* with "Enable sending". See [Recovery](Getting-Started#recovery).

## I lost my passkey

If you have another passkey that can send, sign in with it. If you backed up the private key, import it into the IOTA Wallet. If you want to keep using Orange-Bar, create a new account **without** import and send your balance from the IOTA Wallet to the new address. An import into a new account on the same Orange-Bar is rejected ("Für dieses Wallet gibt es hier schon ein Konto" – there is already an account for this wallet here). Without a passkey that can send and without the key, the balance is gone in the default mode.

## After an update I see the old interface

Close the tab or app **completely** and reopen it. If that does not help, delete the website data.

## Game: "Diese Herkunft ist für das Projekt nicht freigegeben"

(This origin is not approved for the project.) The address on the project must match exactly: with `https://`, without a path.

## Game: "Projekt-ID oder Secret falsch"

(Project ID or secret wrong.) Generate a "New secret" on the project and put it on your server.

## Game: after paying, the player stays in the wallet

In redirect mode the return address must be on the project or in `ORANGE_TRUSTED_APPS`.

## "This app is not approved for this wallet"

The operator must add the app to `ORANGE_TRUSTED_APPS` and restart the wallet.

## Server does not start because of the master key

In production no key is generated: set `ORANGE_MASTER_KEY`. If the key does not match the data, use the original key.

## Should I self-host Orange-Bar?

Usually not. Users and games get by with [wallet.mintlylab.com](https://wallet.mintlylab.com). When it is worth it is described under [Self-Hosting](Self-Hosting#is-it-worth-it-for-you).
