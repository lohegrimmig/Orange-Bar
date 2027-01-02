// API der Aussteller-Seite für Vereine (/verein.html).
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { requireAuth } from '../session.js';
import { rateLimit } from '../ratelimit.js';
import { encrypt } from '../crypto.js';
import { isSelfCustody, getAddress } from '../wallet.js';
import { getUserDid } from '../identity/issuer.js';
import {
  getIssuerByUser, getIssuerByJoinCode, setIssuerJoinCode, listIssuerMembers, getIssuerMember,
  getMembership, requestMembership, deleteIssuerMember, now,
} from '../db.js';
import {
  cleanName, newJoinCode, requireIssuer, prepareSetup, finishSetup, prepareIssue, submitIssue,
  prepareRevoke, submitTx, syncRevocations, memberView,
} from '../identity/member-issuer.js';

export const issuerRouter = Router();
issuerRouter.use(requireAuth);
issuerRouter.use(rateLimit({ windowMs: 60_000, max: 60, key: (req) => `issuer:${req.user.id}` }));

const networkOf = (req) => req.user.network || config.iotaNetwork;
const issuerOf = (req) => requireIssuer(req.user.id, networkOf(req));
const MAX_MEMBERS = 1000;

const route = (handler) => async (req, res) => {
  try {
    res.json(await handler(req));
  } catch (err) {
    const gas = /GasIssue|enough coins|No valid gas coins|genug coins/i.test(err.message);
    if (!err.status && !err.code && !gas) console.warn(`[orange-bar] Aussteller-Seite: ${err.message}`);
    res.status(err.status || 400).json({ error: err.message, code: gas ? 'insufficient-gas' : err.code });
  }
};
const needSelfCustody = (req) => {
  if (!isSelfCustody(req.user.id)) {
    throw Object.assign(new Error('Dafür brauchst du eine Self-Custody-Wallet.'), { code: 'not-self-custody' });
  }
};

// ---------- Verein ----------
issuerRouter.get('/', route(async (req) => {
  const base = { network: networkOf(req), address: getAddress(req.user.id), selfCustody: isSelfCustody(req.user.id) };
  const issuer = getIssuerByUser.get(req.user.id, base.network);
  if (!issuer) return { ...base, issuer: null };
  let chainOk = true;
  try { await syncRevocations(issuer); } catch { chainOk = false; }
  return {
    ...base, chainOk,
    issuer: { name: issuer.name, did: issuer.did, joinCode: issuer.join_code },
    members: listIssuerMembers.all(issuer.id).map(memberView),
  };
}));

issuerRouter.post('/setup/prepare', route((req) => {
  needSelfCustody(req);
  cleanName(req.body?.name); // vor der kostenpflichtigen Transaktion prüfen
  return prepareSetup(req.user.id, networkOf(req));
}));
issuerRouter.post('/setup/finish', route(async (req) => {
  needSelfCustody(req);
  await finishSetup(req.user.id, networkOf(req), req.body?.name);
  return { ok: true };
}));
issuerRouter.post('/tx', route(async (req) => {
  needSelfCustody(req);
  await submitTx(networkOf(req), req.body?.txBytesB64, req.body?.signatureB64);
  return { ok: true };
}));

issuerRouter.post('/issue/prepare', route(async (req) => ({ items: await prepareIssue(issuerOf(req), req.body?.memberIds, req.body?.months) })));
issuerRouter.post('/issue/submit', route(async (req) => ({ issued: await submitIssue(issuerOf(req), req.body?.items) })));
issuerRouter.post('/revoke/prepare', route((req) => prepareRevoke(issuerOf(req), req.body?.memberIds)));
issuerRouter.post('/join-code', route((req) => {
  const joinCode = newJoinCode();
  setIssuerJoinCode.run(joinCode, issuerOf(req).id);
  return { joinCode };
}));
// Anfrage ablehnen oder Karteileiche entfernen. Gültige Nachweise müssen zuerst gesperrt werden.
issuerRouter.delete('/members/:id', route((req) => {
  const m = getIssuerMember.get(req.params.id, issuerOf(req).id);
  if (!m) throw Object.assign(new Error('Mitglied nicht gefunden.'), { status: 404 });
  if (m.status === 'issued' && m.expires_at > now()) {
    throw Object.assign(new Error('Der Nachweis ist noch gültig. Bitte zuerst sperren.'), { status: 409, code: 'still-valid' });
  }
  deleteIssuerMember.run(m.id);
  return { ok: true };
}));

// ---------- Mitglied ----------
const joinTarget = (req) => {
  const issuer = getIssuerByJoinCode.get(String(req.params.code));
  if (!issuer) throw Object.assign(new Error('Dieser Einladungslink ist ungültig oder wurde ersetzt.'), { status: 404, code: 'bad-link' });
  return issuer;
};
issuerRouter.get('/join/:code', route((req) => {
  const issuer = joinTarget(req);
  const m = getMembership.get(issuer.id, req.user.id);
  return {
    name: issuer.name, did: issuer.did, network: issuer.network,
    membership: m ? memberView(m) : null,
  };
}));
issuerRouter.post('/join/:code', route((req) => {
  const issuer = joinTarget(req);
  const label = cleanName(req.body?.label);
  if (!getUserDid(req.user.id)) throw Object.assign(new Error('Zuerst Wallet anlegen.'), { code: 'no-wallet' });
  if (listIssuerMembers.all(issuer.id).length >= MAX_MEMBERS) throw new Error('Dieser Verein nimmt gerade keine weiteren Anfragen an.');
  requestMembership.run(randomUUID(), issuer.id, req.user.id, encrypt(Buffer.from(label, 'utf8')), now());
  return { ok: true };
}));
issuerRouter.delete('/join/:code', route((req) => {
  const m = getMembership.get(joinTarget(req).id, req.user.id);
  if (m?.status === 'requested') deleteIssuerMember.run(m.id);
  return { ok: true };
}));
