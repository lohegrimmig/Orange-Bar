// DID Resolution (did:key lokal, did:iota über IdentityClient) — für walt.id & Dritte.
import { publicKeyFromDidKey } from './didkey.js';
import { resolveIotaDid } from './iota-did.js';
import { config } from '../config.js';

function didKeyDocument(did) {
  publicKeyFromDidKey(did);
  const multibase = did.slice('did:key:'.length); // inkl. Multibase-Präfix 'z'
  const vmId = `${did}#${multibase}`;
  const didDocument = {
    '@context': [
      'https://www.w3.org/ns/did/v1',
      'https://w3id.org/security/multikey/v1',
    ],
    id: did,
    verificationMethod: [{
      id: vmId,
      type: 'Multikey',
      controller: did,
      publicKeyMultibase: multibase,
    }],
    authentication: [vmId],
    assertionMethod: [vmId],
  };
  return wrapResolution(didDocument);
}

function wrapResolution(didDocument, extraMeta = {}) {
  return {
    '@context': 'https://w3id.org/did-resolution/v1',
    didDocument,
    didDocumentMetadata: { ...extraMeta },
    didResolutionMetadata: { contentType: 'application/did+json', retrieved: new Date().toISOString() },
  };
}

/** IOTA liefert { doc, meta } – Dritte erwarten in didDocument das reine DID-Dokument. */
export function iotaResolution({ document, deactivated, network }) {
  const { created, updated } = document.meta || {};
  return wrapResolution(document.doc, { created, updated, deactivated, network });
}

/** Percent-encoded oder plain DID → Resolution-Ergebnis (DID Core 1.0). */
export async function resolveDidUniversal(didString) {
  let did = String(didString || '').trim();
  try {
    did = decodeURIComponent(did);
  } catch { /* plain */ }
  if (!did.startsWith('did:')) throw new Error('Ungültiges DID.');
  if (did.startsWith('did:key:')) return didKeyDocument(did);
  if (did.startsWith('did:iota:')) {
    if (!config.identityIotaEnabled) throw new Error('did:iota-Auflösung ist deaktiviert.');
    return iotaResolution(await resolveIotaDid(did));
  }
  throw new Error(`DID-Methode nicht unterstützt: ${did.split(':')[1]}`);
}