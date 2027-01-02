import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';

const dir = mkdtempSync(join(tmpdir(), 'ob-did-'));
process.env.ORANGE_DB_PATH = join(dir, 't.db');
process.env.ORANGE_MASTER_KEY = '66'.repeat(32);

const { didKeyFromPublicKey } = await import('../server/identity/didkey.js');
const { resolveDidUniversal, iotaResolution } = await import('../server/identity/did-resolver.js');

test('did:key resolution document', async () => {
  const kp = new Ed25519Keypair();
  const did = didKeyFromPublicKey(kp.getPublicKey().toRawBytes());
  const res = await resolveDidUniversal(did);
  assert.equal(res.didDocument.id, did);
  assert.ok(res.didDocument.verificationMethod?.length);
});

test('did:key: publicKeyMultibase enthält das Präfix z und dekodiert zum Schlüssel', async () => {
  const kp = new Ed25519Keypair();
  const did = didKeyFromPublicKey(kp.getPublicKey().toRawBytes());
  const { didDocument } = await resolveDidUniversal(did);
  const [vm] = didDocument.verificationMethod;
  assert.equal(`did:key:${vm.publicKeyMultibase}`, did);
  assert.equal(vm.id, `${did}#${vm.publicKeyMultibase}`);
});

test('did:iota: didDocument ist das reine Dokument, Metadaten stehen daneben', () => {
  const doc = { id: 'did:iota:testnet:0x1' };
  const res = iotaResolution({ document: { doc, meta: { created: 'c', updated: 'u' } }, deactivated: false, network: 'testnet' });
  assert.deepEqual(res.didDocument, doc);
  assert.deepEqual(res.didDocumentMetadata, { created: 'c', updated: 'u', deactivated: false, network: 'testnet' });
});
