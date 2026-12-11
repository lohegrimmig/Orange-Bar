// Einfache Cookie-Sessions: zufälliges Token, HttpOnly-Cookie, Ablauf in DB.
import { randomBytes } from 'node:crypto';
import { insertSession, getSession, deleteSession, getUserById, now } from './db.js';
import { config } from './config.js';

const COOKIE = 'ob_session';
const COOKIE_PARTITIONED = 'ob_session_part';

/** Cookie-Attribute für create/clear — testbar und zentral für Embed-Modus. */
export function sessionCookieOptions(cfg = config) {
  const secure = cfg.origins.some((o) => o.startsWith('https://'));
  const path = cfg.httpBase || '/';
  // Immer Lax für die eigene Seite. SameSite=None; Partitioned wird auf dem
  // Handy verworfen, wenn die Wallet aus dem Spiel heraus geöffnet wurde:
  // der Login antwortet 200, jede folgende Anfrage ist „Nicht angemeldet.“
  return {
    httpOnly: true,
    secure,
    maxAge: cfg.sessionTtlSeconds * 1000,
    path,
    sameSite: 'lax',
  };
}

/** Zusätzliches Cookie nur für iframes (Cross-Site). */
export function partitionedSessionCookieOptions(cfg = config) {
  const base = sessionCookieOptions(cfg);
  if (!(cfg.sessionCrossSite && base.secure)) return null;
  return { ...base, sameSite: 'none', partitioned: true };
}

function sessionToken(req) {
  return req.cookies?.[COOKIE] || req.cookies?.[COOKIE_PARTITIONED] || '';
}

export function createSession(res, userId) {
  const token = randomBytes(32).toString('base64url');
  insertSession.run(token, userId, now() + config.sessionTtlSeconds);
  res.cookie(COOKIE, token, sessionCookieOptions());
  const part = partitionedSessionCookieOptions();
  if (part) res.cookie(COOKIE_PARTITIONED, token, part);
  return token;
}

export function destroySession(req, res) {
  const token = sessionToken(req);
  if (token) deleteSession.run(token);
  const { maxAge: _maxAge, ...clearOpts } = sessionCookieOptions();
  res.clearCookie(COOKIE, clearOpts);
  const part = partitionedSessionCookieOptions();
  if (part) {
    const { maxAge: _partMaxAge, ...partClear } = part;
    res.clearCookie(COOKIE_PARTITIONED, partClear);
  }
}

/** Middleware: hängt req.user an, wenn eine gültige Session existiert. */
export function sessionMiddleware(req, _res, next) {
  const token = sessionToken(req);
  if (token) {
    const s = getSession.get(token);
    if (s && s.expires_at > now()) {
      req.user = getUserById.get(s.user_id) || null;
    } else if (s) {
      deleteSession.run(token);
    }
  }
  next();
}

/** Middleware: blockt unauthentifizierte Anfragen. */
export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Nicht angemeldet.' });
  next();
}
