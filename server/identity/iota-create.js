// did:iota erzeugen: Dokument bauen, Tx-Bytes für Client-Signatur vorbereiten.
import { toBase64 } from '@iota/iota-sdk/utils';
import { Ed25519KeypairSigner } from '@iota/iota-interaction-ts/node/test_utils/ed_25519_keypair_signer.js';
import { getClient, loadKeypair, getAddress, isSelfCustody } from '../wallet.js';
import { config } from '../config.js';
import { getWalletByUser, getUserIotaDid } from '../db.js';
import { mapIdentityNetwork } from './iota-network.js';
import { prepareSignerFromWallet } from './iota-signer.js';

let wasmInit;
async function idWasm() {
  if (!wasmInit) {
    wasmInit = import('@iota/identity-wasm/node/index.js');
  }
  return wasmInit;
}

function assertCanCreate(userId, network) {
  mapIdentityNetwork(network === 'mainnet' ? 'mainnet' : network);
  if (!config.identityIotaEnabled) throw new Error('IOTA-DIDs sind auf dieser Instanz deaktiviert.');
  if (network === 'mainnet' && !config.identityAllowMainnetWrite) {
    throw new Error('Mainnet-DIDs sind auf dieser Instanz nicht freigegeben (ORANGE_IDENTITY_ALLOW_MAINNET).');
  }
  const row = getUserIotaDid.get(userId, network);
  if (row?.status === 'active') throw new Error('Für dieses Netzwerk existiert bereits eine IOTA-DID.');
}

/** Unveröffentlichtes DID-Dokument aus Wallet-Pubkey (Verification Method). */
export async function buildUnpublishedDocument(publicKeyBytes, network) {
  const wasm = await idWasm();
  const client = getClient(network);
  const chain = await client.getChainIdentifier();
  const jwk = wasm.Jwk.fromJSON({
    kty: 'OKP',
    crv: 'Ed25519',
    x: Buffer.from(publicKeyBytes).toString('base64url'),
  });
  const doc = new wasm.IotaDocument(chain);
  const placeholder = wasm.IotaDID.placeholder(chain);
  const vm = wasm.VerificationMethod.newFromJwk(placeholder, jwk, 'key-1');
  doc.insertMethod(vm, wasm.MethodScope.VerificationMethod());
  return { wasm, doc, chain };
}

/**
 * Tx-Bytes zum Anlegen einer on-chain Identity (Sender = Wallet-Adresse).
 * @returns {Promise<{ txBytesB64: string, network: string, address: string }>}
 */
export async function prepareCreateIdentityTx(userId, network) {
  assertCanCreate(userId, network);
  const wallet = getWalletByUser.get(userId);
  if (!wallet?.public_key?.length) {
    throw new Error('Kein Wallet-Public-Key — zuerst Wallet anlegen.');
  }
  const address = getAddress(userId);
  const pub = new Uint8Array(wallet.public_key);
  const { wasm, doc } = await buildUnpublishedDocument(pub, network);

  const client = getClient(network);
  const readOnly = await wasm.IdentityClientReadOnly.create(client);

  const signer = isSelfCustody(userId)
    ? prepareSignerFromWallet(pub, address)
  : new Ed25519KeypairSigner((() => {
      const kp = loadKeypair(userId);
      if (!kp) throw new Error('Custodial-Wallet-Schlüssel nicht verfügbar.');
      return kp;
    })());

  const ic = await wasm.IdentityClient.create(readOnly, signer);
  const tb = ic.createIdentity(doc).controller(address, 1n).finish();
  const built = await tb.build(ic);
  const txBytes = Array.isArray(built) ? built[0] : built?.[0];
  if (!(txBytes instanceof Uint8Array) || !txBytes.length) {
    throw new Error('Identity-Transaktion konnte nicht gebaut werden.');
  }
  return { txBytesB64: toBase64(txBytes), network, address };
}

/** Nach erfolgreicher Tx: DID(s) des Nutzers auf dem Netzwerk ermitteln. */
export async function resolveControlledDidForUser(network, address, previousDids = []) {
  const wasm = await idWasm();
  const client = getClient(network);
  const readOnly = await wasm.IdentityClientReadOnly.create(client);
  const current = await readOnly.didsControlledBy(address);
  const prev = new Set(previousDids.map((d) => String(d)));
  const added = current.filter((d) => !prev.has(d.toString()));
  const pick = added.length === 1 ? added[0] : (current.length === 1 ? current[0] : null);
  if (!pick) {
    throw new Error('Neue IOTA-DID konnte nach der Transaktion nicht eindeutig ermittelt werden.');
  }
  const didStr = pick.toString();
  const doc = await readOnly.resolveDid(pick);
  return { did: didStr, document: doc.toJSON() };
}