// Facilitator-API (x402-artig, verify-only) für Merchants/Resource-Server, die
// IOTA-Zahlungen von Agenten annehmen wollen. Kein Custody: der Facilitator bewegt
// nie Assets, er liest nur die Chain und bestätigt/verbraucht einen Zahlungsbeweis.
// Siehe docs/FACILITATOR.md.
import { Router } from 'express';
import { verifyPayment, settlePayment, issuePaymentNonce } from '../facilitator.js';
import { paywall } from '../paywall.js';
import { config } from '../config.js';
import { rateLimit } from '../ratelimit.js';

export const facilitatorRouter = Router();

facilitatorRouter.get('/supported', (_req, res) => {
  res.json({
    kinds: config.iotaNetworks.map((network) => ({
      scheme: 'exact',
      network: `iota:${network}`,
      asset: 'IOTA',
    })),
  });
});

function readPaymentBody(req, res) {
  const { network, digest, payTo, amountNanos, nonce, signature } = req.body || {};
  if (!config.iotaNetworks.includes(network)) {
    res.status(400).json({ error: 'Unbekanntes Netzwerk.' });
    return null;
  }
  return { network, digest, payTo, amountNanos, nonce, signature, resource: req.body?.resource || null };
}

// Merchant fordert für eine konkrete Zahlung eine Einmal-Nonce an und reicht sie
// in seiner 402-Antwort an den Zahler weiter. verify/settle akzeptieren nur
// Beweise mit dieser Nonce und der Signatur des Tx-Absenders.
facilitatorRouter.post('/nonce', rateLimit({ windowMs: 60_000, max: 60 }), (req, res) => {
  const { network, payTo, amountNanos, resource } = req.body || {};
  const result = issuePaymentNonce({ network, payTo, amountNanos, resource: resource || null });
  if (!result.ok) return res.status(400).json({ error: result.error, code: result.code });
  res.status(201).json({ nonce: result.nonce, expiresAt: result.expiresAt });
});

facilitatorRouter.post('/verify', rateLimit({ windowMs: 60_000, max: 120 }), async (req, res) => {
  const body = readPaymentBody(req, res);
  if (!body) return;
  const result = await verifyPayment(body);
  res.json({ isValid: result.ok, error: result.ok ? undefined : result.error, code: result.code });
});

facilitatorRouter.post('/settle', rateLimit({ windowMs: 60_000, max: 120 }), async (req, res) => {
  const body = readPaymentBody(req, res);
  if (!body) return;
  const result = await settlePayment(body);
  if (!result.ok) {
    const status = result.code === 'replay' ? 409
      : result.code === 'notfound' ? 404
      : result.code === 'pending' ? 425
      : 400;
    return res.status(status).json({ success: false, error: result.error, code: result.code });
  }
  res.json({ success: true, digest: result.digest, network: result.network, payer: result.payer });
});

// Demo-Merchant-Route: nur aktiv, wenn eine Empfänger-Adresse konfiguriert ist
// (ORANGE_FACILITATOR_DEMO_PAYTO). Zeigt den vollen 402 → zahlen → freischalten-Flow.
if (config.facilitatorDemoPayTo) {
  facilitatorRouter.get(
    '/demo/resource',
    paywall({
      network: config.iotaNetwork,
      payTo: config.facilitatorDemoPayTo,
      amountNanos: config.facilitatorDemoAmountNanos,
      resource: '/api/facilitator/demo/resource',
    }),
    (_req, res) => {
      res.json({ content: 'Bezahlter Inhalt – danke für die Zahlung!', paidAt: Date.now() });
    },
  );
}
