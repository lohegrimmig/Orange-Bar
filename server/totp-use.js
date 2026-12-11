// TOTP mit Replay-Schutz: Jeder Code (Zeitschritt) wird höchstens einmal akzeptiert.
// Vorher war derselbe Code ca. 90 s lang beliebig oft gültig – wer ihn mitlas
// (Schulterblick, Phishing-Proxy), konnte ihn direkt noch einmal benutzen.
import { matchTotpStep } from './totp.js';
import { consumeTotpStep } from './db.js';
import { decrypt } from './crypto.js';

/** true, wenn der Code passt UND sein Zeitschritt noch nicht verbraucht ist. */
export function useTotpCode(user, code, nowMs = Date.now()) {
  if (!user?.totp_secret) return false;
  const secret = decrypt(user.totp_secret).toString('utf8');
  const step = matchTotpStep(secret, code, nowMs);
  if (step === null) return false;
  return consumeTotpStep.run(step, user.id, step).changes === 1;
}
