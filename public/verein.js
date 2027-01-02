// Aussteller-Seite für Vereine: einrichten, Mitglieder annehmen, verlängern, sperren.
// Unterschrieben wird nur hier im Browser; der Schlüssel verlässt das Gerät nicht.
import { getPrfOutput, unwrapSeed } from '/prf.js';
import { signIotaTransactionBytes } from '/iota-sign.js';
import { signMemberCredential } from '/identity-oid4.js';
import { obUrl } from '/ob-path.js';

const $ = (s) => document.querySelector(s);
const show = (el, on = true) => el.classList.toggle('hidden', !on);
const joinCode = new URLSearchParams(location.search).get('join');

const TEXT = {
  de: {
    requested: 'Anfrage gesendet. Der Verein muss sie noch annehmen.', issued: '✅ Dein Nachweis liegt in deiner Wallet, gültig bis {date}.',
    expired: 'Dein Nachweis ist abgelaufen. Bitte den Verein um Verlängerung.', revoked: 'Der Verein hat deinen Nachweis gesperrt. Du kannst neu anfragen.',
    until: 'gültig bis {date}', isExpired: 'abgelaufen am {date}', isRevoked: 'gesperrt',
    accept: 'Annehmen', reject: 'Ablehnen', renew: 'Verlängern', revoke: 'Sperren', remove: 'Entfernen',
    noRequests: 'Keine offenen Anfragen.', noMembers: 'Noch keine Mitglieder.', copied: '✓ Kopiert',
    sureRevoke: 'Nachweis von {name} endgültig sperren?', sureRotate: 'Der bisherige Link funktioniert dann nicht mehr. Fortfahren?',
    sureRemove: '{name} aus der Liste entfernen?',
    work: 'Einen Moment …', confirm: 'Bitte mit Passkey bestätigen …', chain: 'Wird auf der Blockchain gespeichert …',
    doneSetup: 'Dein Verein ist eingerichtet.', doneIssue: '✅ Ausgestellt: {n}', doneRevoke: 'Nachweis gesperrt.',
    pendingRevoke: 'Die Sperrung ist gesendet, aber noch nicht bestätigt. Lade die Seite in einer Minute neu.',
    cancelled: 'Abgebrochen.', noPrf: 'Dieser Browser oder Passkey kann deine Wallet nicht öffnen. Nimm das Gerät, mit dem du auch IOTA sendest.',
    gas: 'Nicht genug IOTA für die Gebühr. Lade zuerst diese Adresse auf: {address}',
  },
  en: {
    requested: 'Request sent. The club still has to accept it.', issued: '✅ Your proof is in your wallet, valid until {date}.',
    expired: 'Your proof has expired. Ask the club to renew it.', revoked: 'The club revoked your proof. You can request a new one.',
    until: 'valid until {date}', isExpired: 'expired on {date}', isRevoked: 'revoked',
    accept: 'Accept', reject: 'Decline', renew: 'Renew', revoke: 'Revoke', remove: 'Remove',
    noRequests: 'No open requests.', noMembers: 'No members yet.', copied: '✓ Copied',
    sureRevoke: 'Permanently revoke the proof of {name}?', sureRotate: 'The current link will stop working. Continue?',
    sureRemove: 'Remove {name} from the list?',
    work: 'One moment …', confirm: 'Please confirm with your passkey …', chain: 'Saving to the blockchain …',
    doneSetup: 'Your club is set up.', doneIssue: '✅ Issued: {n}', doneRevoke: 'Proof revoked.',
    pendingRevoke: 'The revocation was sent but is not confirmed yet. Reload this page in a minute.',
    cancelled: 'Cancelled.', noPrf: 'This browser or passkey cannot open your wallet. Use the device you also send IOTA with.',
    gas: 'Not enough IOTA for the fee. Top up this address first: {address}',
  },
};
let lang = 'en';
try { lang = localStorage.getItem('ob_lang') || navigator.language; } catch { lang = navigator.language; }
lang = (lang || '').startsWith('de') ? 'de' : 'en';
const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, () => v), TEXT[lang][key]);
const date = (sec) => new Date(sec * 1000).toLocaleDateString(lang);

let data = null; // letzter Stand vom Server
let busy = false;

async function api(path, body, method) {
  const res = await fetch(obUrl(path), {
    method: method || (body !== undefined ? 'POST' : 'GET'), credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `HTTP ${res.status}`), { code: out.code, status: res.status });
  return out;
}
const msg = (text, ok = true) => { $('#msg').textContent = text; $('#msg').className = `msg ${ok ? 'ok' : 'err'}`; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Eine Aktion zur Zeit; Fehler verständlich anzeigen. */
async function run(action) {
  if (busy) return;
  busy = true;
  document.querySelectorAll('main button').forEach((b) => { b.disabled = true; });
  msg(t('work'));
  try { await action(); } catch (err) {
    msg(err.name === 'NotAllowedError' ? t('cancelled')
      : err.code === 'insufficient-gas' ? t('gas', { address: data?.address || '' }) : err.message, false);
  } finally {
    busy = false;
    document.querySelectorAll('main button').forEach((b) => { b.disabled = false; });
  }
}

/** Wallet-Schlüssel per Passkey öffnen, benutzen und sofort löschen. */
async function withSeed(use) {
  msg(t('confirm'));
  const { keys } = await api('/api/wallet/custody');
  const out = await getPrfOutput(keys.map((k) => k.credential_id));
  const row = out && keys.find((k) => k.credential_id === out.credentialId);
  if (!row) throw new Error(t('noPrf'));
  const seed = await unwrapSeed(row.wrapped, out.prf);
  try { return await use(seed); } finally { seed.fill(0); }
}

async function sendTx(txBytesB64) {
  const bytes = Uint8Array.from(atob(txBytesB64), (c) => c.charCodeAt(0));
  const signatureB64 = await withSeed((seed) => signIotaTransactionBytes(bytes, seed));
  msg(t('chain'));
  await api('/api/issuer/tx', { txBytesB64, signatureB64 });
}

// ---------- Verein ----------
async function setup(name) {
  const tx = await api('/api/issuer/setup/prepare', { name });
  if (!tx.ready) await sendTx(tx.txBytesB64);
  for (let i = 0; ; i++) {
    try { await api('/api/issuer/setup/finish', { name }); break; } catch (err) {
      if (err.code !== 'not-ready' || i >= 7) throw err;
      await wait(2000);
    }
  }
  await load();
  msg(t('doneSetup'));
}

async function issue(memberIds) {
  let n = 0;
  for (let i = 0; i < memberIds.length; i += 20) {
    const { items } = await api('/api/issuer/issue/prepare', { memberIds: memberIds.slice(i, i + 20), months: Number($('#months').value) });
    const signed = await withSeed(async (seed) => {
      const out = [];
      for (const it of items) out.push({ memberId: it.memberId, jwt: await signMemberCredential(it.signingInput, data.issuer.did, seed) });
      return out;
    });
    msg(t('work'));
    n += (await api('/api/issuer/issue/submit', { items: signed })).issued;
  }
  await load();
  msg(t('doneIssue', { n }));
}

async function revoke(id) {
  await sendTx((await api('/api/issuer/revoke/prepare', { memberIds: [id] })).txBytesB64);
  for (let i = 0; i < 6; i++) {
    await load();
    if (data.members.find((m) => m.id === id)?.status === 'revoked') return msg(t('doneRevoke'));
    await wait(1500);
  }
  msg(t('pendingRevoke'), false);
}

function memberRow(m, buttons) {
  const row = document.createElement('div');
  row.className = 'cred-item';
  const main = document.createElement('div');
  main.className = 'cred-main';
  const label = document.createElement('div');
  label.className = 'cred-label';
  label.textContent = m.label;
  const sub = document.createElement('div');
  sub.className = 'muted small';
  sub.textContent = m.status === 'requested' ? date(m.createdAt) : m.status === 'revoked' ? t('isRevoked')
    : t(m.expired ? 'isExpired' : 'until', { date: date(m.expiresAt) });
  main.append(label, sub);
  row.append(main);
  for (const [key, action, sure] of buttons) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ghost small';
    b.textContent = t(key);
    b.dataset.action = key;
    b.onclick = () => { if (!sure || confirm(t(sure, { name: m.label }))) run(() => action(m.id)); };
    row.append(b);
  }
  return row;
}

const remove = async (id) => { await api(`/api/issuer/members/${encodeURIComponent(id)}`, undefined, 'DELETE'); await load(); msg(''); };

function fill(box, rows, empty) {
  box.replaceChildren(...rows);
  if (!rows.length) box.textContent = empty;
}

function renderClub() {
  const { issuer, members } = data;
  $('#club-title').textContent = issuer.name;
  $('#club-did').textContent = issuer.did;
  show($('#testnet-note'), data.network !== 'mainnet');
  show($('#chain-note'), !data.chainOk);
  const link = new URL(obUrl(`/verein.html?join=${issuer.joinCode}`), location.origin).href;
  $('#join-link').textContent = link;
  const qr = window.qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  $('#join-qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });

  const open = members.filter((m) => m.status === 'requested');
  fill($('#requests'), open.map((m) => memberRow(m, [['accept', (id) => issue([id])], ['reject', remove]])), t('noRequests'));
  show($('#btn-all'), open.length > 1);
  $('#btn-all').onclick = () => run(() => issue(open.map((m) => m.id)));
  fill($('#members'), members.filter((m) => m.status !== 'requested').map((m) => memberRow(m,
    m.status === 'revoked' ? [['remove', remove, 'sureRemove']]
      : [['renew', (id) => issue([id])], m.expired ? ['remove', remove, 'sureRemove'] : ['revoke', revoke, 'sureRevoke']])), t('noMembers'));
}

// ---------- Mitglied ----------
function renderJoin() {
  const m = data.membership;
  $('#join-name').textContent = data.name;
  $('#join-did').textContent = data.did;
  show($('#join-form'), !m || m.status === 'revoked');
  show($('#btn-withdraw'), m?.status === 'requested');
  $('#join-state').textContent = m ? t(m.expired ? 'expired' : m.status, { date: m.expiresAt ? date(m.expiresAt) : '' }) : '';
}

// ---------- Anzeige ----------
function render() {
  document.documentElement.lang = lang;
  $('#lang').textContent = lang === 'de' ? 'English' : 'Deutsch';
  document.querySelectorAll('[data-de]').forEach((el) => { el.textContent = el.dataset[lang]; });
  if (!data) return;
  show($('#v-join'), !!joinCode);
  show($('#v-setup'), !joinCode && !data.issuer);
  show($('#v-club'), !joinCode && !!data.issuer);
  if (joinCode) return renderJoin();
  document.querySelectorAll('.net-name').forEach((el) => { el.textContent = data.network; });
  show($('#setup-form'), data.selfCustody);
  show($('#setup-blocked'), !data.selfCustody);
  if (data.issuer) renderClub();
}

async function load() {
  data = await api(joinCode ? `/api/issuer/join/${encodeURIComponent(joinCode)}` : '/api/issuer');
  render();
}

$('#lang').onclick = () => {
  lang = lang === 'de' ? 'en' : 'de';
  try { localStorage.setItem('ob_lang', lang); } catch { /* ohne Speicher */ }
  render();
};
$('#btn-login').onclick = () => {
  sessionStorage.setItem('ob_club_return', joinCode ? `?join=${joinCode}` : '');
  location.href = obUrl('/');
};
$('#setup-form').onsubmit = (e) => { e.preventDefault(); run(() => setup($('#club-name').value)); };
$('#join-form').onsubmit = (e) => {
  e.preventDefault();
  run(async () => { await api(`/api/issuer/join/${encodeURIComponent(joinCode)}`, { label: $('#join-label').value }); await load(); msg(''); });
};
$('#btn-withdraw').onclick = () => run(async () => {
  await api(`/api/issuer/join/${encodeURIComponent(joinCode)}`, undefined, 'DELETE'); await load(); msg('');
});
$('#btn-rotate').onclick = () => { if (confirm(t('sureRotate'))) run(async () => { await api('/api/issuer/join-code', {}); await load(); msg(''); }); };
$('#btn-copy').onclick = async () => { await navigator.clipboard.writeText($('#join-link').textContent); msg(t('copied')); };

render();
load().catch((err) => {
  if (err.status === 401) show($('#v-login'));
  else msg(err.message, false);
});
