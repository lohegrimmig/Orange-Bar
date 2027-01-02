// Identity-API (Phase 1–2): Credential Vault, Demo-Aussteller, Passkey-
// bestätigte Nachweis-Vorlage ("present") und Verifizierungsanfragen fürs SDK.
//
// Hinweis zur Demo-Phase: On-Chain-DIDs (did:iota-Identity-Objekte), SD-JWT/BBS+
// und externe eID-/KYC-Aussteller sind in Entwicklung und werden implementiert,
// sobald das IOTA-Identity-Framework für Rebased bzw. die Aussteller
// veröffentlicht sind. Bis dahin: did:key + instanzsignierte Demo-Credentials,
// die auf Mainnet-Projekten abgelehnt werden.
import { Router } from 'express';
import { clientIp } from '../client-ip.js';
import { randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { config } from '../config.js';
import { requireAuth } from '../session.js';
import { rateLimit } from '../ratelimit.js';
import {
  getCredentialById, getCredentialsByUser, updateCredentialCounter,
  insertChallenge, getChallenge, deleteChallenge,
  listVaultCredentials, getVaultCredential, deleteVaultCredential,
  listEntitlements, getProject,
  insertVerifyRequest, getVerifyRequest, updateVerifyRequestStatus, now,
  getUserIotaDid, getUserIotaDidByDid, upsertUserIotaDid,
} from '../db.js';
import { decrypt } from '../crypto.js';
import { getUserDid, issueDemoAgeCredential, ensureInstanceIssuer } from '../identity/issuer.js';
import {
  isAgeCheckConfigured, startAgeCheck, refreshAgeCheck, confirmableAgeCheck, confirmAndIssueAgeCheck,
} from '../identity/didit.js';
import { resolveIotaDid, assertNetworkMatch } from '../identity/iota-did.js';
import { prepareCreateIdentityTx, resolveControlledDidForUser } from '../identity/iota-create.js';
import { submitSignedTransaction, getAddress, isSelfCustody } from '../wallet.js';
import { isWaltidIssuerConfigured, createPreAuthorizedOffer } from '../identity/waltid-client.js';
import {
  resolveCredentialOffer, fetchCredentialIssuerMetadata, preAuthorizedGrant,
  exchangePreAuthorizedToken, requestIssuerNonce, requestCredential,
  extractJwtCredentials, configurationIdsFromOffer,
} from '../identity/oid4vci.js';
import { storeOid4vciJwtCredential } from '../identity/oid4vci-vault.js';
import {
  isWaltidVerifierConfigured, createVerificationSession, verifierSessionSucceeded,
} from '../identity/waltid-verifier-client.js';
import {
  parsePresentationRequestInput, fetchAuthorizationRequest, matchVaultToDcql,
  presentationSubmissionTarget, submitDirectPost, getVerificationSessionInfo,
} from '../identity/oid4vp.js';
import { verifyCredentialJwt } from '../identity/vc.js';
import { evaluateAndGrant, policyCheckLive, requiredPolicyIds, policyRequirement, trustedIssuer } from '../identity/policy.js';
import { originAllowed } from '../projects.js';
import { returnUrlFields } from '../return-url.js';

export const identityRouter = Router();
export const verifyRouter = Router();

const VERIFY_TTL = 600; // 10 Minuten, wie Zahlungsanfragen

// ================= Verifizierungsanfragen (SDK, CORS-offen) =================

// Spiel erstellt eine Verifizierungsanfrage (Origin-geprüft wie bei Zahlungen).
verifyRouter.post('/request', (req, res) => {
  const project = getProject.get(String(req.body?.projectId || ''));
  if (!project) return res.status(404).json({ error: 'Unbekanntes Projekt.' });
  if (!originAllowed(project, req.get('origin'))) {
    return res.status(403).json({ error: 'Diese Herkunft ist für das Projekt nicht freigegeben.' });
  }
  const policyId = String(req.body?.policy || requiredPolicyIds(project)[0] || '');
  if (!policyRequirement(policyId)) {
    return res.status(400).json({ error: 'Keine gültige Policy (z. B. age18 oder cred:OpenBadgeCredential).' });
  }
  const id = randomUUID();
  insertVerifyRequest.run(id, project.id, policyId, req.get('origin') || 'unbekannt', now(), now() + VERIFY_TTL);
  res.json({ id, policy: policyId, expiresIn: VERIFY_TTL });
});

// Status (Spiel-Polling und Wallet-UI).
verifyRouter.get('/request/:id', (req, res) => {
  const vr = getVerifyRequest.get(req.params.id);
  if (!vr) return res.status(404).json({ error: 'Anfrage nicht gefunden.' });
  const expired = vr.status === 'pending' && vr.expires_at < now();
  res.json({
    id: vr.id, projectId: vr.project_id, policy: vr.policy_id,
    origin: vr.origin, status: expired ? 'expired' : vr.status,
    ...returnUrlFields(req, getProject.get(vr.project_id)),
  });
});

// Nutzer lehnt ab – nur angemeldet (wie bei Zahlungsanfragen).
verifyRouter.post('/request/:id/reject', requireAuth, (req, res) => {
  const vr = getVerifyRequest.get(req.params.id);
  if (!vr) return res.status(404).json({ error: 'Anfrage nicht gefunden.' });
  if (vr.status === 'pending') updateVerifyRequestStatus.run('rejected', vr.id);
  res.json({ ok: true });
});

// ================= Identity (session-gebunden) =================

identityRouter.use(requireAuth);

// Überblick: eigene DID, Vault-Inhalt, Entitlements, Demo-Status-Infos.
identityRouter.get('/me', (req, res) => {
  ensureInstanceIssuer();
  // ?project=…: markiert Nachweise, deren Aussteller dieses Projekt akzeptiert (Auswahl beim Vorlegen).
  const project = req.query.project ? getProject.get(String(req.query.project)) : null;
  const iotaRow = getUserIotaDid.get(req.user.id, req.user.network || config.iotaNetwork);
  res.json({
    did: getUserDid(req.user.id),
    didStage: iotaRow?.status === 'active' ? 'did:iota' : 'did:key',
    iotaDid: iotaRow?.status === 'active' ? iotaRow.did : null,
    iotaDidStatus: iotaRow?.status || null,
    credentials: listVaultCredentials.all(req.user.id).map((c) => ({
      id: c.id, type: c.type, issuerDid: c.issuer_did, format: c.format,
      demo: !!c.demo, expiresAt: c.expires_at, createdAt: c.created_at,
      ...(project ? { accepted: !!trustedIssuer(project, c.type, c.issuer_did) } : {}),
    })),
    entitlements: listEntitlements.all(req.user.id),
    ageCheck: isAgeCheckConfigured(),
  });
});

// DEMO-Aussteller: Alters-Credential per Selbstauskunft (Geburtsdatum wird
// NICHT gespeichert – nur die booleschen Flags landen im Credential).
identityRouter.post('/demo-issue',
  rateLimit({ windowMs: 60_000, max: 10, key: (req) => `demo-issue:${clientIp(req)}` }),
  async (req, res) => {
    try {
      const meta = await issueDemoAgeCredential(req.user.id, req.body?.birthdate);
      res.json({ ok: true, credential: meta });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

// ---------- Altersprüfung mit Ausweis (Didit) ----------
const ageCheckError = (res, err) => res.status(err.status || 500).json({ error: err.message, code: err.code });

identityRouter.post('/age-check/start',
  rateLimit({ windowMs: 60_000, max: 5, key: (req) => `age-start:${req.user.id}` }),
  async (req, res) => {
    try {
      // Rückkehr nur auf die eigene Origin; basePath = Unterverzeichnis hinter einem Proxy.
      const origin = config.origins.includes(req.get('origin')) ? req.get('origin') : config.origins[0];
      const basePath = /^(\/[\w-]+)*$/.test(req.body?.basePath || '') ? (req.body?.basePath || '') : '';
      res.json(await startAgeCheck(req.user.id, `${origin}${basePath}/`));
    } catch (err) { ageCheckError(res, err); }
  });

identityRouter.post('/age-check/refresh',
  rateLimit({ windowMs: 60_000, max: 30, key: (req) => `age-refresh:${req.user.id}` }),
  async (req, res) => {
    try {
      // token = Einmal-Code aus der Rückkehr-Adresse (nur auf dem Scan-Gerät vorhanden).
      res.json(await refreshAgeCheck(req.user.id, req.body?.token));
    } catch (err) { ageCheckError(res, err); }
  });

// Bestätigung auf dem Scan-Gerät: Einmal-Code + Konto + Passkey, erst dann wird ausgestellt.
identityRouter.post('/age-check/confirm/options',
  rateLimit({ windowMs: 60_000, max: 10, key: (req) => `age-confirm:${req.user.id}` }),
  async (req, res) => {
    try {
      const checkId = confirmableAgeCheck(req.user.id, req.body?.token);
      const options = await generateAuthenticationOptions({
        rpID: config.rpId, userVerification: 'required',
        allowCredentials: getCredentialsByUser.all(req.user.id).map((c) => ({
          id: c.id, transports: JSON.parse(c.transports || '[]'),
        })),
      });
      const challengeId = randomUUID();
      insertChallenge.run(challengeId, 'age-check', req.user.id, options.challenge,
        JSON.stringify({ checkId }), now() + 120);
      res.json({ challengeId, options });
    } catch (err) { ageCheckError(res, err); }
  });

identityRouter.post('/age-check/confirm', async (req, res) => {
  const { challengeId, response } = req.body || {};
  const row = getChallenge.get(String(challengeId || ''));
  if (!row || row.kind !== 'age-check' || row.user_id !== req.user.id) {
    return res.status(400).json({ error: 'Unbekannte Challenge.' });
  }
  deleteChallenge.run(row.id); // Einmal-Verwendung
  if (row.expires_at < now()) return res.status(400).json({ error: 'Challenge abgelaufen.' });
  const passkey = getCredentialById.get(String(response?.id || ''));
  if (!passkey || passkey.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Passkey gehört nicht zu diesem Konto.' });
  }
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response, expectedChallenge: row.challenge, expectedOrigin: config.origins,
      expectedRPID: config.rpId, requireUserVerification: true,
      credential: {
        id: passkey.id, publicKey: passkey.public_key, counter: passkey.counter,
        transports: JSON.parse(passkey.transports || '[]'),
      },
    });
  } catch (err) {
    return res.status(400).json({ error: `Passkey-Prüfung fehlgeschlagen: ${err.message}` });
  }
  if (!verification.verified) return res.status(401).json({ error: 'Bestätigung fehlgeschlagen.' });
  updateCredentialCounter.run(verification.authenticationInfo.newCounter, passkey.id);
  try {
    res.json(await confirmAndIssueAgeCheck(req.user.id, JSON.parse(row.payload).checkId));
  } catch (err) { ageCheckError(res, err); }
});

identityRouter.delete('/credentials/:id', (req, res) => {
  const changed = deleteVaultCredential.run(req.params.id, req.user.id).changes;
  if (!changed) return res.status(404).json({ error: 'Credential nicht gefunden.' });
  res.json({ ok: true });
});

// Entitlement-Status für ein Projekt (Wallet-UI entscheidet, ob verifiziert werden muss).
// Mit ?policy=… zählt die angefragte Policy statt der des Projekts.
identityRouter.get('/status/:projectId', async (req, res) => {
  const project = getProject.get(req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Projekt nicht gefunden.' });
  let required = requiredPolicyIds(project);
  if (req.query.policy !== undefined) {
    const policyId = String(req.query.policy);
    if (!policyRequirement(policyId)) return res.status(400).json({ error: 'Unbekannte Policy.' });
    required = [policyId];
  }
  res.json({ required, ...await policyCheckLive(project, req.user.id, required) });
});

// ---------- Nachweis vorlegen: Schritt 1 (Passkey-Challenge) ----------
// Die Vorlage eines Credentials ist eine bewusste Einwilligung des Nutzers und
// wird deshalb – wie Transaktionen – mit einer frischen Passkey-Bestätigung
// (Face ID/Finger/Geräte-Code) autorisiert und an genau diese Daten gebunden.
identityRouter.post('/present/options', async (req, res) => {
  const { credentialId, projectId, policyId, verifyRequestId } = req.body || {};

  let project, policy;
  if (verifyRequestId) {
    const vr = getVerifyRequest.get(String(verifyRequestId));
    if (!vr || vr.status !== 'pending' || vr.expires_at < now()) {
      return res.status(400).json({ error: 'Verifizierungsanfrage ungültig oder abgelaufen.' });
    }
    project = getProject.get(vr.project_id);
    policy = vr.policy_id;
  } else {
    project = getProject.get(String(projectId || ''));
    policy = String(policyId || '');
  }
  if (!project) return res.status(404).json({ error: 'Projekt nicht gefunden.' });
  if (!policyRequirement(policy)) return res.status(400).json({ error: 'Unbekannte Policy.' });

  const cred = getVaultCredential.get(String(credentialId || ''), req.user.id);
  if (!cred) return res.status(404).json({ error: 'Credential nicht im Vault gefunden.' });

  const allowCredentials = getCredentialsByUser.all(req.user.id).map((c) => ({
    id: c.id, transports: JSON.parse(c.transports || '[]'),
  }));
  const options = await generateAuthenticationOptions({
    rpID: config.rpId, userVerification: 'required', allowCredentials,
  });
  const challengeId = randomUUID();
  insertChallenge.run(challengeId, 'present', req.user.id, options.challenge,
    JSON.stringify({ credentialId: cred.id, projectId: project.id, policyId: policy, verifyRequestId: verifyRequestId || null }),
    now() + 120);
  res.json({ challengeId, options });
});

// ---------- Nachweis vorlegen: Schritt 2 (prüfen & Entitlement) ----------
identityRouter.post('/present/confirm', async (req, res) => {
  const { challengeId, response } = req.body || {};
  const row = getChallenge.get(String(challengeId || ''));
  if (!row || row.kind !== 'present' || row.user_id !== req.user.id) {
    return res.status(400).json({ error: 'Unbekannte Challenge.' });
  }
  deleteChallenge.run(row.id); // Einmal-Verwendung
  if (row.expires_at < now()) return res.status(400).json({ error: 'Challenge abgelaufen.' });

  const passkey = getCredentialById.get(response?.id);
  if (!passkey || passkey.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Passkey gehört nicht zu diesem Konto.' });
  }
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response, expectedChallenge: row.challenge, expectedOrigin: config.origins,
      expectedRPID: config.rpId, requireUserVerification: true,
      credential: {
        id: passkey.id, publicKey: passkey.public_key, counter: passkey.counter,
        transports: JSON.parse(passkey.transports || '[]'),
      },
    });
  } catch (err) {
    return res.status(400).json({ error: `Passkey-Prüfung fehlgeschlagen: ${err.message}` });
  }
  if (!verification.verified) return res.status(401).json({ error: 'Bestätigung fehlgeschlagen.' });
  updateCredentialCounter.run(verification.authenticationInfo.newCounter, passkey.id);

  const { credentialId, projectId, policyId, verifyRequestId } = JSON.parse(row.payload);
  const cred = getVaultCredential.get(credentialId, req.user.id);
  const project = getProject.get(projectId);
  if (!cred || !project) return res.status(404).json({ error: 'Credential oder Projekt nicht mehr vorhanden.' });

  // Credential kryptografisch prüfen (Signatur, Ablauf) …
  const jwt = decrypt(cred.ciphertext).toString('utf8');
  let payload;
  try {
    ({ payload } = await verifyCredentialJwt(jwt));
  } catch (err) {
    return res.status(400).json({ error: `Credential ungültig: ${err.message}` });
  }
  // Inhaber-Bindung: das Credential muss auf die DID dieses Kontos lauten.
  if (payload.sub !== getUserDid(req.user.id)) {
    return res.status(403).json({ error: 'Credential gehört nicht zu diesem Konto.' });
  }

  // … und gegen die Policy auswerten (Trust-Registry, Demo-Mainnet-Sperre, Prädikat).
  const result = evaluateAndGrant({ project, userId: req.user.id, policyId, vcPayload: payload, jwt });
  if (!result.ok) return res.status(403).json({ error: result.error, code: result.code });

  if (verifyRequestId) updateVerifyRequestStatus.run('verified', verifyRequestId);
  res.json({ ok: true, entitlement: result.entitlement });
});

// Bereits verifiziert? Dann genügt fürs Teilen mit dem Spiel eine bewusste
// Bestätigung ohne erneuten Passkey (das Entitlement existiert schon).
identityRouter.post('/share/:verifyRequestId', async (req, res) => {
  const vr = getVerifyRequest.get(req.params.verifyRequestId);
  if (!vr || vr.status !== 'pending' || vr.expires_at < now()) {
    return res.status(400).json({ error: 'Verifizierungsanfrage ungültig oder abgelaufen.' });
  }
  const project = getProject.get(vr.project_id);
  const check = await policyCheckLive(project, req.user.id, [vr.policy_id]);
  if (!check.ok) return res.status(403).json({ error: 'Policy noch nicht erfüllt.', missing: check.missing });
  updateVerifyRequestStatus.run('verified', vr.id);
  res.json({ ok: true });
});

// ---------- On-Chain did:iota ----------
identityRouter.get('/iota/me', (req, res) => {
  const network = req.user.network || config.iotaNetwork;
  const row = getUserIotaDid.get(req.user.id, network);
  res.json({
    network,
    did: row?.did || null,
    objectId: row?.object_id || null,
    status: row?.status || null,
    didKey: getUserDid(req.user.id),
  });
});

identityRouter.get('/iota/resolve',
  rateLimit({ windowMs: 60_000, max: 30, key: (req) => `iota-resolve:${clientIp(req)}` }),
  async (req, res) => {
    const did = String(req.query.did || '');
    if (!did) return res.status(400).json({ error: 'Parameter did fehlt.' });
    try {
      if (req.user) {
        const row = getUserIotaDidByDid.get(did);
        if (row && row.user_id === req.user.id) {
          assertNetworkMatch(req.user.network || config.iotaNetwork, row.network);
        }
      }
      const out = await resolveIotaDid(did);
      if (req.user) {
        assertNetworkMatch(req.user.network || config.iotaNetwork, out.network);
      }
      res.json(out);
    } catch (err) {
      const gas = /GasIssue|genug coins|enough coins/i.test(err.message);
      res.status(gas ? 400 : 400).json({
        error: err.message,
        code: gas ? 'insufficient-gas' : undefined,
      });
    }
  });

identityRouter.post('/iota/create/prepare',
  rateLimit({ windowMs: 60_000, max: 5, key: (req) => `iota-create:${req.user?.id || clientIp(req)}` }),
  async (req, res) => {
    const network = req.user.network || config.iotaNetwork;
    try {
      if (!isSelfCustody(req.user.id)) {
        return res.status(400).json({
          error: 'IOTA-DID-Erstellung erfordert Self-Custody (Non-Custodial-Wallet).',
          code: 'not-self-custody',
        });
      }
      const out = await prepareCreateIdentityTx(req.user.id, network);
      res.json(out);
    } catch (err) {
      const code = /GasIssue|enough coins|genug coins/i.test(err.message) ? 'insufficient-gas' : undefined;
      res.status(400).json({ error: err.message, code });
    }
  });

identityRouter.post('/iota/create/submit',
  rateLimit({ windowMs: 60_000, max: 10, key: (req) => `iota-submit:${req.user?.id || clientIp(req)}` }),
  async (req, res) => {
    const { txBytesB64, signatureB64 } = req.body || {};
    if (!txBytesB64 || !signatureB64) return res.status(400).json({ error: 'Fehlende Signaturdaten.' });
    if (!isSelfCustody(req.user.id)) {
      return res.status(400).json({
        error: 'Nur Self-Custody-Wallets können Identity-Transaktionen clientseitig signieren.',
        code: 'not-self-custody',
      });
    }
    const network = req.user.network || config.iotaNetwork;
    const address = getAddress(req.user.id);
    try {
      const wasm = await import('@iota/identity-wasm/node/index.js');
      const { getClient } = await import('../wallet.js');
      const readOnly = await wasm.IdentityClientReadOnly.create(getClient(network));
      const before = (await readOnly.didsControlledBy(address)).map((d) => d.toString());

      const result = await submitSignedTransaction(network, txBytesB64, signatureB64);
      if (result.status !== 'success') {
        return res.status(502).json({ error: `Transaktion fehlgeschlagen: ${result.status}`, digest: result.digest });
      }

      const { did, document } = await resolveControlledDidForUser(network, address, before);
      const t = now();
      upsertUserIotaDid.run(req.user.id, network, did, null, 'active', t, t);
      res.json({ ok: true, did, network, digest: result.digest, document });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

// ---------- OpenID4VCI (walt.id Issuer2, Server-Proxy) ----------
function waltidDevOffersAllowed() {
  if (!isWaltidIssuerConfigured()) return false;
  if (config.waltidDevOffers) return true;
  return config.rpId === 'localhost' || config.rpId === '127.0.0.1';
}

identityRouter.get('/oid4vci/status', (req, res) => {
  res.json({
    configured: isWaltidIssuerConfigured(),
    issuerUrl: config.waltidIssuerBaseUrl || null,
    devOffers: waltidDevOffersAllowed(),
    defaultProfile: config.waltidDefaultProfile,
  });
});

identityRouter.post('/oid4vci/parse',
  rateLimit({ windowMs: 60_000, max: 20, key: (req) => `oid4-parse:${clientIp(req)}` }),
  async (req, res) => {
    if (!isWaltidIssuerConfigured()) return res.status(503).json({ error: 'OID4VCI: Issuer nicht konfiguriert.' });
    try {
      const offer = await resolveCredentialOffer(String(req.body?.input || ''));
      const meta = await fetchCredentialIssuerMetadata(offer.credential_issuer);
      const grant = preAuthorizedGrant(offer);
      res.json({
        offer,
        configurationIds: configurationIdsFromOffer(offer),
        credentialIssuer: offer.credential_issuer,
        txCodeRequired: grant.txCodeRequired,
        issuerDisplay: meta.credential_issuer?.display || meta.display,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

identityRouter.post('/oid4vci/token',
  rateLimit({ windowMs: 60_000, max: 20, key: (req) => `oid4-token:${req.user?.id}` }),
  async (req, res) => {
    if (!isWaltidIssuerConfigured()) return res.status(503).json({ error: 'OID4VCI: Issuer nicht konfiguriert.' });
    try {
      const offer = await resolveCredentialOffer(String(req.body?.input || ''));
      const { code, txCodeRequired } = preAuthorizedGrant(offer);
      if (txCodeRequired && !req.body?.txCode) {
        return res.status(400).json({ error: 'Dieses Angebot verlangt einen Transaktionscode (tx_code).', code: 'tx-code-required' });
      }
      const token = await exchangePreAuthorizedToken({
        credentialIssuer: offer.credential_issuer,
        code,
        txCode: req.body?.txCode,
      });
      res.json({ token, credentialIssuer: offer.credential_issuer, configurationIds: configurationIdsFromOffer(offer) });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

identityRouter.post('/oid4vci/nonce', async (req, res) => {
  if (!isWaltidIssuerConfigured()) return res.status(503).json({ error: 'OID4VCI: Issuer nicht konfiguriert.' });
  const { credentialIssuer, accessToken } = req.body || {};
  if (!credentialIssuer || !accessToken) return res.status(400).json({ error: 'credentialIssuer und accessToken erforderlich.' });
  try {
    const cNonce = await requestIssuerNonce(credentialIssuer, accessToken);
    res.json({ c_nonce: cNonce });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

identityRouter.post('/oid4vci/credential', async (req, res) => {
  if (!isWaltidIssuerConfigured()) return res.status(503).json({ error: 'OID4VCI: Issuer nicht konfiguriert.' });
  const { credentialIssuer, accessToken, configurationId, proofJwt } = req.body || {};
  if (!proofJwt) return res.status(400).json({ error: 'proofJwt fehlt.' });
  try {
    const credRes = await requestCredential({
      credentialIssuer, accessToken, configurationId, proofJwt,
    });
    const jwts = extractJwtCredentials(credRes);
    res.json({ credentials: jwts, raw: credRes });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

identityRouter.post('/oid4vci/store',
  rateLimit({ windowMs: 60_000, max: 15, key: (req) => `oid4-store:${req.user?.id}` }),
  async (req, res) => {
    if (!isWaltidIssuerConfigured()) return res.status(503).json({ error: 'OID4VCI: Issuer nicht konfiguriert.' });
    const jwt = String(req.body?.jwt || '');
    if (!jwt) return res.status(400).json({ error: 'jwt fehlt.' });
    try {
      const meta = await storeOid4vciJwtCredential(req.user.id, jwt);
      res.json({ ok: true, credential: meta });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

identityRouter.post('/oid4vci/dev/offer', async (req, res) => {
  if (!waltidDevOffersAllowed()) {
    return res.status(403).json({ error: 'Test-Offers nur lokal oder mit ORANGE_WALTID_DEV=1.' });
  }
  const holderDid = getUserDid(req.user.id);
  if (!holderDid) return res.status(400).json({ error: 'Keine did:key — zuerst Wallet anlegen.' });
  try {
    const receipt = await createPreAuthorizedOffer({
      profileId: String(req.body?.profileId || config.waltidDefaultProfile),
      subjectDid: holderDid,
      credentialSubject: req.body?.credentialSubject || {},
    });
    const offer = receipt.credentialOffer || receipt.offer || receipt;
    res.json({
      offer,
      offerUri: offer?.credential_issuer
        ? `openid-credential-offer://?credential_offer=${encodeURIComponent(JSON.stringify(offer))}`
        : null,
      receipt,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---------- OpenID4VP (walt.id Verifier2) ----------
identityRouter.get('/oid4vp/status', (req, res) => {
  res.json({
    configured: isWaltidVerifierConfigured(),
    verifierUrl: config.waltidVerifierBaseUrl || null,
    devSessions: waltidDevOffersAllowed(),
    resolverBase: `${req.protocol}://${req.get('host')}/api/did`,
  });
});

identityRouter.post('/oid4vp/parse',
  rateLimit({ windowMs: 60_000, max: 20, key: (req) => `oid4vp-parse:${clientIp(req)}` }),
  async (req, res) => {
    if (!isWaltidVerifierConfigured()) {
      return res.status(503).json({ error: 'OID4VP: Verifier nicht konfiguriert.' });
    }
    try {
      const parsed = parsePresentationRequestInput(String(req.body?.input || ''));
      const { authorizationRequest, requestJwt, requestUri } = await fetchAuthorizationRequest(parsed);
      const vaultRows = listVaultCredentials.all(req.user.id);
      const matches = matchVaultToDcql(authorizationRequest, vaultRows);
      const target = presentationSubmissionTarget(authorizationRequest, requestUri || parsed.params?.request_uri);
      res.json({
        authorizationRequest: {
          nonce: authorizationRequest.nonce,
          client_id: authorizationRequest.client_id,
          response_mode: authorizationRequest.response_mode,
        },
        requestUri: requestUri || parsed.params?.request_uri || null,
        matches,
        target,
        hasRequestJwt: !!requestJwt,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

identityRouter.post('/oid4vp/present/options', async (req, res) => {
  const { input, credentialId, dcqlMatchId } = req.body || {};
  if (!input || !credentialId) return res.status(400).json({ error: 'input und credentialId erforderlich.' });
  const cred = getVaultCredential.get(String(credentialId), req.user.id);
  if (!cred) return res.status(404).json({ error: 'Credential nicht gefunden.' });
  const allowCredentials = getCredentialsByUser.all(req.user.id).map((c) => ({
    id: c.id, transports: JSON.parse(c.transports || '[]'),
  }));
  const options = await generateAuthenticationOptions({
    rpID: config.rpId, userVerification: 'required', allowCredentials,
  });
  const challengeId = randomUUID();
  insertChallenge.run(challengeId, 'oid4vp', req.user.id, options.challenge,
    JSON.stringify({ input, credentialId: cred.id, dcqlMatchId: dcqlMatchId || 'cred1' }),
    now() + 120);
  res.json({ challengeId, options });
});

identityRouter.post('/oid4vp/present/confirm', async (req, res) => {
  const { challengeId, response } = req.body || {};
  const row = getChallenge.get(String(challengeId || ''));
  if (!row || row.kind !== 'oid4vp' || row.user_id !== req.user.id) {
    return res.status(400).json({ error: 'Unbekannte Challenge.' });
  }
  deleteChallenge.run(row.id);
  if (row.expires_at < now()) return res.status(400).json({ error: 'Challenge abgelaufen.' });

  const passkey = getCredentialById.get(response?.id);
  if (!passkey || passkey.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Passkey gehört nicht zu diesem Konto.' });
  }
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response, expectedChallenge: row.challenge, expectedOrigin: config.origins,
      expectedRPID: config.rpId, requireUserVerification: true,
      credential: {
        id: passkey.id, publicKey: passkey.public_key, counter: passkey.counter,
        transports: JSON.parse(passkey.transports || '[]'),
      },
    });
  } catch (err) {
    return res.status(400).json({ error: `Passkey-Prüfung fehlgeschlagen: ${err.message}` });
  }
  if (!verification.verified) return res.status(401).json({ error: 'Bestätigung fehlgeschlagen.' });
  updateCredentialCounter.run(verification.authenticationInfo.newCounter, passkey.id);

  const { input, credentialId, dcqlMatchId } = JSON.parse(row.payload);
  const cred = getVaultCredential.get(credentialId, req.user.id);
  if (!cred) return res.status(404).json({ error: 'Credential nicht gefunden.' });
  const jwt = decrypt(cred.ciphertext).toString('utf8');
  try {
    await verifyCredentialJwt(jwt);
  } catch (err) {
    return res.status(400).json({ error: `Credential ungültig: ${err.message}` });
  }
  if (getUserDid(req.user.id) && jwt) {
    const { payload } = await verifyCredentialJwt(jwt);
    if (payload.sub !== getUserDid(req.user.id)) {
      return res.status(403).json({ error: 'Credential gehört nicht zu diesem Konto.' });
    }
  }

  try {
    const parsed = parsePresentationRequestInput(input);
    const { authorizationRequest, requestUri } = await fetchAuthorizationRequest(parsed);
    const target = presentationSubmissionTarget(authorizationRequest, requestUri || parsed.params?.request_uri);
    const audience = authorizationRequest.client_id || target.responseUri;
    res.json({
      vcJwt: jwt,
      dcqlMatchId: dcqlMatchId || 'cred1',
      nonce: authorizationRequest.nonce,
      audience,
      target,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

async function grantEntitlementFromOid4vp(req, { linkVerifyRequestId, credentialId, session }) {
  if (!linkVerifyRequestId || !credentialId) return null;
  if (!verifierSessionSucceeded(session)) return null;
  const vr = getVerifyRequest.get(String(linkVerifyRequestId));
  if (!vr || vr.status !== 'pending' || vr.expires_at < now()) {
    throw new Error('Verifizierungsanfrage ungültig oder abgelaufen.');
  }
  const project = getProject.get(vr.project_id);
  const cred = getVaultCredential.get(String(credentialId), req.user.id);
  if (!project || !cred) throw new Error('Projekt oder Credential nicht gefunden.');
  const jwt = decrypt(cred.ciphertext).toString('utf8');
  const { payload } = await verifyCredentialJwt(jwt);
  if (payload.sub !== getUserDid(req.user.id)) {
    throw new Error('Credential gehört nicht zu diesem Konto.');
  }
  const result = evaluateAndGrant({
    project, userId: req.user.id, policyId: vr.policy_id, vcPayload: payload, jwt,
  });
  if (!result.ok) throw new Error(result.error);
  updateVerifyRequestStatus.run('verified', vr.id);
  return result.entitlement;
}

identityRouter.post('/oid4vp/submit',
  rateLimit({ windowMs: 60_000, max: 15, key: (req) => `oid4vp-submit:${req.user?.id}` }),
  async (req, res) => {
    const { responseUri, vpToken, state, sessionId, linkVerifyRequestId, credentialId } = req.body || {};
    if (!responseUri || !vpToken) return res.status(400).json({ error: 'responseUri und vpToken erforderlich.' });
    try {
      const verifierRes = await submitDirectPost({
        responseUri,
        vpToken: typeof vpToken === 'object' ? vpToken : JSON.parse(vpToken),
        state,
      });
      let session = null;
      if (sessionId) {
        try { session = await getVerificationSessionInfo(sessionId); } catch { /* optional */ }
      }
      let entitlement = null;
      try {
        entitlement = await grantEntitlementFromOid4vp(req, { linkVerifyRequestId, credentialId, session });
      } catch (linkErr) {
        if (linkVerifyRequestId) {
          return res.status(403).json({
            error: linkErr.message,
            verifierAccepted: true,
            session,
            verifierSucceeded: verifierSessionSucceeded(session),
          });
        }
      }
      res.json({
        ok: true,
        verifierResponse: verifierRes,
        session,
        verifierSucceeded: verifierSessionSucceeded(session),
        entitlement,
      });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

identityRouter.post('/oid4vp/dev/session', async (req, res) => {
  if (!waltidDevOffersAllowed()) {
    return res.status(403).json({ error: 'Test-Sessions nur lokal oder mit ORANGE_WALTID_DEV=1.' });
  }
  try {
    const types = Array.isArray(req.body?.credentialTypes) ? req.body.credentialTypes : [config.waltidDefaultProfile];
    const created = await createVerificationSession({ credentialTypes: types });
    const url = created.fullAuthorizationRequestUrl
      || created.bootstrapAuthorizationRequestUrl
      || created.authorizationRequestUrl;
    res.json({
      sessionId: created.sessionId,
      authorizationRequestUrl: url,
      raw: created,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});
