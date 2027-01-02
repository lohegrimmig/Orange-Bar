// Blockchain-Attrappe für die Aussteller-Seite: echte DID-Dokumente und echte Signaturprüfung,
// nur ohne Knoten. Auch als `node --import` für den Browser-Test nutzbar.
import { Ed25519PublicKey } from '@iota/iota-sdk/keypairs/ed25519';
import * as wasm from '@iota/identity-wasm/node/index.js';
import { getWalletByUser } from '../../server/db.js';
import { issuerSource } from '../../server/identity/iota-issuer.js';
import { chain } from '../../server/identity/member-issuer.js';
import { addRevocationService } from '../../server/identity/iota-create.js';

export const state = { docs: new Map(), pending: new Map(), owners: new Map(), txs: 0, offline: false, lag: false };
let n = 0;

function queue(userId, apply) {
  const { address, public_key: key } = getWalletByUser.get(userId);
  const txBytesB64 = Buffer.from(`fake-tx-${++n}`.padEnd(40, '.')).toString('base64');
  state.pending.set(txBytesB64, { key: new Ed25519PublicKey(new Uint8Array(key)), apply: () => apply(address, key) });
  return { txBytesB64, address };
}

issuerSource.resolve = async (did) => {
  if (state.offline) throw new Error('fetch failed');
  const json = state.docs.get(did);
  if (!json) throw new Error('DID nicht gefunden');
  return { doc: wasm.IotaDocument.fromJSON(json), deactivated: false };
};
chain.prepareCreate = async (userId) => queue(userId, (address, key) => {
  const did = `did:iota:testnet:0x${String(++n).padStart(64, '0')}`;
  const id = wasm.IotaDID.parse(did);
  const doc = wasm.IotaDocument.newWithId(id);
  const jwk = wasm.Jwk.fromJSON({ kty: 'OKP', crv: 'Ed25519', x: Buffer.from(key).toString('base64url') });
  doc.insertMethod(wasm.VerificationMethod.newFromJwk(id, jwk, 'key-1'), wasm.MethodScope.VerificationMethod());
  addRevocationService(wasm, doc);
  state.docs.set(did, doc.toJSON());
  state.owners.set(address, [...(state.owners.get(address) || []), did]);
});
chain.prepareUpdate = async (userId, _network, did, mutate) => {
  const { doc } = await issuerSource.resolve(did);
  mutate(doc, wasm);
  return queue(userId, () => state.docs.set(did, doc.toJSON()));
};
chain.submit = async (_network, txBytesB64, signatureB64) => {
  const tx = state.pending.get(txBytesB64);
  if (!tx || !await tx.key.verifyTransaction(new Uint8Array(Buffer.from(txBytesB64, 'base64')), signatureB64)) {
    throw new Error('Signatur ungültig');
  }
  state.pending.delete(txBytesB64);
  state.txs++;
  tx.apply();
  return { status: 'success', digest: 'fake' };
};
chain.controlledDids = async (_network, address) => (state.lag ? [] : state.owners.get(address) || []);
