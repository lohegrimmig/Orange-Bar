// App-Login für fremde Spiele über ein Barkeeper-Projekt – ohne Eintrag in der .env.
//
//   Spiel  → Wallet: /?app_login=1&project=<id>&return=<url>&state=<zufall>
//   Wallet → Spiel:  <return>?ob_login=1&ob_code=<einmal-code>&ob_state=<zufall>
//   Spiel-SERVER → Wallet: POST /api/app-login/token { projectId, secret, code } → { address }
//
// Die Adresse steht bewusst nicht in der Rückleitung: Nur wer das Projekt-Secret kennt,
// bekommt sie, und nur einmal pro Code. `state` prüft das SDK im Browser des Spielers.
import { randomBytes, createHash } from 'node:crypto';
import { getProject, countProjectLogin, insertChallenge, getChallenge, deleteChallenge, now } from './db.js';
import { normalizeOrigin, verifyProjectSecret } from './projects.js';

export const LOGIN_CODE_TTL = 120; // Sekunden
const KIND = 'project-login-code';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const codeId = (code) => 'plc_' + createHash('sha256').update(code).digest('hex');

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * Prüft Projekt, Rückkehr-URL und state. Anders als bei Zahlungen heißt eine leere
 * Herkunfts-Liste hier NICHT „alle erlaubt“ – sonst könnte jede Seite Codes abholen.
 * @throws {Error & {status:number}}
 */
export function checkProjectLogin({ projectId, returnUrl, state }) {
  const project = getProject.get(String(projectId || ''));
  if (!project) throw fail(404, 'Projekt nicht gefunden.');
  if (!project.enabled) throw fail(403, 'Dieses Projekt ist deaktiviert.');
  if (typeof state !== 'string' || !/^[A-Za-z0-9._~-]{16,200}$/.test(state)) {
    throw fail(400, 'state fehlt oder ist ungültig (16–200 Zeichen A–Z a–z 0–9 . _ ~ -).');
  }
  let url;
  try { url = new URL(String(returnUrl || '')); } catch { throw fail(400, 'Rückleitungs-URL ungültig.'); }
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.username || url.password || url.href.length > 2048) {
    throw fail(400, 'Rückleitungs-URL ungültig (https nötig).');
  }
  const allowed = JSON.parse(project.allowed_origins || '[]').map(normalizeOrigin);
  if (!allowed.includes(url.origin)) {
    throw fail(403, `${url.host} ist in diesem Projekt nicht als erlaubte Herkunft eingetragen.`);
  }
  return { project, url, state };
}

/** Rückkehr-URL mit Ergebnis; alte ob_*-Parameter des Spiels werden ersetzt. */
export function projectReturnUrl({ url, state }, params) {
  const out = new URL(url);
  for (const k of ['ob_login', 'ob_code', 'ob_state', 'ob_error']) out.searchParams.delete(k);
  for (const [k, v] of Object.entries({ ob_login: '1', ...params, ob_state: state })) out.searchParams.set(k, v);
  return out.href;
}

/** Nach der Passkey-Bestätigung: Einmal-Code ausstellen (gespeichert wird nur der Hash). */
export function issueLoginCode({ projectId, userId, address }) {
  const code = randomBytes(32).toString('base64url');
  insertChallenge.run(codeId(code), KIND, userId, '', JSON.stringify({ projectId, address }), now() + LOGIN_CODE_TTL);
  return code;
}

/** Code gegen die Adresse tauschen. @throws {Error & {status:number}} */
export function redeemLoginCode({ projectId, secret, code }) {
  const project = getProject.get(String(projectId || ''));
  if (!project || typeof secret !== 'string' || !verifyProjectSecret(project, secret)) {
    throw fail(401, 'Projekt-ID oder Secret falsch.');
  }
  if (!project.enabled) throw fail(403, 'Dieses Projekt ist deaktiviert.');
  const row = typeof code === 'string' && code ? getChallenge.get(codeId(code)) : null;
  const payload = row?.kind === KIND ? JSON.parse(row.payload) : null;
  // Ein fremder Code wird nicht verbraucht – sonst könnte ein anderes Projekt Logins stören.
  if (!payload || payload.projectId !== project.id) throw fail(400, 'Code ungültig oder schon benutzt.');
  if (deleteChallenge.run(row.id).changes !== 1 || row.expires_at < now()) {
    throw fail(400, 'Code abgelaufen oder schon benutzt.');
  }
  countProjectLogin.run(project.id); // nur eine Zahl für die App-Liste, kein Nutzerbezug
  return { address: payload.address, projectId: project.id };
}
