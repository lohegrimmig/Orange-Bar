// Externe App-Anbindung: Mintly Lab Login & Auszahlungs-Adresse freigeben.
// Ablauf: App leitet mit ?app_login=… hierher → Passkey-Bestätigung → Signatur/Adresse zurück.
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { config } from '../config.js';
import {
  getCredentialById, getCredentialsByUser, updateCredentialCounter,
  insertChallenge, getChallenge, deleteChallenge, now,
} from '../db.js';
import { getAddress, signPersonalMessageForUser, isSelfCustody } from '../wallet.js';
import { requireAuth } from '../session.js';
import { appLoginAttestation, setLoginParams } from '../lib/mintlyShopLink.js';
import { checkProjectLogin, projectReturnUrl, issueLoginCode } from '../project-login.js';

export const externalRouter = Router();
externalRouter.use(requireAuth);

function parseOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function isTrustedAppOrigin(origin) {
  return origin && config.trustedAppOrigins.includes(origin);
}

function normalizeApiBase(apiBase) {
  return String(apiBase || '').trim().replace(/\/+$/, '');
}

function apiOrigin(apiBase) {
  const base = normalizeApiBase(apiBase);
  if (!base) return null;
  try {
    return new URL(base.endsWith('/api') ? base : `${base}/api`).origin;
  } catch {
    return null;
  }
}

function validateAppRequest(appApiBase, appReturnUrl) {
  const returnOrigin = parseOrigin(appReturnUrl);
  if (!returnOrigin || !isTrustedAppOrigin(returnOrigin)) {
    return { error: 'Rückleitungs-URL nicht erlaubt.' };
  }
  const origin = apiOrigin(appApiBase);
  if (!origin || !isTrustedAppOrigin(origin)) {
    return { error: 'App-API nicht erlaubt.' };
  }
  return { returnOrigin, apiBase: normalizeApiBase(appApiBase) };
}

async function fetchMintlyChallenge(apiBase, address) {
  const url = `${apiBase}/auth/wallet/challenge`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
    signal: AbortSignal.timeout(10_000), // hängende App-API blockiert sonst den Login
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `HTTP ${res.status}`);
  if (!data.challenge || !data.nonce) throw new Error('Ungültige Challenge-Antwort.');
  return data;
}

// Schritt 1: Mintly-Challenge holen + Passkey-Challenge erzeugen.
externalRouter.post('/login/prepare', async (req, res) => {
  const { appApiBase, appReturnUrl, mode, projectId, state } = req.body || {};
  // Fremdes Spiel mit eigenem Projekt: Das Projekt entscheidet statt ORANGE_TRUSTED_APPS.
  let check = {};
  if (projectId) {
    try {
      checkProjectLogin({ projectId, returnUrl: appReturnUrl, state });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  } else {
    check = validateAppRequest(appApiBase, appReturnUrl);
    if (check.error) return res.status(403).json({ error: check.error });
  }

  const address = getAddress(req.user.id);
  if (!address) return res.status(404).json({ error: 'Kein Wallet vorhanden.' });

  const flowMode = projectId ? 'project' : mode === 'payout' ? 'payout' : 'login';
  let mintly;
  if (flowMode === 'login') {
    try {
      mintly = await fetchMintlyChallenge(check.apiBase, address);
    } catch (err) {
      return res.status(502).json({ error: `Challenge konnte nicht geladen werden: ${err.message}` });
    }
  }

  const allowCredentials = getCredentialsByUser.all(req.user.id).map((c) => ({
    id: c.id,
    transports: JSON.parse(c.transports || '[]'),
  }));
  const options = await generateAuthenticationOptions({
    rpID: config.rpId,
    userVerification: 'required',
    allowCredentials,
  });

  const challengeId = randomUUID();
  insertChallenge.run(
    challengeId,
    'app-login',
    req.user.id,
    options.challenge,
    JSON.stringify({
      appReturnUrl,
      appApiBase: check.apiBase,
      address,
      mode: flowMode,
      projectId,
      state,
      nonce: mintly?.nonce ?? null,
      mintlyChallenge: mintly?.challenge ?? null,
    }),
    now() + config.txChallengeTtlSeconds,
  );

  res.json({
    challengeId,
    options,
    address: `${address.slice(0, 10)}…${address.slice(-6)}`,
    mode: flowMode,
  });
});

// Schritt 2: Passkey bestätigen, ggf. Mintly-Challenge signieren, Redirect-Parameter liefern.
externalRouter.post('/login/confirm', async (req, res) => {
  const { challengeId, response } = req.body || {};
  const row = getChallenge.get(String(challengeId || ''));
  if (!row || row.kind !== 'app-login' || row.user_id !== req.user.id) {
    return res.status(400).json({ error: 'Unbekannte Login-Challenge.' });
  }
  deleteChallenge.run(row.id);
  if (row.expires_at < now()) {
    return res.status(400).json({ error: 'Bestätigung abgelaufen – bitte erneut versuchen.' });
  }

  const cred = getCredentialById.get(response?.id);
  if (!cred || cred.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Passkey gehört nicht zu diesem Konto.' });
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: row.challenge,
      expectedOrigin: config.origins,
      expectedRPID: config.rpId,
      requireUserVerification: true,
      credential: {
        id: cred.id,
        publicKey: cred.public_key,
        counter: cred.counter,
        transports: JSON.parse(cred.transports || '[]'),
      },
    });
  } catch (err) {
    return res.status(400).json({ error: `Passkey-Prüfung fehlgeschlagen: ${err.message}` });
  }
  if (!verification.verified) return res.status(401).json({ error: 'Bestätigung fehlgeschlagen.' });
  updateCredentialCounter.run(verification.authenticationInfo.newCounter, cred.id);

  const payload = JSON.parse(row.payload || '{}');
  const { appReturnUrl, address, mode, nonce, mintlyChallenge } = payload;

  if (mode === 'project') {
    try {
      // Erneut prüfen: Projekt oder Herkunft können inzwischen gesperrt sein.
      const request = checkProjectLogin({ projectId: payload.projectId, returnUrl: appReturnUrl, state: payload.state });
      const code = issueLoginCode({ projectId: request.project.id, userId: req.user.id, address });
      return res.json({ ok: true, mode, redirect: projectReturnUrl(request, { ob_code: code }) });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  }

  if (mode === 'payout') {
    return res.json({
      ok: true,
      mode: 'payout',
      address,
      redirect: buildRedirect(appReturnUrl, { ob_payout: '1', ob_address: address }),
    });
  }

  if (!mintlyChallenge || !nonce) {
    return res.status(400).json({ error: 'Login-Challenge unvollständig.' });
  }

  // Non-Custodial: Server hat keinen Seed → HMAC-Attestation für Mintly
  // (gemeinsames Secret ORANGE_MINTLY_LOGIN_SECRET). Custodial: Ed25519-Signatur.
  if (isSelfCustody(req.user.id)) {
    try {
      const { attest, exp, version, audience } = mintLoginAttestation(address, nonce, appReturnUrl);
      const displayName = req.user.display_name || req.user.username || '';
      return res.json({
        ok: true,
        mode: 'login',
        address,
        nonce,
        attest,
        exp,
        attestVersion: version,
        audience,
        redirect: buildRedirect(appReturnUrl, {
          ob_login: '1',
          ob_address: address,
          ob_nonce: nonce,
          ob_attest: attest,
          ob_exp: exp,
          ...(version === 2 ? { ob_attest_v: '2', ob_aud: audience } : {}),
          ob_display_name: displayName,
        }),
      });
    } catch (err) {
      return res.status(502).json({ error: err.message });
    }
  }

  try {
    const { signature } = await signPersonalMessageForUser(req.user.id, mintlyChallenge);
    const displayName = req.user.display_name || req.user.username || '';
    res.json({
      ok: true,
      mode: 'login',
      address,
      nonce,
      signature,
      redirect: buildRedirect(appReturnUrl, {
        ob_login: '1',
        ob_address: address,
        ob_nonce: nonce,
        ob_signature: signature,
        ob_display_name: displayName,
      }),
    });
  } catch (err) {
    res.status(502).json({ error: `Signatur fehlgeschlagen: ${err.message}` });
  }
});

/**
 * App-Login ohne Server-Seed: HMAC-Attestation für die Ziel-App (Origin der
 * Rückkehr-URL). v2 mit eigenem Secret pro App aus ORANGE_APP_LOGIN_SECRETS und
 * Audience im Payload; sonst (Übergang) v1 mit dem gemeinsamen Secret.
 * Bewusst KEIN Fallback auf ORANGE_MASTER_KEY. Siehe server/lib/mintlyShopLink.js.
 */
export function mintLoginAttestation(address, nonce, appReturnUrl) {
  const exp = now() + 120;
  let audienceOrigin;
  try {
    audienceOrigin = new URL(appReturnUrl).origin;
  } catch {
    throw new Error('Rückleitungs-URL ungültig.');
  }
  return appLoginAttestation({ audienceOrigin, address, nonce, exp });
}

function buildRedirect(returnUrl, params) {
  try {
    const url = new URL(returnUrl);
    if (!/^https?:$/.test(url.protocol)) return null;
    return setLoginParams(url, params).toString(); // Query oder (ORANGE_APP_LOGIN_FRAGMENT) Fragment
  } catch {
    return null;
  }
}
