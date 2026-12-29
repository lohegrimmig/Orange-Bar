🌐 [Deutsch](Facilitator) · **English** · [Español](Facilitator-Espanol)

For anyone who wants to accept IOTA payments from agents. The facilitator is **x402-like** and a **minimal prototype**. It never moves money: the payer sends directly to your address, Orange-Bar only checks the receipt.

## Flow

1. The agent calls your resource.
2. You answer with `402`: address, amount, network and a one-time **nonce** (valid for 10 minutes).
3. The agent pays directly to your address.
4. It calls again, with `X-Payment-Digest`, `X-Payment-Nonce` and `X-Payment-Signature`.
5. You check with `settle` and deliver.

The signature comes from the sender of the transaction, over:

```text
Orange-Bar x402 payment
nonce:<nonce>
digest:<digest>
```

This way it is not enough to copy someone else's digest from the chain. Each nonce and each digest is consumed exactly once.

## Protect your own route

```js
import { paywall } from './server/paywall.js';

app.get('/api/premium-data', paywall({
  network: 'testnet',
  payTo: '0x…',               // your address
  amountNanos: '10000000',    // 0.01 IOTA
  resource: '/api/premium-data',
}), (req, res) => res.json({ data: '…' }));
```

The middleware runs on the same instance (it uses that instance's database). Other servers use the HTTP endpoints `nonce`, `verify` and `settle` ([API Reference](API-Reference#facilitator)). `verify` checks without consuming.

## Try it out

Set `ORANGE_FACILITATOR_DEMO_PAYTO` to your address. Then `GET /api/facilitator/demo/resource` is available. Agents use the MCP tool `pay_for_resource` for it ([AI Agents](AI-Agents)).

## Limitations

- IOTA only, no stablecoin.
- Payer and recipient must be on the same network.
- Meant for individual small payments, not for subscriptions.
- Legally unclear: have it reviewed before using real value.

Details: [docs/FACILITATOR.md](https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/FACILITATOR.md) (German)
