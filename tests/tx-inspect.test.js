import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '@iota/iota-sdk/transactions';
import { inspectAppTx } from '../server/tx-inspect.js';

const ME = '0x' + 'a'.repeat(64);
const OTHER = '0x' + 'b'.repeat(64);

async function txB64({ gasOwner } = {}) {
  const tx = new Transaction();
  tx.moveCall({ target: `0x${'1'.repeat(64)}::pool::place_bet`, arguments: [tx.pure.u64(1)] });
  tx.setSender(ME);
  if (gasOwner) tx.setGasOwner(gasOwner);
  tx.setGasPrice(1000);
  tx.setGasBudget(5_000_000);
  tx.setGasPayment([{ objectId: '0x' + 'c'.repeat(64), version: '3', digest: '1'.repeat(32) }]);
  return Buffer.from(await tx.build()).toString('base64');
}

const client = (over = {}) => ({
  dryRunTransactionBlock: async () => ({
    effects: {
      status: { status: 'success' },
      gasUsed: { computationCost: '1000', storageCost: '500', storageRebate: '200' },
    },
    balanceChanges: [
      { owner: { AddressOwner: ME }, coinType: '0x2::iota::IOTA', amount: '-1300' },
      { owner: { AddressOwner: OTHER }, coinType: '0x2::iota::IOTA', amount: '99' },
    ],
    objectChanges: [
      { type: 'transferred', sender: ME, recipient: { AddressOwner: OTHER }, objectType: '0x5::nft::Nft' },
      { type: 'transferred', sender: ME, recipient: { AddressOwner: ME }, objectType: '0x5::nft::Mine' },
      { type: 'deleted', sender: ME, objectType: '0x2::coin::Coin<0x2::iota::IOTA>' },
    ],
    ...over,
  }),
});

test('Vorschau nennt Aufrufe, Gebühr, eigenes Guthaben und abgegebene Objekte', async () => {
  assert.deepEqual(await inspectAppTx(client(), await txB64(), ME), {
    calls: [`0x${'1'.repeat(64)}::pool::place_bet`],
    transfers: false,
    sponsored: false,
    gasNanos: '1300',
    changes: [{ coinType: '0x2::iota::IOTA', amount: '-1300' }],
    objectsLost: ['0x5::nft::Nft'],
  });
  assert.equal((await inspectAppTx(client(), await txB64({ gasOwner: OTHER }), ME)).sponsored, true);
});

test('Fremder Absender, kaputte Daten und gescheiterter Probelauf werden abgelehnt', async () => {
  const never = { dryRunTransactionBlock: () => assert.fail('kein Probelauf erwartet') };
  await assert.rejects(inspectAppTx(never, await txB64(), OTHER), { code: 'tx-sender', status: 400 });
  await assert.rejects(inspectAppTx(never, 'kaputt', ME), { code: 'tx-invalid', status: 400 });
  const failing = client({ effects: { status: { status: 'failure', error: 'abort 3' }, gasUsed: {} } });
  await assert.rejects(inspectAppTx(failing, await txB64(), ME), { code: 'tx-dry-run', message: /abort 3/ });
});
