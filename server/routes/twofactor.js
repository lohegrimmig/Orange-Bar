// Optionale Zwei-Faktor-Authentifizierung (TOTP): Einrichtung per QR-Code,
// Aktivierung erst nach erfolgreich geprüftem Code, Deaktivierung nur mit Code.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '../session.js';
import { generateTotpSecret, matchTotpStep, otpauthUrl } from '../totp.js';
import { useTotpCode } from '../totp-use.js';
import { encrypt, decrypt } from '../crypto.js';
import { insertChallenge, getChallenge, deleteChallenge, setUserTotp, consumeTotpStep, now } from '../db.js';

export const twoFactorRouter = Router();
twoFactorRouter.use(requireAuth);

const SETUP_TTL = 600; // 10 Minuten Zeit zum Scannen

// Schritt 1: Secret erzeugen (noch nicht aktiv), QR-URL zurückgeben.
twoFactorRouter.post('/setup', (req, res) => {
  if (req.user.totp_enabled) return res.status(409).json({ error: '2FA ist bereits aktiv.' });
  const secret = generateTotpSecret();
  const setupId = randomUUID();
  // Secret auch während der Einrichtung nur verschlüsselt ablegen (wie nach Aktivierung).
  const secretEnc = encrypt(Buffer.from(secret, 'utf8')).toString('base64');
  insertChallenge.run(setupId, 'totp-setup', req.user.id, 'totp', JSON.stringify({ secretEnc }), now() + SETUP_TTL);
  res.json({
    setupId,
    secret, // zur manuellen Eingabe
    otpauth: otpauthUrl(secret, req.user.username),
  });
});

// Schritt 2: ersten Code prüfen → 2FA aktivieren.
twoFactorRouter.post('/enable', (req, res) => {
  const { setupId, code } = req.body || {};
  const row = getChallenge.get(String(setupId || ''));
  if (!row || row.kind !== 'totp-setup' || row.user_id !== req.user.id || row.expires_at < now()) {
    return res.status(400).json({ error: 'Einrichtung abgelaufen – bitte neu starten.' });
  }
  const { secretEnc } = JSON.parse(row.payload || '{}');
  if (!secretEnc) {
    deleteChallenge.run(row.id);
    return res.status(400).json({ error: 'Einrichtung abgelaufen – bitte neu starten.' });
  }
  const secret = decrypt(Buffer.from(secretEnc, 'base64')).toString('utf8');
  const step = matchTotpStep(secret, code);
  if (step === null) {
    return res.status(401).json({ error: 'Falscher Code – bitte erneut versuchen.' });
  }
  deleteChallenge.run(row.id);
  setUserTotp.run(encrypt(Buffer.from(secret, 'utf8')), 1, req.user.id);
  consumeTotpStep.run(step, req.user.id, step); // Einrichtungs-Code nicht direkt noch einmal nutzbar
  res.json({ ok: true });
});

// Deaktivieren – nur mit gültigem aktuellem Code.
twoFactorRouter.post('/disable', (req, res) => {
  if (!req.user.totp_enabled || !req.user.totp_secret) {
    return res.status(400).json({ error: '2FA ist nicht aktiv.' });
  }
  if (!useTotpCode(req.user, req.body?.code)) {
    return res.status(401).json({ error: 'Falscher Code – 2FA bleibt aktiv.' });
  }
  setUserTotp.run(null, 0, req.user.id);
  res.json({ ok: true });
});
