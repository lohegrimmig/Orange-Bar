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
const { resolveDidUniversal } = await import('../server/identity/did-resolver.js');

test('did:key resolution document', async () => {
  const kp = new Ed25519Keypair();
  const did = didKeyFromPublicKey(kp.getPublicKey().toRawBytes());
  const res = await resolveDidUniversal(did);
  assert.equal(res.didDocument.id, did);
  assert.ok(res.didDocument.verificationMethod?.length);
});