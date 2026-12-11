// Client-IP hinter Reverse-Proxy (nginx/Caddy/Docker) – Grundlage für das Rate-Limit.
//
// Ohne `trust proxy` sah Express nur die IP des Proxys: Alle Nutzer teilten sich ein
// Limit, ein einzelner Bot konnte Login/Registrierung für alle blockieren.
// Blind `trust proxy = true` wäre ebenso falsch: Dann könnte jeder per gefälschtem
// X-Forwarded-For bei jeder Anfrage eine neue IP vorgeben und das Limit umgehen.
//
// ORANGE_TRUST_PROXY:
//   (leer)            Standard: X-Forwarded-For nur auswerten, wenn der direkte Gegenüber
//                     lokal ist (loopback, linklocal, uniquelocal) – Proxy auf demselben
//                     Host oder im Docker-Netz. Direkt aus dem Internet: Header ignoriert.
//   0 | false | off   nie auswerten (Node hängt ohne Proxy direkt im Netz)
//   1, 2, …           Anzahl Proxy-Hops (z. B. Cloudflare → nginx → Node = 2)
//   IP/CIDR-Liste     z. B. "10.0.0.5, 173.245.48.0/20" (Express-Syntax)
//   true              allen vertrauen – nur, wenn Node garantiert nicht direkt erreichbar ist
import { isIPv6 } from 'node:net';

export const DEFAULT_TRUST_PROXY = 'loopback, linklocal, uniquelocal';

/** Wert für app.set('trust proxy', …) aus der Umgebung. */
export function trustProxyFromEnv(raw = process.env.ORANGE_TRUST_PROXY) {
  const v = String(raw ?? '').trim();
  if (!v) return DEFAULT_TRUST_PROXY;
  const lower = v.toLowerCase();
  if (['0', 'false', 'off', 'no'].includes(lower)) return false;
  if (['true', 'on', 'yes', 'all'].includes(lower)) return true;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

/** Klartext für den Start-Log. */
export function describeTrustProxy(setting) {
  if (setting === false) return 'aus – X-Forwarded-For wird ignoriert';
  if (setting === true) return '⚠️ alle Proxys vertraut – X-Forwarded-For ist fälschbar, falls Node direkt erreichbar ist';
  if (typeof setting === 'number') return `${setting} Proxy-Hop(s)`;
  if (setting === DEFAULT_TRUST_PROXY) return `lokale Proxys (${DEFAULT_TRUST_PROXY})`;
  return setting;
}

function expandIPv6(ip) {
  const [head, tail = ''] = ip.split('::');
  const h = head ? head.split(':') : [];
  const t = ip.includes('::') ? (tail ? tail.split(':') : []) : [];
  const fill = ip.includes('::') ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...fill, ...t].map((p) => p.padStart(4, '0'));
}

/**
 * Schlüssel fürs Rate-Limit: IPv4 (auch ::ffff:-gemappt) als Adresse,
 * IPv6 als /64-Präfix – ein Anschluss bekommt meist ein ganzes /64 und könnte
 * sonst beliebig viele Adressen durchprobieren.
 */
export function clientKey(ip) {
  let a = String(ip || '').trim();
  if (!a) return 'unknown';
  a = a.replace(/%.*$/, ''); // Zonen-ID (fe80::1%eth0)
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(a);
  if (mapped) return mapped[1];
  if (isIPv6(a)) return `${expandIPv6(a.toLowerCase()).slice(0, 4).join(':')}::/64`;
  return a;
}

/** Rate-Limit-Schlüssel einer Anfrage (nutzt req.ip nach trust proxy). */
export function clientIp(req) {
  return clientKey(req.ip);
}

/**
 * Warnt einmalig, wenn X-Forwarded-For ankommt, aber nicht ausgewertet wird –
 * typisch für einen Proxy auf einer öffentlichen IP (dann ORANGE_TRUST_PROXY setzen).
 */
export function proxyMisconfigWarning(log = console.warn) {
  let warned = false;
  return (req, _res, next) => {
    if (!warned && req.get('x-forwarded-for') && clientKey(req.ip) === clientKey(req.socket?.remoteAddress)) {
      warned = true;
      log(`[orange-bar] ⚠️  X-Forwarded-For von ${req.socket?.remoteAddress} wird nicht ausgewertet – alle Nutzer teilen sich das Rate-Limit dieses Proxys. ORANGE_TRUST_PROXY setzen (siehe docs/SECURITY.md).`);
    }
    next();
  };
}
