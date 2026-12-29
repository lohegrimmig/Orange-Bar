// Vorschau für Transaktionen, die eine freigegebene App zur Unterschrift vorlegt
// (public/app-connect.js). Der Probelauf bindet die Vorschau an das genannte Netzwerk:
// Eine Tx für ein anderes Netz scheitert dort und wird nicht unterschrieben.
import { Transaction } from '@iota/iota-sdk/transactions';
import { fromBase64, normalizeIotaAddress } from '@iota/iota-sdk/utils';

const fail = (message, code) => Object.assign(new Error(message), { status: 400, code });
const same = (a, b) => !!a && !!b && normalizeIotaAddress(a) === normalizeIotaAddress(b);

/**
 * @param {{ dryRunTransactionBlock: Function }} client
 * @returns {Promise<{calls: string[], transfers: boolean, sponsored: boolean, gasNanos: string,
 *   changes: {coinType: string, amount: string}[], objectsLost: string[]}>}
 * @throws {Error & {status?: number, code?: string}}
 */
export async function inspectAppTx(client, txBytesB64, address) {
  let bytes;
  let data;
  try {
    bytes = fromBase64(String(txBytesB64 || ''));
    data = Transaction.from(bytes).getData();
  } catch {
    throw fail('Ungültige Transaktionsdaten.', 'tx-invalid');
  }
  if (!same(data.sender, address)) throw fail('Die Transaktion gehört zu einer anderen Wallet.', 'tx-sender');

  const run = await client.dryRunTransactionBlock({ transactionBlock: bytes });
  const { status, gasUsed } = run.effects;
  if (status.status !== 'success') throw fail(`Der Probelauf ist fehlgeschlagen: ${status.error || 'unbekannt'}`, 'tx-dry-run');

  const gas = BigInt(gasUsed.computationCost) + BigInt(gasUsed.storageCost) - BigInt(gasUsed.storageRebate);
  return {
    calls: data.commands.filter((c) => c.MoveCall)
      .map(({ MoveCall: c }) => `${c.package}::${c.module}::${c.function}`),
    transfers: data.commands.some((c) => c.TransferObjects),
    sponsored: !!data.gasData.owner && !same(data.gasData.owner, address),
    gasNanos: gas.toString(),
    changes: (run.balanceChanges || [])
      .filter((c) => same(c.owner?.AddressOwner, address))
      .map(({ coinType, amount }) => ({ coinType, amount: String(amount) })),
    // Was die Wallet verlässt; Coins stehen schon in changes.
    objectsLost: (run.objectChanges || [])
      .filter((c) => ['transferred', 'deleted', 'wrapped'].includes(c.type) && same(c.sender, address)
        && !same(c.recipient?.AddressOwner, address) && !/^0x0*2::coin::Coin</.test(c.objectType || ''))
      .map((c) => c.objectType),
  };
}
