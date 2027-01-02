// did:iota erzeugen: Dokument bauen, Tx-Bytes für Client-Signatur vorbereiten.
import { toBase64 } from '@iota/iota-sdk/utils';
import { Transaction } from '@iota/iota-sdk/transactions';
import { getClient, getAddress } from '../wallet.js';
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

function assertCanWrite(network) {
  mapIdentityNetwork(network === 'mainnet' ? 'mainnet' : network);
  if (!config.identityIotaEnabled) throw new Error('IOTA-DIDs sind auf dieser Instanz deaktiviert.');
  if (network === 'mainnet' && !config.identityAllowMainnetWrite) {
    throw new Error('Mainnet-DIDs sind auf dieser Instanz nicht freigegeben (ORANGE_IDENTITY_ALLOW_MAINNET).');
  }
}

function assertCanCreate(userId, network) {
  assertCanWrite(network);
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

/** Nur lesender Signer: Signiert wird ausschließlich auf dem Gerät des Nutzers. */
async function readOnlyIdentityClient(wasm, userId, network) {
  const wallet = getWalletByUser.get(userId);
  if (!wallet?.public_key?.length) throw new Error('Kein Wallet-Public-Key — zuerst Wallet anlegen.');
  // IdentityClient.create verbraucht das Read-only-Objekt: nie wiederverwenden (Absturz im WASM).
  const readOnly = await wasm.IdentityClientReadOnly.create(getClient(network));
  return wasm.IdentityClient.create(readOnly, prepareSignerFromWallet(new Uint8Array(wallet.public_key), wallet.address));
}

/** TransactionBuilder.build() will sofort signieren – deshalb nur den Inhalt nehmen und mit dem SDK bauen. */
async function unsignedTxBytes(wasm, tx, network, sender) {
  const client = getClient(network);
  const ptb = await tx.buildProgrammableTransaction(await wasm.IdentityClientReadOnly.create(client));
  const transaction = Transaction.fromKind(new Uint8Array([0, ...ptb])); // 0 = ProgrammableTransaction
  transaction.setSender(sender);
  return toBase64(await transaction.build({ client }));
}

/**
 * Tx-Bytes zum Anlegen einer on-chain Identity (Sender = Wallet-Adresse).
 * @param {{revocation?: boolean}} [opts] revocation: leere Sperrliste gleich mit anlegen (Aussteller)
 * @returns {Promise<{ txBytesB64: string, network: string, address: string }>}
 */
export async function prepareCreateIdentityTx(userId, network, { revocation = false } = {}) {
  assertCanCreate(userId, network);
  const address = getAddress(userId);
  const wallet = getWalletByUser.get(userId);
  if (!wallet?.public_key?.length) throw new Error('Kein Wallet-Public-Key — zuerst Wallet anlegen.');
  const { wasm, doc, chain } = await buildUnpublishedDocument(new Uint8Array(wallet.public_key), network);
  if (revocation) addRevocationService(wasm, doc, wasm.IotaDID.placeholder(chain));
  const ic = await readOnlyIdentityClient(wasm, userId, network);
  const { transaction } = ic.createIdentity(doc).controller(address, 1n).finish();
  return { txBytesB64: await unsignedTxBytes(wasm, transaction, network, address), network, address };
}

export const REVOCATION_FRAGMENT = 'revocation';
export function addRevocationService(wasm, doc, did = doc.id()) {
  doc.insertService(new wasm.RevocationBitmap().toService(did.join(`#${REVOCATION_FRAGMENT}`)));
}

/**
 * Tx-Bytes zum Ändern des eigenen DID-Dokuments (z. B. Sperrliste).
 * @param {(doc: object, wasm: object) => void} mutate ändert das aktuelle Dokument
 */
export async function prepareUpdateIdentityTx(userId, network, did, mutate) {
  assertCanWrite(network);
  const wasm = await idWasm();
  const address = getAddress(userId);
  const ic = await readOnlyIdentityClient(wasm, userId, network);
  const readOnly = await wasm.IdentityClientReadOnly.create(getClient(network));
  const identity = await wasm.OnChainIdentity.getById(wasm.IotaDID.parse(did).tag(), readOnly);
  const token = await identity.getControllerToken(ic);
  if (!token) throw new Error('Deine Wallet darf diese IOTA-DID nicht ändern.');
  const doc = identity.didDocument();
  mutate(doc, wasm);
  const { transaction } = identity.updateDidDocument(doc, token);
  return { txBytesB64: await unsignedTxBytes(wasm, transaction, network, address), network, address };
}

/** Alle DIDs, die diese Adresse auf dem Netzwerk steuert. */
export async function listControlledDids(network, address) {
  const wasm = await idWasm();
  const readOnly = await wasm.IdentityClientReadOnly.create(getClient(network));
  return (await readOnly.didsControlledBy(address)).map((d) => d.toString());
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