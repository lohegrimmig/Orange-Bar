// Merchant-seitige x402-artige Paywall: antwortet ohne Zahlungsbeweis mit HTTP 402
// und den Zahlungsanforderungen (inkl. Einmal-Nonce), prüft einen mitgelieferten
// Beweis über den lokalen Facilitator (server/facilitator.js) und lässt ihn nur
// einmal passieren. Für eigene Routen gedacht, die IOTA-Zahlungen von Agenten
// annehmen wollen. Siehe docs/FACILITATOR.md.
//
// Retry-Header des Zahlers:
//   X-Payment-Digest     Tx-Digest der Zahlung an payTo
//   X-Payment-Nonce      Nonce aus der 402-Antwort
//   X-Payment-Signature  Personal-Message-Signatur des Tx-Absenders über
//                        "Orange-Bar x402 payment\nnonce:<nonce>\ndigest:<digest>"
import { settlePayment, issuePaymentNonce } from './facilitator.js';

const STATUS_BY_CODE = { replay: 409, pending: 425 };

/** Baut die 402-Antwort mit frischer Nonce. */
export function paymentRequired({ network, payTo, amountNanos, resource }) {
  const issued = issuePaymentNonce({ network, payTo, amountNanos, resource });
  if (!issued.ok) throw new Error(`Paywall falsch konfiguriert: ${issued.error}`);
  return {
    x402Version: 1,
    accepts: [{
      scheme: 'exact',
      network: `iota:${network}`,
      asset: 'IOTA',
      payTo,
      amountNanos: String(amountNanos),
      resource,
      nonce: issued.nonce,
      nonceExpiresAt: issued.expiresAt,
      proof: 'personal-message:Orange-Bar x402 payment\\nnonce:<nonce>\\ndigest:<digest>',
    }],
  };
}

/** Express-Middleware. `resource` identifiziert die geschützte Route (Replay-Kontext). */
export function paywall({ network, payTo, amountNanos, resource }) {
  return async (req, res, next) => {
    const digest = req.get('X-Payment-Digest');
    if (!digest) {
      return res.status(402).json(paymentRequired({ network, payTo, amountNanos, resource }));
    }
    const result = await settlePayment({
      network,
      digest,
      payTo,
      amountNanos,
      resource,
      nonce: req.get('X-Payment-Nonce'),
      signature: req.get('X-Payment-Signature'),
    });
    if (!result.ok) {
      const status = STATUS_BY_CODE[result.code] || 402;
      return res.status(status).json({ error: result.error, code: result.code });
    }
    req.payment = result;
    next();
  };
}
