// Start-Hinweise zur walt.id-Anbindung (keine Secrets).
import { config } from '../config.js';
import { isWaltidIssuerConfigured } from './waltid-client.js';
import { isWaltidVerifierConfigured } from './waltid-verifier-client.js';

export function logWaltidIntegrationHints() {
  const issuer = isWaltidIssuerConfigured();
  const verifier = isWaltidVerifierConfigured();
  if (!issuer && !verifier) return;
  const bits = [];
  if (issuer) bits.push(`Issuer ${config.waltidIssuerBaseUrl}`);
  if (verifier) bits.push(`Verifier ${config.waltidVerifierBaseUrl}`);
  console.log(`[orange-bar] walt.id: ${bits.join(' · ')}`);
  if (config.waltidDevOffers) {
    const local = config.rpId === 'localhost' || config.rpId === '127.0.0.1';
    if (!local) {
      console.warn('[orange-bar] ⚠️  ORANGE_WALTID_DEV=1 auf Nicht-Localhost-RP — Test-Offer/VP nur für Entwicklung freigegeben.');
    }
  }
  if (issuer || verifier) {
    console.log('[orange-bar] walt.id E2E-Anleitung: docs/INTEGRATION_IOTA_WALTID.md');
  }
}