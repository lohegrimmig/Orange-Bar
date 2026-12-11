// Rückleitungs-Ziele für Deep-Links (?pay=…&return=…, ?verify=…&return=…).
//
// Früher übernahm die App `return` ungeprüft – die Wallet-Domain war damit ein
// offener Redirect (Phishing: „wallet.example/?pay=<abgelaufene-id>&return=https://böse“
// leitete sofort weiter). Jetzt entscheidet der Server, und zwar nur anhand von Listen,
// die Betreiber oder Barkeeper kontrollieren:
//   - die eigenen Origins der Wallet (ORANGE_ORIGINS)
//   - ORANGE_TRUSTED_APPS
//   - allowed_origins des Projekts, an das die Anfrage gebunden ist (nicht leer)
// Die bei der Anfrage gespeicherte `origin` zählt bewusst NICHT: Sie stammt aus dem
// Origin-Header und lässt sich außerhalb eines Browsers beliebig setzen.
import { config } from './config.js';
import { normalizeOrigin } from './projects.js';

const MAX_LEN = 2048;

/** Erlaubte Rückleitungs-Origins für eine Anfrage (optional mit Projekt). */
export function allowedReturnOrigins(project = null) {
  const list = [...config.origins, ...config.trustedAppOrigins];
  if (project) {
    try { list.push(...JSON.parse(project.allowed_origins || '[]')); } catch { /* kaputtes JSON ignorieren */ }
  }
  return new Set(list.map(normalizeOrigin).filter(Boolean));
}

/**
 * Prüft eine Rückleitungs-URL. Gibt die normalisierte URL zurück oder null.
 * Nur absolute http(s)-URLs ohne Zugangsdaten, deren Origin erlaubt ist.
 */
export function checkReturnUrl(raw, project = null) {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_LEN) return null;
  let url;
  try { url = new URL(raw); } catch { return null; } // relativ oder kaputt → nein
  if (!/^https?:$/.test(url.protocol)) return null;
  if (url.username || url.password) return null;
  if (!allowedReturnOrigins(project).has(url.origin)) return null;
  return url.href;
}

/** Antwortfelder für GET …/request/:id?return=… */
export function returnUrlFields(req, project) {
  const raw = req.query?.return;
  if (raw == null || raw === '') return {};
  const returnUrl = checkReturnUrl(String(raw), project);
  return returnUrl ? { returnUrl } : { returnUrl: null, returnRejected: true };
}
