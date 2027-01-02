// Altersprüfung mit Ausweis über Didit (https://docs.didit.me). Der Nutzer scannt den Ausweis
// direkt beim Prüfdienst; Orange-Bar holt das Ergebnis serverseitig ab und stellt daraus einen
// Nachweis "über 16/18" aus. Name, Geburtsdatum und Bilder werden nicht gespeichert.
//
// Schutz vor weitergeleiteten Links: Sonst könnte jemand eine Prüfung starten, den Link einer
// anderen Person schicken und deren Alter als eigenen Nachweis erhalten. Die Rückkehr-Adresse
// trägt deshalb einen Einmal-Code, der nur auf dem Gerät ankommt, auf dem gescannt wurde. Ohne
// Code, passendes Konto und Passkey-Bestätigung wird nichts ausgestellt.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import {
  insertAgeCheck, latestAgeCheck, countAgeChecksSince, finishAgeCheck, reopenAgeCheck,
  ageCheckByReturnHash, confirmAgeCheck, now,
} from '../db.js';
import { ageFlags, getUserDid, issueCheckedAgeCredential } from './issuer.js';

const API = 'https://verification.didit.me/v3';
const VERIFY_HOST = 'verify.didit.me';
const CHECK_TTL = 24 * 3600;
const MAX_CHECKS_PER_DAY = 5; // jede abgeschlossene Prüfung kostet den Betreiber Geld

const fail = (message, code, status = 400) => Object.assign(new Error(message), { code, status });

const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

export const isAgeCheckConfigured = () => !!(config.diditApiKey && config.diditWorkflowId);

async function didit(path, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', 'x-api-key': config.diditApiKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.warn(`[orange-bar] Didit nicht erreichbar: ${err.message}`);
    throw fail('Der Prüfdienst ist gerade nicht erreichbar.', 'agecheck-unavailable', 502);
  }
  if (res.status === 404) return null;
  if (!res.ok) {
    // Ursache (Schlüssel, Guthaben, Workflow) geht nur den Betreiber etwas an.
    console.warn(`[orange-bar] Didit antwortet mit HTTP ${res.status} (${body ? 'Prüfung starten' : 'Ergebnis abrufen'}).`);
    throw fail('Der Prüfdienst ist gerade nicht erreichbar.', 'agecheck-unavailable', 502);
  }
  return res.json();
}

/** Startet eine Prüfung (oder setzt die offene fort) und liefert den Link zum Prüfdienst. */
export async function startAgeCheck(userId, returnUrl) {
  if (!isAgeCheckConfigured()) throw fail('Altersprüfung ist auf dieser Instanz nicht eingerichtet.', 'agecheck-off', 503);
  if (!getUserDid(userId)) throw fail('Zuerst Wallet anlegen.', 'no-wallet');
  const open = latestAgeCheck.get(userId);
  if (open?.status === 'pending' && open.expires_at > now()) {
    // Vielleicht ist sie inzwischen fertig (Tab geschlossen, manuelle Prüfung).
    const { status } = await refreshAgeCheck(userId);
    if (status === 'pending' && open.return_hash) return { url: open.url };
    if (status === 'issued' || status === 'review') return { status };
    // Bestanden, aber nie bestätigt (oder aus einer Version ohne Einmal-Code): verwerfen, neu beginnen.
    finishAgeCheck.run('unconfirmed', open.id);
  }
  if (countAgeChecksSince.get(userId, now() - 24 * 3600).n >= MAX_CHECKS_PER_DAY) {
    throw fail('Zu viele Altersprüfungen – bitte morgen erneut versuchen.', 'agecheck-limit', 429);
  }
  const id = randomUUID(); // Der Prüfdienst erfährt weder Nutzername noch Wallet.
  const workflowId = config.diditWorkflowId;
  const token = randomBytes(32).toString('base64url');
  const callback = new URL(returnUrl);
  callback.searchParams.set('agecheck', token);
  // 'completer': zurück kehrt das Gerät, auf dem gescannt wurde. Der Standard 'initiator' leitet das
  // Gerät weiter, das den QR-Code anzeigt – bei einem weitergeschickten Code also das des Angreifers.
  const s = await didit('/session/', {
    workflow_id: workflowId, vendor_data: id, callback: callback.href, callback_method: 'completer',
  });
  const url = URL.canParse(s?.url) ? new URL(s.url) : null;
  if (!s?.session_id || url?.protocol !== 'https:' || url.hostname !== VERIFY_HOST) {
    throw fail('Unerwartete Antwort des Prüfdienstes.', 'agecheck-unavailable', 502);
  }
  insertAgeCheck.run(id, userId, s.session_id, workflowId, url.href, hashToken(token), now(), now() + CHECK_TTL);
  return { url: url.href };
}

/**
 * Ergebnis bewerten (ohne Seiteneffekte). Bestanden nur, wenn Ausweis, Lebenderkennung und
 * Gesichtsvergleich je vorhanden UND bestanden sind – sonst reichte ein fremder Ausweis.
 * @returns {{status: 'pending'|'review'|'declined'|'expired'|'underage'}|{status:'passed', claims:object, sandbox:boolean}}
 */
export function evaluateDecision(d, check) {
  if (d.session_id !== check.session_id || d.workflow_id !== check.workflow_id || d.vendor_data !== check.id) {
    throw fail('Ergebnis gehört nicht zu dieser Prüfung.', 'agecheck-mismatch', 502);
  }
  if (d.status === 'In Review') return { status: 'review' };
  if (d.status === 'Declined') return { status: 'declined' };
  if (['Expired', 'Abandoned', 'Kyc Expired'].includes(d.status)) return { status: 'expired' };
  if (d.status !== 'Approved') return { status: 'pending' };

  if (!['live', 'sandbox'].includes(d.environment)) throw fail('Unbekannte Umgebung des Prüfdienstes.', 'agecheck-mismatch', 502);
  const passed = (list) => Array.isArray(list) && list.length > 0 && list.every((x) => x?.status === 'Approved');
  if (![d.id_verifications, d.liveness_checks, d.face_matches].every(passed)) return { status: 'declined' };
  // Bei mehreren Ausweisen zählt das jüngste Alter.
  let claims;
  try {
    const flags = d.id_verifications.map((v) => ageFlags(v.date_of_birth));
    claims = { ageOver16: flags.every((f) => f.ageOver16), ageOver18: flags.every((f) => f.ageOver18) };
  } catch {
    return { status: 'declined' };
  }
  if (!claims.ageOver16) return { status: 'underage' };
  return { status: 'passed', claims, sandbox: d.environment === 'sandbox' };
}

/** Prüfung zum Einmal-Code der Rückkehr-Adresse. Gehört sie einem anderen Konto, wird sie ungültig. */
function checkForReturn(userId, token) {
  const check = ageCheckByReturnHash.get(hashToken(token));
  if (!check) throw fail('Diese Altersprüfung ist unbekannt oder abgelaufen.', 'agecheck-unknown', 404);
  if (check.user_id !== userId) {
    finishAgeCheck.run('foreign', check.id);
    throw fail('Diese Altersprüfung wurde von einem anderen Konto gestartet. Es wurde kein Nachweis ausgestellt.', 'agecheck-foreign', 403);
  }
  return check;
}

/** Offene Prüfung, die der Nutzer mit diesem Code bestätigen darf (vor der Passkey-Abfrage). */
export function confirmableAgeCheck(userId, token) {
  const check = checkForReturn(userId, token);
  if (check.status !== 'pending') throw fail('Diese Altersprüfung ist bereits abgeschlossen.', 'agecheck-closed', 409);
  return check.id;
}

/** Nur nach erfolgreicher Passkey-Bestätigung aufrufen. */
export async function confirmAndIssueAgeCheck(userId, checkId) {
  if (!confirmAgeCheck.run(now(), checkId, userId).changes) {
    throw fail('Diese Altersprüfung ist bereits abgeschlossen.', 'agecheck-closed', 409);
  }
  return refreshAgeCheck(userId);
}

/**
 * Stand der Prüfung. Ausgestellt wird genau einmal und nur nach Bestätigung auf dem Scan-Gerät.
 * Unbestätigt: mit Einmal-Code 'confirm' (jetzt bestätigen), ohne 'unconfirmed'.
 */
export async function refreshAgeCheck(userId, token) {
  const check = token ? checkForReturn(userId, token) : latestAgeCheck.get(userId);
  if (!check) return { status: 'none' };
  if (check.status !== 'pending') return { status: check.status };
  const decision = await didit(`/session/${encodeURIComponent(check.session_id)}/decision/`);
  const result = decision ? evaluateDecision(decision, check) : { status: 'expired' };
  if (!check.confirmed_at && token && ['passed', 'review'].includes(result.status)) return { status: 'confirm' };
  if (['pending', 'review'].includes(result.status)) return { status: result.status };
  if (result.status === 'passed' && !check.confirmed_at) return { status: 'unconfirmed' };

  if (result.status !== 'passed') {
    finishAgeCheck.run(result.status, check.id);
    return { status: result.status };
  }
  // Erst beanspruchen, dann ausstellen: parallele Abfragen stellen nicht doppelt aus.
  if (!finishAgeCheck.run('issued', check.id).changes) {
    return { status: latestAgeCheck.get(userId).status };
  }
  try {
    const credential = await issueCheckedAgeCredential(userId, result.claims, { sandbox: result.sandbox });
    return { status: 'issued', credential };
  } catch (err) {
    reopenAgeCheck.run(check.id); // bezahlte Prüfung nicht verlieren – nächste Abfrage stellt aus
    throw err;
  }
}
