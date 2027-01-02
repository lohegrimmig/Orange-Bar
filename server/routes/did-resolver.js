// Öffentliche DID-Auflösung (did:key, did:iota) — z. B. für walt.id Verifier-Policies.
import { Router } from 'express';
import { clientIp } from '../client-ip.js';
import { rateLimit } from '../ratelimit.js';
import { resolveDidUniversal } from '../identity/did-resolver.js';

export const didResolverRouter = Router();

didResolverRouter.get(
  '/1.1/identifiers/:did',
  rateLimit({ windowMs: 60_000, max: 60, key: (req) => `did-res:${clientIp(req)}` }),
  async (req, res) => {
    try {
      const result = await resolveDidUniversal(req.params.did);
      res.set('Content-Type', 'application/did+ld+json');
      res.json(result);
    } catch (err) {
      res.status(404).json({
        didResolutionMetadata: { error: 'notFound', message: err.message },
        didDocument: null,
        didDocumentMetadata: {},
      });
    }
  },
);