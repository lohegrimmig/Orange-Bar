import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marketPayload } from '../server/ilf-marketplace.js';
const address = '0x' + 'ab'.repeat(32), stage = 's'.repeat(43);
test('rejects untrusted origins and deceptive URLs before fetching', async () => {
  for (const engine of ['https://evil.test', 'https://ilf.assistentenplanung.de/other', 'https://evil.test@ilf.assistentenplanung.de', 'https://ilf.assistentenplanung.de?x=y']) {
    await assert.rejects(marketPayload(engine, stage, address));
  }
});
test('binds payload to wallet and explicit chain; redirects are forbidden', async () => {
  const original = globalThis.fetch;
  let data = {owner: address, action: 'buy', chain: 'iota:testnet'};
  globalThis.fetch = async (url, opts) => {
    assert.equal(opts.redirect, 'error'); assert.ok(String(url).includes('/api/marketplace/chain/stages/'));
    return {ok: true, json: async () => data};
  };
  try {
    assert.equal((await marketPayload('https://ilf.assistentenplanung.de', stage, address)).chain, 'iota:testnet');
    data = {...data, owner: 'wrong'}; await assert.rejects(marketPayload('https://ilf.assistentenplanung.de', stage, address));
    data = {...data, owner: address, chain: 'other'}; await assert.rejects(marketPayload('https://ilf.assistentenplanung.de', stage, address));
  } finally {globalThis.fetch = original;}
});
