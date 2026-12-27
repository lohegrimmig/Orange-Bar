// Security-Header für alle Antworten (ohne Abhängigkeit; Werte bewusst an die App angepasst).
//
// Bewusst NICHT gesetzt:
//   - Cross-Origin-Opener-Policy: Der Popup-Modus des SDK braucht window.opener, um dem
//     Spiel per postMessage das Ergebnis zu melden – COOP würde diese Verbindung kappen.
//   - Cross-Origin-Resource-Policy: Spiele laden /sdk/orange-bar-sdk.js von fremden Origins.
//
// Bekannte Lockerungen der CSP:
//   - style-src 'unsafe-inline': style-Attribute in HTML/JS (geringes Risiko, Skripte bleiben strikt).
//   - img-src https:: NFT-Bilder liegen auf beliebigen Hosts (werden mit referrerpolicy=no-referrer geladen).
//
// ORANGE_HSTS: Sekunden für Strict-Transport-Security (Standard 15552000 = 180 Tage,
// 0 = aus). Gesendet nur über HTTPS (req.secure – hinter Proxys dank trust proxy korrekt).

/**
 * connectOrigins: freigegebene Apps, deren API die Wallet direkt abfragt (Mint, Signatur).
 * frameAncestors: Seiten, die die Wallet einbetten dürfen; leer = niemand.
 */
export const buildCsp = ({ connectOrigins = [], frameAncestors = [] } = {}) => [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self'",
  ["connect-src 'self'", ...connectOrigins].join(' '),
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  `frame-ancestors ${frameAncestors.length ? ["'self'", ...frameAncestors].join(' ') : "'none'"}`,
].join('; ');

export const CSP = buildCsp();

export const PERMISSIONS_POLICY = [
  'camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()',
  'publickey-credentials-get=(self)', 'publickey-credentials-create=(self)',
].join(', ');

export function hstsMaxAgeFromEnv(raw = process.env.ORANGE_HSTS) {
  const v = String(raw ?? '').trim();
  if (!v) return 15552000;
  return /^\d+$/.test(v) ? Number(v) : 15552000;
}

export function securityHeaders({ hstsMaxAge = hstsMaxAgeFromEnv(), connectOrigins = [], frameAncestors = [] } = {}) {
  const csp = buildCsp({ connectOrigins, frameAncestors });
  return (req, res, next) => {
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      // X-Frame-Options kennt keine Liste – mit Freigaben gilt nur frame-ancestors.
      ...(frameAncestors.length ? {} : { 'X-Frame-Options': 'DENY' }),
      // Kein Pfad/Query an Dritte (Zahlungs-IDs, Login-Parameter); same-origin bleibt vollständig.
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': PERMISSIONS_POLICY,
      'X-DNS-Prefetch-Control': 'off',
    });
    if (hstsMaxAge > 0 && req.secure) {
      res.set('Strict-Transport-Security', `max-age=${hstsMaxAge}`);
    }
    // API-Antworten (Salden, Adressen, Challenges) nie in Caches ablegen.
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  };
}
