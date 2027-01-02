// Orange-Bar App-Logik: Passkey-Auth (+ optionale 2FA), Wallet, Senden mit
// Passkey-Bestätigung, NFTs, Aktivität, Netzwerk-Umschalter, Admin-Gas-Station
// und In-Game-Zahlungsanfragen (?pay=…).
import { passkeySupported, createPasskey, getPasskeyAssertion } from '/webauthn-client.js';
import { LANGS, detectLang, setLang, getLang, t, applyI18n } from '/i18n.js';
import {
  getPrfOutput, wrapSeed, unwrapSeed, prfMaybeSupported, deriveSeedFromPrf, probePrfSupport,
  withPrfEval, prfFromExtensionResults,
} from '/prf.js';
import {
  signIotaTransactionBytes, hexToBytes, addressFromSeed, publicKeyFromSeed,
  signPersonalMessage, walletSetupMessage,
} from '/iota-sign.js';
import { encodePrivateKey, decodePrivateKey } from '/wallet-key.js';
import { obUrl } from '/ob-path.js';
import { createAppConnect } from '/app-connect.js';
import { signOid4vciProofJwt, signOid4vpJwt, chosenOid4vpMatch } from '/identity-oid4.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const show = (el, on = true) => el?.classList.toggle('hidden', !on);

const NANOS = 1_000_000_000n;

/** Nutzerfreundliche, übersetzte Meldung für Sendefehler. */
function sendErrorMessage(err) {
  if (err?.name === 'NotAllowedError') return t('send.confirmCancelled');
  if (err?.code === 'insufficient-balance') return t('send.insufficient');
  return err?.message || String(err);
}

async function api(path, body, method, signal) {
  const res = await fetch(obUrl(path), {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `${t('common.error')} ${res.status}`);
    if (data.code) err.code = data.code; // maschinenlesbar, z. B. für übersetzte Meldungen
    throw err;
  }
  return data;
}

function fmtIota(nanosStr) {
  const nanos = BigInt(nanosStr);
  const sign = nanos < 0n ? '-' : '';
  const abs = nanos < 0n ? -nanos : nanos;
  const whole = abs / NANOS;
  const frac = (abs % NANOS).toString().padStart(9, '0').replace(/0+$/, '').slice(0, 4);
  return `${sign}${whole}${frac ? ',' + frac : ''}`;
}

function parseIotaToNanos(text) {
  const t = String(text).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,9})?$/.test(t)) return null;
  const [w, f = ''] = t.split('.');
  return (BigInt(w) * NANOS + BigInt(f.padEnd(9, '0'))).toString();
}

function setMsg(el, text, ok = false) {
  el.textContent = text || '';
  el.className = el.className.replace(/\b(ok|err)\b/g, '').trim();
  if (text) el.classList.add(ok ? 'ok' : 'err');
}

const short = (a) => (a && a.length > 20 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a || '');
const buzz = (ms = 12) => navigator.vibrate?.(ms);

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  show(el, true);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => show(el, false), 2600);
}

function renderQr(el, text) {
  try {
    const qr = window.qrcode(0, 'M'); // Version automatisch
    qr.addData(text);
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch {
    el.innerHTML = `<code class="wrap small">${escHtml(text)}</code>`;
  }
}

// ---------- Zustand ----------
const state = {
  user: null, address: null, network: 'testnet', networks: ['testnet', 'devnet', 'mainnet'],
  selfCustody: true, custodialMode: false, version: '',
  prfSupported: null, prfChecking: false,
  barkeeperCanCreate: true, barkeeperMode: 'open', barkeeperHasProjects: false,
};

function usesSelfCustodySigning() {
  return state.selfCustody;
}

// Altkonto aus der Custodial-Zeit auf einem Non-Custodial-Server: Der Server
// darf nicht mehr signieren, das Wallet kann aber noch nicht selbst signieren –
// erst die Migration (Self-Custody-Toggle) macht es wieder sendefähig.
function needsCustodyMigration() {
  return !state.custodialMode && !state.selfCustody;
}

function applyModeUi() {
  show($('#custodial-warn'), state.custodialMode);
  show($('#non-custodial-note'), !state.custodialMode);
  show($('#custodial-banner'), state.custodialMode);
  const scRow = $('#sc-toggle')?.closest('.toggle-row');
  if (scRow) show(scRow, state.custodialMode);
  renderPrfStatus();
  updateRegisterForPrf();
}

function updateRegisterForPrf() {
  const btn = $('#btn-register');
  if (!btn) return;
  const block = !state.custodialMode && state.prfSupported === false;
  btn.disabled = block;
  btn.setAttribute('aria-disabled', block ? 'true' : 'false');
}

/** Fehlt PRF am PC, geht dasselbe Wallet mit der Browser-Erweiterung. Auf dem Handy gibt es sie nicht. */
function renderIotaWalletHint(failed = false) {
  const mobile = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const pcWithoutPrf = !mobile && !state.custodialMode && passkeySupported() && state.prfSupported === false;
  const banner = $('#pc-noprf');
  if (pcWithoutPrf && banner.classList.contains('hidden')) {
    try { renderQr($('#pc-noprf-qr'), location.href.split('#')[0]); } catch { /* Adresse zu lang: Text reicht */ }
  }
  show(banner, pcWithoutPrf);
  show($('#iota-wallet-hint'), !mobile && !state.custodialMode && !pcWithoutPrf && (failed || state.prfSupported === false));
  return pcWithoutPrf;
}

function renderPrfStatus() {
  // Ohne PRF ließe sich ein importierter Schlüssel hier nicht schützen.
  show($('#import-key'), !state.custodialMode && passkeySupported() && state.prfSupported !== false);
  const pcWithoutPrf = renderIotaWalletHint();
  const box = $('#prf-status');
  if (!box) return;
  if (pcWithoutPrf || state.custodialMode || !passkeySupported()) {
    show(box, false);
    return;
  }
  show(box, true);
  const icon = $('#prf-status-icon');
  const title = $('#prf-status-title');
  const detail = $('#prf-status-detail');
  const alt = $('#prf-status-alt');
  box.classList.remove('prf-status--ok', 'prf-status--no', 'prf-status--unknown', 'prf-status--checking');

  if (state.prfChecking) {
    box.classList.add('prf-status--checking');
    if (icon) icon.textContent = '…';
    if (title) title.textContent = t('prf.checking');
    if (detail) detail.textContent = '';
    if (alt) show(alt, false);
    return;
  }

  if (state.prfSupported === true) {
    box.classList.add('prf-status--ok');
    if (icon) icon.textContent = '✓';
    if (title) title.textContent = t('prf.ok.title');
    if (detail) detail.textContent = t('prf.ok.detail');
    if (alt) show(alt, false);
  } else if (state.prfSupported === false) {
    box.classList.add('prf-status--no');
    if (icon) icon.textContent = '✗';
    if (title) title.textContent = t('prf.no.title');
    if (detail) detail.textContent = t('prf.no.detail');
    if (alt) {
      alt.innerHTML = t('prf.no.alt');
      show(alt, true);
    }
  } else {
    box.classList.add('prf-status--unknown');
    if (icon) icon.textContent = '?';
    if (title) title.textContent = t('prf.unknown.title');
    if (detail) detail.textContent = t('prf.unknown.detail');
    if (alt) {
      alt.innerHTML = t('prf.no.alt');
      show(alt, true);
    }
  }
}

async function refreshPrfStatus() {
  if (state.custodialMode || !passkeySupported()) {
    state.prfSupported = null;
    state.prfChecking = false;
    renderPrfStatus();
    updateRegisterForPrf();
    return;
  }
  state.prfChecking = true;
  renderPrfStatus();
  const result = await probePrfSupport();
  state.prfSupported = result.supported;
  state.prfChecking = false;
  renderPrfStatus();
  updateRegisterForPrf();
}

async function loadAppConfig() {
  try {
    const cfg = await api('/api/config');
    state.custodialMode = !!cfg.custodialMode;
    state.selfCustody = !state.custodialMode;
    state.version = cfg.version || state.version;
    state.barkeeperMode = cfg.barkeeperMode || 'open';
    state.rpId = cfg.rpId || null;
    state.trustedApps = cfg.trustedApps || null;
    applyModeUi();
    applyBarkeeperUi();
    renderLegalFooters();
  } catch { /* Offline/Startup */ }
}

/**
 * Transaktionen und Signaturen nur von freigegebenen Apps annehmen; zurück geht es
 * nur zur selben App. Sonst könnte ein präparierter Link beliebige Tx vorlegen.
 */
async function assertTrustedApp(appUrl, returnUrl) {
  state.trustedApps ||= (await api('/api/config')).trustedApps || [];
  let origin;
  let back;
  try {
    origin = new URL(appUrl).origin;
    back = new URL(returnUrl).origin;
  } catch { throw new Error(t('app.untrusted')); }
  if (origin !== back || !state.trustedApps.includes(origin)) throw new Error(t('app.untrusted'));
  // Direkt nach dem Start ist der Verwahrungsmodus evtl. noch nicht geladen – er entscheidet,
  // wie signiert wird.
  const custody = await api('/api/wallet/custody');
  state.selfCustody = !!custody.selfCustody;
  state.credentials = custody.credentials || [];
}

let cachedLegalFooter = null;

const SECURITY_DOC_URL = 'https://github.com/lohegrimmig/Orange-Bar/blob/main/docs/SECURITY.md#f%C3%BCr-nutzer-v130';

function renderLegalFooters(legal) {
  if (legal !== undefined) cachedLegalFooter = legal;
  const src = legal ?? cachedLegalFooter;
  const links = src?.links || {
    impressum: '/legal/impressum',
    privacy: '/legal/datenschutz',
    terms: '/legal/agb',
  };
  const op = src?.configured && src.operatorName
    ? `<span class="legal-op">${escHtml(src.operatorName)}</span> · `
    : '';
  const ver = state.version
    ? `<span class="legal-ver">v${escHtml(state.version)}</span> · `
    : '';
  const html = `${op}${ver}`
    + `<a href="${SECURITY_DOC_URL}" target="_blank" rel="noopener noreferrer">${t('legal.security')}</a> · `
    + `<a href="${links.impressum}">${t('legal.impressum')}</a> · `
    + `<a href="${links.privacy}">${t('legal.privacy')}</a> · `
    + `<a href="${links.terms}">${t('legal.terms')}</a>`;
  for (const id of ['#legal-footer-auth', '#legal-footer-settings']) {
    const el = $(id);
    if (el) el.innerHTML = html;
  }
}

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadLegalFooter() {
  try {
    const legal = await api('/api/legal');
    renderLegalFooters(legal);
  } catch {
    renderLegalFooters(null);
  }
}

/** Pending Wallet-Setup wenn PRF nicht im ersten Passkey-Schritt kam (iOS braucht frischen Tap). */
let pendingWalletSetup = null;

function authErrorMessage(err) {
  const msg = String(err?.message || err || '');
  if (err?.name === 'NotAllowedError' || /cancel+ed|abgebrochen|not allowed|timed out/i.test(msg)) {
    return t('common.cancelled');
  }
  return msg;
}

function prfOutFromCredResponse(response) {
  const prf = prfFromExtensionResults(response?.clientExtensionResults);
  if (!prf?.length) return null;
  return { prf, credentialId: response.rawId || response.id };
}

/** Non-Custodial: Wallet per Passkey-PRF anlegen – Server erhält nie den Klartext-Seed. */
async function setupNonCustodialWallet(credentialIds = [], existingPrf = null) {
  if (!prfMaybeSupported()) throw new Error(t('sc.noprf'));
  const out = existingPrf?.prf
    ? {
        prf: existingPrf.prf,
        credentialId: existingPrf.credentialId || credentialIds[0],
      }
    : await getPrfOutput(credentialIds);
  // Assertion ok, aber keine PRF-Bytes → dieser Passkey hat kein hmac-secret.
  if (!out?.prf) throw new Error(t('sc.noprfPasskey'));
  const seed = importedSeed() || await deriveSeedFromPrf(out.prf);
  const address = await addressFromSeed(seed);
  const pub = await publicKeyFromSeed(seed);
  const wrapped = await wrapSeed(seed, out.prf);
  const pubB64 = btoa(String.fromCharCode(...new Uint8Array(pub)));
  // Besitznachweis: Server registriert die Adresse nur mit gültiger Signatur.
  const rpId = state.rpId || (await api('/api/config')).rpId;
  const userId = state.user?.id || (await api('/api/auth/me')).user?.id;
  const proofSignatureB64 = await signPersonalMessage(walletSetupMessage({ rpId, userId, address }), seed);
  const setup = await api('/api/wallet/setup', {
    credentialId: out.credentialId, address, wrapped, publicKeyB64: pubB64, proofSignatureB64,
  });
  seed.fill(0);
  $('#import-key-input').value = '';
  state.selfCustody = true;
  return setup;
}

/** Seed aus dem Import-Feld; null, wenn es leer ist. Wirft bei ungültiger Eingabe. */
function importedSeed() {
  const text = $('#import-key-input').value.trim();
  if (!text || state.custodialMode) return null;
  try {
    return decodePrivateKey(text);
  } catch (err) {
    throw new Error(t(err.key || 'key.badFormat'));
  }
}

/** Zeigt zur Kontrolle die Adresse, die zum eingegebenen Schlüssel gehört. */
async function previewImportKey() {
  const input = $('#import-key-input');
  const text = input.value;
  const msg = $('#import-key-msg');
  try {
    const seed = importedSeed();
    if (!seed) return setMsg(msg, '');
    const address = await addressFromSeed(seed);
    seed.fill(0);
    if (input.value === text) setMsg(msg, `${t('key.address')} ${address}`, true);
  } catch (err) {
    setMsg(msg, err.message);
  }
}

function hidePrfFailPanel() {
  const panel = $('#prf-fail-panel');
  if (panel) show(panel, false);
  const qr = $('#prf-fail-qr');
  if (qr) qr.innerHTML = '';
}

function showPrfFailPanel(messageKey) {
  const panel = $('#prf-fail-panel');
  if (!panel) return;
  const title = $('#prf-fail-title');
  const detail = $('#prf-fail-detail');
  const phone = $('#prf-fail-phone');
  if (title) title.textContent = t(messageKey);
  if (detail) {
    detail.textContent = messageKey === 'sc.noprfPasskey'
      ? t('sc.noprf')
      : '';
    show(detail, !!detail.textContent);
  }
  if (phone) phone.textContent = t('sc.noprfPhoneHint');
  const qr = $('#prf-fail-qr');
  if (qr) {
    try {
      renderQr(qr, location.href.split('#')[0]);
    } catch {
      qr.innerHTML = '';
    }
  }
  show(panel, true);
  renderIotaWalletHint(true);
}

function abortWalletSetupForPrf(messageKey) {
  pendingWalletSetup = null;
  show($('#wallet-setup-step'), false);
  setMsg($('#auth-msg'), t(messageKey));
  showPrfFailPanel(messageKey);
  renderPrfStatus();
}

async function finishAuth(result, existingPrf = null) {
  if (result.custodialMode != null) state.custodialMode = !!result.custodialMode;
  if (result.needsWalletSetup) {
    const ids = result.credentialId ? [result.credentialId] : [];
    // iOS: zweites credentials.get() ohne frischen Tap → NotAllowedError („Canceled“).
    // PRF möglichst aus dem ersten Passkey-Schritt; sonst expliziter Button.
    if (!existingPrf?.prf) {
      // Bekannt ohne PRF: keinen zweiten Confirm-Button anbieten (Sackgasse).
      if (!state.custodialMode && state.prfSupported === false) {
        abortWalletSetupForPrf('sc.noprf');
        return;
      }
      pendingWalletSetup = { result };
      show($('#wallet-setup-step'), true);
      setMsg($('#auth-msg'), t('wallet.tapSetup'), true);
      return;
    }
    setMsg($('#auth-msg'), t('wallet.settingUp'), true);
    // Scheitert es (z. B. Schlüssel schon vergeben), kann der Nutzer korrigieren und noch einmal bestätigen.
    pendingWalletSetup = { result };
    const setup = await setupNonCustodialWallet(ids, existingPrf).catch((err) => {
      show($('#wallet-setup-step'), true);
      throw err;
    });
    result.address = setup.address;
    pendingWalletSetup = null;
    show($('#wallet-setup-step'), false);
  } else if (!result.address) {
    try {
      const s = await api('/api/wallet/summary');
      result.address = s.address;
    } catch { /* noch kein Wallet */ }
  }
  if (!result.address) {
    setMsg($('#auth-msg'), t('wallet.missing'));
    return;
  }
  if ($('#import-key-input').value.trim()) {
    $('#import-key-input').value = '';
    toast(t('key.onlyNew'));
  }
  if (!state.custodialMode) state.selfCustody = true;
  enterWallet(result);
}

/** Zweiter Face-ID-Schritt mit frischem User-Gesture (iOS). */
async function confirmWalletSetup() {
  if (!pendingWalletSetup?.result) return;
  const { result } = pendingWalletSetup;
  setMsg($('#auth-msg'), t('wallet.settingUp'), true);
  try {
    const ids = result.credentialId ? [result.credentialId] : [];
    const setup = await setupNonCustodialWallet(ids);
    result.address = setup.address;
    pendingWalletSetup = null;
    show($('#wallet-setup-step'), false);
    buzz(20);
    if (!state.custodialMode) state.selfCustody = true;
    enterWallet(result);
  } catch (err) {
    setMsg($('#auth-msg'), authErrorMessage(err));
    // Nach PRF-Misserfolg Setup-UI schließen, damit nicht endlos „noch einmal“ steht.
    if (err?.message === t('sc.noprf') || err?.message === t('sc.noprfPasskey')) {
      pendingWalletSetup = null;
      show($('#wallet-setup-step'), false);
      showPrfFailPanel(err.message === t('sc.noprfPasskey') ? 'sc.noprfPasskey' : 'sc.noprf');
      renderPrfStatus();
    }
  }
}
// ---------- Auth ----------
/** Async-Clipboard ist im fremden iframe ohne `clipboard-write` und auf
 *  unsicheren Origins gesperrt. Dann bleibt nur der Auswahl-Fallback,
 *  solange die Nutzeraktion noch gilt. */
function clipboardWriteAllowed() {
  if (!window.isSecureContext || !navigator.clipboard?.writeText) return false;
  // Auf der eigenen Seite die Async-Clipboard nutzen. Im fremden iframe
  // (Portal) fehlt sie, bis das iframe `clipboard-write` erlaubt – Chrome
  // meldet das über featurePolicy, nicht immer über permissionsPolicy.
  if (window.self === window.top) return true;
  const policy = document.permissionsPolicy || document.featurePolicy;
  if (!policy || typeof policy.allowsFeature !== 'function') return true;
  try { return policy.allowsFeature('clipboard-write'); }
  catch { return true; }
}

function copyWithExecCommand(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '0';
  ta.style.left = '0';
  ta.style.width = '2em';
  ta.style.height = '2em';
  ta.style.padding = '0';
  ta.style.border = 'none';
  ta.style.outline = 'none';
  ta.style.boxShadow = 'none';
  ta.style.background = 'transparent';
  ta.style.fontSize = '16px';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); }
  catch { ok = false; }
  finally {
    ta.remove();
  }
  return ok;
}

async function copyText(text) {
  const value = String(text || '').trim();
  if (!value) throw new Error('empty');
  if (clipboardWriteAllowed()) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch { /* Fallback, solange die Klick-Geste noch gilt */ }
  }
  if (!copyWithExecCommand(value)) throw new Error('copy failed');
}

/** In fremdem iframe (ILF-Portal): Storage Access + Partitioned-Cookies (Server: ORANGE_SESSION_CROSS_SITE). */
async function ensureEmbedStorageAccess() {
  if (window.self === window.top) return;
  if (!document.requestStorageAccess) return;
  try {
    if (await document.hasStorageAccess()) return;
    await document.requestStorageAccess();
  } catch {
    /* Nutzer hat abgelehnt oder Browser nutzt CHIPS ohne SAA */
  }
}

async function register() {
  const username = $('#username').value.trim();
  setMsg($('#auth-msg'), '');
  await ensureEmbedStorageAccess();
  show($('#wallet-setup-step'), false);
  hidePrfFailPanel();
  if (!state.custodialMode && state.prfSupported === false) {
    setMsg($('#auth-msg'), t('prf.blockRegister'));
    showPrfFailPanel('sc.noprf');
    return;
  }
  if (!state.custodialMode && !prfMaybeSupported()) {
    setMsg($('#auth-msg'), t('sc.noprf'));
    showPrfFailPanel('sc.noprf');
    return;
  }
  try {
    importedSeed()?.fill(0); // Tippfehler melden, bevor ein Konto entsteht
    const { challengeId, options } = await api('/api/auth/register/options', { username });
    const pkOptions = state.custodialMode ? options : withPrfEval(options);
    const response = await createPasskey(pkOptions);
    const prfOut = prfOutFromCredResponse(response);
    const result = await api('/api/auth/register/verify', { challengeId, response });
    buzz(20);
    await finishAuth(result, prfOut);
  } catch (err) {
    setMsg($('#auth-msg'), authErrorMessage(err));
  }
}

async function login() {
  const username = $('#username').value.trim();
  setMsg($('#auth-msg'), '');
  await ensureEmbedStorageAccess();
  show($('#wallet-setup-step'), false);
  hidePrfFailPanel();
  try {
    const { challengeId, options } = await api('/api/auth/login/options', { username });
    // Kein PRF im Login-Get: manche Passkeys ohne hmac-secret scheitern sonst komplett.
    // Wallet-Setup (falls nötig) läuft über btn-wallet-setup mit frischem User-Gesture.
    let response;
    try {
      response = await getPasskeyAssertion(options);
    } catch (err) {
      // Der Server verrät nicht mehr, ob ein Name existiert – bei Name + Abbruch daher
      // auf beide Ursachen hinweisen.
      if (username && err?.name === 'NotAllowedError') throw new Error(t('login.noPasskey'));
      throw err;
    }
    const result = await api('/api/auth/login/verify', { challengeId, response });
    if (result.twoFactorRequired) {
      sessionStorage.setItem('ob_2fa_ticket', result.ticket);
      pendingWalletSetup = null;
      show($('#totp-login'), true);
      $('#totp-login-code').focus();
      return;
    }
    buzz(20);
    await finishAuth(result, null);
  } catch (err) {
    setMsg($('#auth-msg'), authErrorMessage(err));
  }
}

async function submitLoginTotp() {
  const ticket = sessionStorage.getItem('ob_2fa_ticket');
  try {
    const result = await api('/api/auth/login/2fa', { ticket, code: $('#totp-login-code').value });
    sessionStorage.removeItem('ob_2fa_ticket');
    show($('#totp-login'), false);
    buzz(20);
    await finishAuth(result, null);
  } catch (err) {
    setMsg($('#totp-login-msg'), authErrorMessage(err));
  }
}

async function logout() {
  await api('/api/auth/logout', {});
  location.href = '/';
}

// ---------- Wallet ----------
function enterWallet({ address, user, networks, barkeeperCanCreate, barkeeperMode }) {
  state.address = address;
  state.user = user;
  state.network = user.network || 'testnet';
  if (networks) state.networks = networks;
  if (barkeeperCanCreate != null) state.barkeeperCanCreate = !!barkeeperCanCreate;
  if (barkeeperMode) state.barkeeperMode = barkeeperMode;

  show($('#view-auth'), false);
  show($('#view-wallet'), true);
  show($('#net-pill'), true);
  $('#address').textContent = short(address);
  $('#receive-address').textContent = address;
  $('#me-name').textContent = user.username;
  renderQr($('#receive-qr'), address);
  applyNetworkUi();
  applyModeUi();
  renderSettings();
  applyBarkeeperUi();
  goto('home');
  maybeHandlePayRequest();
  maybeHandleMintSignRequest();
  maybeHandleMintBatchRequest();
  maybeHandleBurnSignRequest();
  maybeHandleVoidSignRequest();
  maybeHandleBurnBatchRequest();
  maybeShowAppLoginBanner();
  void maybeHandleVerifyRequest().then(finishAgeCheckReturn);
  maybeHandleIlfMint();
  maybeHandleIlfOwnerSign();
  maybeHandleIlfShopLink();
  maybeHandleIlfMarket();
  appConnect?.show();
  returnToClubPage();
}

/** Wer sich von der Vereinsseite aus anmeldet, kehrt dorthin zurück (nur diese eine eigene Seite). */
function returnToClubPage() {
  const next = sessionStorage.getItem('ob_club_return');
  sessionStorage.removeItem('ob_club_return');
  if (/^(\?join=[\w-]{22})?$/.test(next ?? '-')) location.href = obUrl(`/verein.html${next}`);
}

function applyNetworkUi() {
  document.body.dataset.network = state.network;
  $('#net-label').textContent = state.network;
  $$('#network-choice button').forEach((b) => b.classList.toggle('active', b.dataset.net === state.network));
  $$('.net-opt').forEach((b) => b.classList.toggle('active', b.dataset.net === state.network));
}

async function refreshHome() {
  try {
    const s = await api('/api/wallet/summary');
    $('#balance').classList.remove('skeleton');
    if (s.balance) {
      $('#balance').textContent = `${fmtIota(s.balance.totalBalance)} IOTA`;
      show($('#net-warn'), false);
    } else {
      $('#balance').textContent = '0 IOTA';
      $('#net-warn').textContent = s.networkError || t('common.networkUnreachable');
      show($('#net-warn'), true);
    }
  } catch (err) {
    $('#balance').classList.remove('skeleton');
    $('#net-warn').textContent = err.message;
    show($('#net-warn'), true);
  }
  loadActivity();
  loadHomeCreatures();
}

async function loadActivity() {
  const box = $('#activity');
  try {
    const { items } = await api('/api/wallet/activity');
    if (!items.length) {
      box.innerHTML = `<p class="muted small">${t('home.noActivity')}</p>`;
      return;
    }
    box.innerHTML = '';
    for (const it of items) {
      const incoming = it.amountNanos != null && BigInt(it.amountNanos) > 0n;
      const div = document.createElement('div');
      div.className = 'act-item';
      div.innerHTML = `
        <div class="act-ico ${incoming ? 'in' : ''}">${incoming ? '↙' : '↗'}</div>
        <div class="act-main">
          <div>${incoming ? t('home.received') : t('home.sent')}${it.status !== 'success' ? t('home.failedSuffix') : ''}</div>
          <div class="act-digest">${escHtml(it.digest)}</div>
        </div>
        <div class="act-amount ${incoming ? 'in' : ''}">
          ${it.amountNanos != null ? `${incoming ? '+' : ''}${fmtIota(it.amountNanos)}` : '–'}
        </div>`;
      box.appendChild(div);
    }
  } catch (err) {
    box.innerHTML = `<p class="muted small">${escHtml(err.message)}</p>`;
  }
}

// ---------- Netzwerk wechseln ----------
async function switchNetwork(network) {
  if (network === state.network) return closeSheet();
  if (network === 'mainnet' &&
      !confirm(t('net.mainnetWarning'))) {
    return closeSheet();
  }
  try {
    await api('/api/wallet/network', { network });
    state.network = network;
    applyNetworkUi();
    closeSheet();
    toast(`${t('set.network')}: ${network}`);
    buzz();
    $('#balance').classList.add('skeleton');
    selectedNft = null; // gehört zum vorigen Netzwerk
    resetNftBurn();
    loadNfts();
    refreshHome();
  } catch (err) {
    toast(err.message);
  }
}
const closeSheet = () => show($('#sheet-network'), false);

// ---------- Senden ----------
async function confirmAndSend(prepareBody, msgEl) {
  const { challengeId, options, tx } = await api('/api/wallet/tx/prepare', prepareBody);
  setMsg(msgEl, t('send.confirming'), true);
  const response = await getPasskeyAssertion(options);
  setMsg(msgEl, t('send.sending'), true);
  const result = await api('/api/wallet/tx/confirm', { challengeId, response });
  return { ...result, tx };
}

const b64ToU8 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function sendIota() {
  const msgEl = $('#send-msg');
  setMsg(msgEl, '');
  const to = $('#send-to').value.trim();
  const amountNanos = parseIotaToNanos($('#send-amount').value);
  if (!amountNanos) return setMsg(msgEl, t('send.badAmount'));
  if (needsCustodyMigration()) return setMsg(msgEl, t('sc.migrate'));
  try {
    const payRequestId = sessionStorage.getItem('ob_pay_request') || undefined;
    let result;
    if (usesSelfCustodySigning()) {
      result = await signAndSubmitSelfCustody({ to, amountNanos, payRequestId }, msgEl);
      if (payRequestId) finishPayRequest(result);
    } else {
      result = await confirmAndSend({ kind: 'iota', to, amountNanos, payRequestId }, msgEl);
      if (payRequestId) finishPayRequest(result);
    }
    buzz(25);
    setMsg(msgEl, `${t('send.sentDigest')} ${short(result.digest)}`, true);
    toast(t('send.txConfirmed'));
    refreshHome();
  } catch (err) {
    setMsg(msgEl, sendErrorMessage(err));
  }
}

// Self-Custody / Non-Custodial: Server baut Tx-Bytes, Client signiert lokal per Passkey-PRF.
async function signAndSubmitSelfCustody(buildBody, msgEl) {
  setMsg(msgEl, t('sc.building'), true);
  const { txBytesB64 } = await api('/api/wallet/tx/build', buildBody);
  const { keys } = await api('/api/wallet/custody');
  setMsg(msgEl, t('pay.check'), true);
  const out = await getPrfOutput(keys.map((k) => k.credential_id));
  if (!out) throw new Error(t('sc.noprf'));
  const row = keys.find((k) => k.credential_id === out.credentialId);
  if (!row) throw new Error(t('sc.nokey'));
  const seed = await unwrapSeed(row.wrapped, out.prf);
  const signatureB64 = await signIotaTransactionBytes(b64ToU8(txBytesB64), seed);
  seed.fill(0);
  setMsg(msgEl, t('sc.submitting'), true);
  return api('/api/wallet/tx/submit', {
    txBytesB64, signatureB64, payRequestId: buildBody.payRequestId,
  });
}

// ---------- Popup-Zugang für freigegebene Apps (?connect_app=1) ----------
let appConnect = null;

function startAppConnect() {
  appConnect = createAppConnect({
    api, t, fmtIota, b64ToU8,
    getAddress: () => state.address,
    onLoginNeeded: (msg) => setMsg($('#auth-msg'), msg, true),
    sign: async (kind, bytes) => {
      const { keys } = await api('/api/wallet/custody');
      const out = await getPrfOutput(keys.map((k) => k.credential_id));
      if (!out) throw new Error(t('sc.noprf'));
      const row = keys.find((k) => k.credential_id === out.credentialId);
      if (!row) throw new Error(t('sc.nokey'));
      const seed = await unwrapSeed(row.wrapped, out.prf);
      try {
        return await (kind === 'message' ? signPersonalMessage : signIotaTransactionBytes)(bytes, seed);
      } finally {
        seed.fill(0);
      }
    },
  });
}

// ---------- NFTs ----------
const BURN_ADDRESS = `0x${'0'.repeat(64)}`;
let selectedNft = null;
const MAX_BURN_NFTS = 50;
let burnPicks = null; // Set mit Objekt-IDs, solange mehrere zum Vernichten markiert werden
let sendKind = 'iota';
let nftObjects = [];
let nftNextCursor = null;
let nftFetchBusy = false;
let nftLoadRun = 0;

const NFT_PREF = { collection: 'ob_nft_collection', sort: 'ob_nft_sort', view: 'ob_nft_view' };
const NFT_PAGE_AUTO_MAX = 12;
const nftPrefs = {
  collection: localStorage.getItem(NFT_PREF.collection) || '',
  sort: localStorage.getItem(NFT_PREF.sort) || 'name-asc',
  view: localStorage.getItem(NFT_PREF.view) || 'compact',
};

const NFT_EMBED_KEY = 'ob_embedded_session';
const NFT_MOBILE_MAX = 520;

function nftViewportWidth() {
  const vv = window.visualViewport?.width;
  const inner = window.innerWidth;
  if (vv == null) return inner;
  return Math.min(vv, inner);
}

/** Touch-Gerät / Handy (auch wenn In-App-Browser fälschlich breite Viewports meldet). */
function isNftMobileLayout() {
  const w = nftViewportWidth();
  if (w <= NFT_MOBILE_MAX) return true;
  return window.matchMedia('(pointer: coarse)').matches && w <= 980;
}

/** Aufgerufen aus Spiel/App (Redirect, Popup, Login/Pay/Verify-Deep-Link). */
function isExternalAppSession() {
  const q = new URLSearchParams(location.search);
  if (q.has('pay') || q.has('app_login') || q.has('verify')) return true;
  if (window.opener) return true;
  if (sessionStorage.getItem('ob_app_login')) return true;
  if (sessionStorage.getItem(NFT_EMBED_KEY) === '1') return true;
  try {
    const ref = document.referrer;
    if (ref && new URL(ref, location.origin).origin !== location.origin) return true;
  } catch { /* ignore */ }
  return false;
}

function markEmbeddedSessionIfNeeded() {
  if (isExternalAppSession()) sessionStorage.setItem(NFT_EMBED_KEY, '1');
}

function nftForceCompactLayout() {
  return isNftMobileLayout() || isExternalAppSession() || window.matchMedia('(pointer: coarse)').matches;
}

function nftEffectiveView() {
  return nftForceCompactLayout() ? 'compact' : nftPrefs.view;
}

function applyNftListLayoutClasses(list) {
  const compact = nftEffectiveView() === 'compact';
  list.classList.toggle('compact', compact);
  list.classList.toggle('compact-dense', compact && nftForceCompactLayout());
}

function isCreatureNft(object) {
  return String(object?.type || '').includes('::CreatureNFT');
}

function nftSafeImageUrl(object) {
  const url = String(object?.display?.image_url || object?.display?.imageUrl || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

/** Häkchen „Burn-Adresse“: füllt und sperrt das Adressfeld, beim Abwählen kommt die alte Adresse zurück. */
function syncNftBurn(scope) {
  const to = $(`#${scope}-to`);
  const on = $(`#${scope}-burn`).checked;
  if (on !== to.readOnly) {
    if (on) to.dataset.before = to.value;
    to.value = on ? BURN_ADDRESS : to.dataset.before || '';
    to.readOnly = on;
  }
  show($(`#${scope}-burn-warn`), on);
}

/** Bei jeder neuen Auswahl zurücksetzen, damit das Häkchen nie für ein anderes NFT gilt. */
function resetNftBurn() {
  for (const scope of ['nft', 'send-nft']) {
    $(`#${scope}-burn`).checked = false;
    syncNftBurn(scope);
  }
}

function selectNft(object) {
  if (selectedNft?.objectId !== object.objectId) resetNftBurn();
  selectedNft = object;
}

function setSendKind(kind) {
  sendKind = kind;
  $$('#send-kind-seg button').forEach((b) => b.classList.toggle('active', b.dataset.kind === kind));
  show($('#send-iota-block'), kind === 'iota');
  show($('#send-nft-block'), kind === 'nft');
  setMsg($('#send-msg'), '');
  if (kind === 'nft') loadNfts();
}

/** NFT-Auswahl im Reiter „Senden“. */
function renderSendNftPicker(status = '') {
  const list = $('#send-nft-list');
  show($('#btn-send-nft-more'), !!nftNextCursor && !nftFetchBusy);
  if (status || !nftObjects.length) {
    const p = document.createElement('p');
    p.className = 'muted small';
    p.textContent = status || t('nft.none');
    return list.replaceChildren(p);
  }
  list.replaceChildren();
  for (const o of [...nftObjects].sort(compareNfts)) {
    appendStandardNftTile(list, o, () => { setMsg($('#send-msg'), ''); renderSendNftPicker(); renderNftList(); });
  }
}

/** Sichtbare NFTs im Reiter „NFTs“ (nach Sammlung gefiltert, sortiert). */
function visibleNfts() {
  return nftObjects
    .filter((o) => !nftPrefs.collection || nftCollectionKey(o.type) === nftPrefs.collection)
    .sort(compareNfts);
}

function setBurnPicking(on) {
  burnPicks = on ? new Set() : null;
  if (on) { selectedNft = null; resetNftBurn(); setMsg($('#nft-msg'), ''); }
  syncBurnPickUi();
}

function syncBurnPickUi() {
  show($('#btn-nft-pick'), !burnPicks && nftObjects.length > 1);
  show($('#nft-pick-bar'), !!burnPicks);
  if (!burnPicks) return;
  $('#nft-pick-count').textContent = t('nft.pickCount')
    .replace('{n}', burnPicks.size).replace('{max}', MAX_BURN_NFTS);
  $('#btn-nft-pick-burn').disabled = !burnPicks.size;
}

/** Tippen im Markier-Modus. Liefert false, wenn gerade nicht markiert wird. */
function toggleBurnPick(object, tile) {
  if (!burnPicks) return false;
  if (!burnPicks.delete(object.objectId)) {
    if (burnPicks.size >= MAX_BURN_NFTS) toast(t('nft.pickMax').replace('{max}', MAX_BURN_NFTS));
    else burnPicks.add(object.objectId);
  }
  tile.classList.toggle('pick', burnPicks.has(object.objectId));
  syncBurnPickUi();
  buzz();
  return true;
}

function pickAllNfts() {
  burnPicks = new Set(visibleNfts().slice(0, MAX_BURN_NFTS).map((o) => o.objectId));
  renderNftList();
}

async function burnPickedNfts() {
  const msgEl = $('#nft-msg');
  setMsg(msgEl, '');
  // Nur was gerade sichtbar und markiert ist.
  const nfts = visibleNfts().filter((o) => burnPicks?.has(o.objectId));
  if (!nfts.length) return;
  if (needsCustodyMigration()) return setMsg(msgEl, t('sc.migrate'));
  const names = nfts.slice(0, 10).map((o) => `• ${nftDisplayName(o)} (${short(o.objectId)})`);
  if (nfts.length > 10) names.push(t('nft.pickMore').replace('{n}', nfts.length - 10));
  if (!confirm(t('nft.pickConfirm').replace('{n}', nfts.length).replace('{names}', () => names.join('\n')))) return;
  const objectIds = nfts.map((o) => o.objectId);
  const btn = $('#btn-nft-pick-burn');
  btn.disabled = true;
  try {
    const result = usesSelfCustodySigning()
      ? await signAndSubmitSelfCustody({ objectIds }, msgEl)
      : await confirmAndSend({ kind: 'burn', objectIds }, msgEl);
    if (result.status === 'failure') throw new Error(t('nft.txFailed'));
    buzz(25);
    setMsg(msgEl, `${t('nft.pickDone').replace('{n}', nfts.length)} ${short(result.digest)}`, true);
    loadNfts();
  } catch (err) {
    setMsg(msgEl, sendErrorMessage(err));
    syncBurnPickUi();
  }
}

function clearNftTileSelection() {
  $$('.nft, .creature-chip').forEach((node) => node.classList.remove('sel'));
}

function appendCreatureChip(row, object) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'creature-chip';
  if (selectedNft?.objectId === object.objectId) button.classList.add('sel');
  if (burnPicks?.has(object.objectId)) button.classList.add('pick');
  const imageUrl = nftSafeImageUrl(object);
  if (imageUrl) {
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.src = imageUrl;
    image.addEventListener('error', () => {
      const placeholder = document.createElement('div');
      placeholder.className = 'nft-ph';
      placeholder.textContent = '◆';
      image.replaceWith(placeholder);
    });
    button.appendChild(image);
  } else {
    const placeholder = document.createElement('div');
    placeholder.className = 'nft-ph';
    placeholder.textContent = '◆';
    button.appendChild(placeholder);
  }
  const name = document.createElement('div');
  name.className = 'nft-name';
  name.textContent = nftDisplayName(object);
  button.appendChild(name);
  button.addEventListener('click', () => {
    if (toggleBurnPick(object, button)) return;
    selectNft(object);
    clearNftTileSelection();
    button.classList.add('sel');
    show($('#nft-send-form'), true);
    buzz();
  });
  row.appendChild(button);
}

function renderCreatureRow(row, creatures) {
  row.replaceChildren();
  for (const object of creatures) appendCreatureChip(row, object);
}

async function loadHomeCreatures() {
  const card = $('#home-creatures');
  const row = $('#home-creature-row');
  if (!card || !row) return;
  const network = state.network;
  try {
    let objects = !nftFetchBusy && nftObjects.length ? nftObjects : null;
    if (!objects) {
      // Alle Seiten laden, sonst fehlen bei vielen NFTs die neuesten.
      objects = [];
      let cursor = null;
      for (let page = 0; page < NFT_PAGE_AUTO_MAX; page += 1) {
        const next = await fetchNftPage(cursor);
        objects.push(...(next.objects || []));
        cursor = next.nextCursor;
        if (!cursor) break;
      }
      if (network !== state.network) return; // inzwischen umgeschaltet
    }
    const creatures = objects.filter(isCreatureNft);
    if (!creatures.length) {
      show(card, false);
      row.replaceChildren();
      return;
    }
    renderCreatureRow(row, creatures);
    show(card, true);
  } catch {
    show(card, false);
  }
}

/** Sammlung = Move-Paket::Modul (ohne Struct-Name am Ende). */
function nftCollectionKey(type) {
  if (!type) return '';
  const parts = type.split('::');
  if (parts.length >= 2) return parts.slice(0, -1).join('::');
  return type;
}

function humanizeCollectionToken(s) {
  return String(s)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Fallback-Label aus Move-Typ, wenn kein On-Chain-Hinweis vorliegt. */
function nftCollectionLabelFallback(type) {
  if (!type) return t('nft.fallbackName');
  const parts = type.split('::');
  if (parts.length >= 3) {
    const mod = humanizeCollectionToken(parts[1]);
    const pkgShort = parts[0].length > 14 ? `${parts[0].slice(0, 8)}…${parts[0].slice(-4)}` : parts[0];
    return `${mod} · ${pkgShort}`;
  }
  if (parts.length === 2) return humanizeCollectionToken(parts[1]);
  return short(type) || type;
}

/** Mehrheits-Vote aus collectionHint der Wallet-API pro Sammlung. */
function nftCollectionLabelForGroup(group) {
  const votes = new Map();
  for (const o of group) {
    const h = o.collectionHint;
    if (h) votes.set(h, (votes.get(h) || 0) + 1);
  }
  if (votes.size) {
    return [...votes.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  }
  return nftCollectionLabelFallback(group[0]?.type);
}

function nftLoadingText(n) {
  return n > 0 ? t('common.loadingNftsCount').replace('{n}', String(n)) : t('common.loadingNfts');
}

function syncNftLoadMoreUi() {
  const moreBtn = $('#btn-nft-more');
  const hint = $('#nft-load-hint');
  const hasMore = !!nftNextCursor;
  show(moreBtn, hasMore);
  if (hasMore) {
    hint.textContent = t('nft.loadMoreHint').replace('{n}', String(nftObjects.length));
    show(hint, true);
  } else {
    hint.textContent = '';
    show(hint, false);
  }
  moreBtn.disabled = nftFetchBusy;
}

async function fetchNftPage(cursor = null) {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return api(`/api/wallet/nfts${q}`);
}

function nftDisplayName(o) {
  return o.display?.name || o.type?.split('::').pop() || t('nft.fallbackName');
}

function compareNfts(a, b) {
  switch (nftPrefs.sort) {
    case 'name-desc':
      return nftDisplayName(b).localeCompare(nftDisplayName(a), undefined, { sensitivity: 'base' });
    case 'type-asc': {
      const byType = nftCollectionKey(a.type).localeCompare(nftCollectionKey(b.type));
      return byType || nftDisplayName(a).localeCompare(nftDisplayName(b), undefined, { sensitivity: 'base' });
    }
    case 'id-asc':
      return a.objectId.localeCompare(b.objectId);
    default:
      return nftDisplayName(a).localeCompare(nftDisplayName(b), undefined, { sensitivity: 'base' });
  }
}

function syncNftViewSeg() {
  const forced = nftForceCompactLayout();
  const effective = nftEffectiveView();
  $$('#nft-view-seg button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === effective);
    if (b.dataset.view === 'normal') {
      b.disabled = forced;
      b.title = forced ? t('nft.viewNormalDisabled') : '';
    }
  });
}

function refreshNftToolbarI18n() {
  $('#nft-sort').querySelectorAll('[data-i18n-opt]').forEach((opt) => {
    opt.textContent = t(opt.getAttribute('data-i18n-opt'));
  });
  const normalBtn = $('#nft-view-seg button[data-view="normal"]');
  const compactBtn = $('#nft-view-seg button[data-view="compact"]');
  if (normalBtn) normalBtn.textContent = t('nft.viewNormal');
  if (compactBtn) compactBtn.textContent = t('nft.viewCompact');
  const moreBtn = $('#btn-nft-more');
  if (moreBtn) moreBtn.textContent = t('nft.loadMore');
}

function populateNftCollectionSelect() {
  const sel = $('#nft-collection');
  const prev = nftPrefs.collection;
  const groups = new Map();
  for (const o of nftObjects) {
    const key = nftCollectionKey(o.type);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  const collections = new Map();
  for (const [key, group] of groups) collections.set(key, nftCollectionLabelForGroup(group));
  // Gleicher Name, anderer Vertrag (z. B. alte und neue Ausgabe): Vertrag dazuschreiben.
  const labels = [...collections.values()];
  for (const [key, label] of [...collections]) {
    if (labels.filter((l) => l === label).length > 1) collections.set(key, `${label} · ${short(key.split('::')[0])}`);
  }
  const keys = [...collections.keys()].sort((a, b) =>
    collections.get(a).localeCompare(collections.get(b), undefined, { sensitivity: 'base' }),
  );
  sel.replaceChildren();
  const allOpt = document.createElement('option');
  allOpt.value = '';
  allOpt.textContent = t('nft.collectionAll');
  sel.appendChild(allOpt);
  for (const key of keys) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = collections.get(key);
    sel.appendChild(opt);
  }
  nftPrefs.collection = keys.includes(prev) ? prev : '';
  sel.value = nftPrefs.collection;
  if (!keys.includes(prev) && prev) localStorage.setItem(NFT_PREF.collection, '');
}

function appendStandardNftTile(grid, o, onSelect) {
  const div = document.createElement('button');
  div.type = 'button';
  div.className = 'nft';
  if (selectedNft?.objectId === o.objectId) div.classList.add('sel');
  if (!onSelect && burnPicks?.has(o.objectId)) div.classList.add('pick');
  const safeImg = nftSafeImageUrl(o);
  div.innerHTML = `${safeImg ? '<img alt="" loading="lazy" referrerpolicy="no-referrer" />' : '<div class="nft-ph">🖼️</div>'}
        <div class="nft-name"></div><div class="nft-id muted"></div>`;
  if (safeImg) div.querySelector('img').src = safeImg;
  div.querySelector('.nft-name').textContent = nftDisplayName(o);
  div.querySelector('.nft-id').textContent = short(o.objectId);
  div.addEventListener('click', () => {
    if (!onSelect && toggleBurnPick(o, div)) return;
    selectNft(o);
    clearNftTileSelection();
    div.classList.add('sel');
    onSelect?.();
    show($('#nft-send-form'), true);
    buzz();
  });
  grid.appendChild(div);
}

function renderNftList() {
  const root = $('#nft-list');
  root.className = 'nft-list-root';
  const sorted = visibleNfts();
  // Ausgeblendete NFTs dürfen nicht markiert bleiben.
  if (burnPicks) burnPicks = new Set(sorted.map((o) => o.objectId).filter((id) => burnPicks.has(id)));
  syncBurnPickUi();
  const keepId = selectedNft?.objectId;
  selectedNft = keepId ? sorted.find((o) => o.objectId === keepId) || null : null;
  const creatures = sorted.filter(isCreatureNft);
  const rest = sorted.filter((o) => !isCreatureNft(o));
  if (!creatures.length && !rest.length) {
    root.innerHTML = `<p class="muted small">${nftObjects.length ? t('nft.filterEmpty') : t('nft.none')}</p>`;
    show($('#nft-send-form'), false);
    return;
  }
  root.replaceChildren();
  if (creatures.length) {
    const title = document.createElement('h3');
    title.className = 'nft-group';
    title.textContent = t('home.creatures');
    const row = document.createElement('div');
    row.className = 'creature-row';
    renderCreatureRow(row, creatures);
    root.append(title, row);
  }
  if (rest.length) {
    if (creatures.length) {
      const title = document.createElement('h3');
      title.className = 'nft-group';
      title.textContent = t('nfts.other');
      root.appendChild(title);
    }
    const grid = document.createElement('div');
    grid.className = 'nft-list';
    applyNftListLayoutClasses(grid);
    for (const o of rest) appendStandardNftTile(grid, o);
    root.appendChild(grid);
  }
  show($('#nft-send-form'), !!selectedNft);
  syncNftLoadMoreUi();
}

function finishNftGallery() {
  if (!nftObjects.length) {
    selectedNft = null;
    show($('#nft-send-form'), false);
    $('#nft-list').innerHTML = `<p class="muted small">${t('nft.none')}</p>`;
    show($('#nft-toolbar'), false);
    syncNftLoadMoreUi();
    loadHomeCreatures();
    return;
  }
  $('#nft-sort').value = nftPrefs.sort;
  syncNftViewSeg();
  populateNftCollectionSelect();
  show($('#nft-toolbar'), true);
  renderNftList();
  loadHomeCreatures();
}

async function loadMoreNfts() {
  if (!nftNextCursor || nftFetchBusy) return;
  const list = $('#nft-list');
  nftFetchBusy = true;
  const run = nftLoadRun;
  syncNftLoadMoreUi();
  try {
    let pages = 0;
    while (nftNextCursor && pages < NFT_PAGE_AUTO_MAX) {
      const { objects, nextCursor } = await fetchNftPage(nftNextCursor);
      if (run !== nftLoadRun) return;
      nftObjects.push(...objects);
      nftNextCursor = nextCursor || null;
      pages += 1;
      if (nftObjects.length && !list.querySelector('.nft')) {
        list.innerHTML = `<p class="muted small">${nftLoadingText(nftObjects.length)}</p>`;
      }
    }
    populateNftCollectionSelect();
    renderNftList();
  } catch (err) {
    $('#nft-load-hint').textContent = err.message;
    show($('#nft-load-hint'), true);
  } finally {
    if (run === nftLoadRun) {
      nftFetchBusy = false;
      renderSendNftPicker();
      syncNftLoadMoreUi();
    }
  }
}

async function loadNfts() {
  const list = $('#nft-list');
  const toolbar = $('#nft-toolbar');
  show(toolbar, false);
  show($('#btn-nft-more'), false);
  show($('#nft-load-hint'), false);
  list.className = 'nft-list-root';
  list.innerHTML = `<p class="muted small">${nftLoadingText(0)}</p>`;
  renderSendNftPicker(nftLoadingText(0));
  nftObjects = [];
  nftNextCursor = null;
  nftFetchBusy = true;
  setBurnPicking(false);
  const run = ++nftLoadRun; // ein neuerer Aufruf (z. B. nach Netzwerkwechsel) gewinnt
  let failed = '';
  try {
    let pages = 0;
    while (pages < NFT_PAGE_AUTO_MAX) {
      const { objects, nextCursor } = await fetchNftPage(nftNextCursor);
      if (run !== nftLoadRun) return;
      nftObjects.push(...objects);
      nftNextCursor = nextCursor || null;
      pages += 1;
      list.innerHTML = `<p class="muted small">${nftLoadingText(nftObjects.length)}</p>`;
      if (!nftNextCursor) break;
    }
    nftFetchBusy = false;
    finishNftGallery();
  } catch (err) {
    if (run !== nftLoadRun) return;
    failed = err.message;
    list.innerHTML = `<p class="warn">${escHtml(err.message)}</p>`;
    syncNftLoadMoreUi();
  } finally {
    if (run === nftLoadRun) {
      nftFetchBusy = false;
      renderSendNftPicker(failed);
      syncNftLoadMoreUi();
    }
  }
}

function initNftToolbar() {
  if (isNftMobileLayout() && nftPrefs.view === 'normal') {
    nftPrefs.view = 'compact';
    localStorage.setItem(NFT_PREF.view, 'compact');
  }
  refreshNftToolbarI18n();
  $('#nft-sort').value = nftPrefs.sort;
  syncNftViewSeg();
  let nftResizeTm;
  window.addEventListener('resize', () => {
    clearTimeout(nftResizeTm);
    nftResizeTm = setTimeout(() => {
      if ($('#pane-nfts')?.classList.contains('hidden') || !nftObjects.length) return;
      syncNftViewSeg();
      renderNftList();
    }, 150);
  });
  $('#btn-nft-more').addEventListener('click', () => { buzz(); loadMoreNfts(); });
  $('#nft-collection').addEventListener('change', (e) => {
    nftPrefs.collection = e.target.value;
    localStorage.setItem(NFT_PREF.collection, nftPrefs.collection);
    renderNftList();
  });
  $('#nft-sort').addEventListener('change', (e) => {
    nftPrefs.sort = e.target.value;
    localStorage.setItem(NFT_PREF.sort, nftPrefs.sort);
    renderNftList();
  });
  $$('#nft-view-seg button').forEach((b) => b.addEventListener('click', () => {
    if (b.disabled) return;
    nftPrefs.view = b.dataset.view;
    localStorage.setItem(NFT_PREF.view, nftPrefs.view);
    syncNftViewSeg();
    renderNftList();
    buzz();
  }));
}

/** scope: 'nft' (Reiter NFTs) oder 'send-nft' (Reiter Senden) = Präfix der Feld-IDs. */
async function sendSelectedNft(scope, msgEl) {
  setMsg(msgEl, '');
  const nft = selectedNft;
  if (!nft) return setMsg(msgEl, t('nft.pickFirst'));
  if (needsCustodyMigration()) return setMsg(msgEl, t('sc.migrate'));
  const to = $(`#${scope}-to`).value.trim();
  // Gilt auch, wenn jemand die Burn-Adresse von Hand einträgt.
  if (to === BURN_ADDRESS && !confirm(t('nft.burnConfirm').replace('{name}', () => nftDisplayName(nft)))) return;
  try {
    let result;
    if (usesSelfCustodySigning()) {
      result = await signAndSubmitSelfCustody({ to, objectId: nft.objectId }, msgEl);
    } else {
      result = await confirmAndSend({ kind: 'nft', to, objectId: nft.objectId }, msgEl);
    }
    if (result.status === 'failure') throw new Error(t('nft.txFailed'));
    buzz(25);
    setMsg(msgEl, `${t('nft.sentDigest')} ${short(result.digest)}`, true);
    selectedNft = null;
    resetNftBurn();
    $(`#${scope}-to`).value = '';
    show($('#nft-send-form'), false);
    loadNfts();
  } catch (err) {
    setMsg(msgEl, sendErrorMessage(err));
  }
}

// ---------- 2FA (Einstellungen) ----------
function applyBarkeeperUi() {
  const card = $('#bk-card');
  const denied = $('#bk-denied');
  const section = $('#pane-settings .settings-section[data-i18n="set.sectionBarkeeper"]');
  const showPanel = state.barkeeperCanCreate || state.barkeeperHasProjects;
  if (card) show(card, showPanel);
  const newBtn = $('#btn-new-project');
  if (newBtn) show(newBtn, state.barkeeperCanCreate);
  if (denied) {
    if (!showPanel) {
      const key = state.barkeeperMode === 'disabled' ? 'bk.deniedDisabled' : 'bk.deniedAllowlist';
      const txt = $('#bk-denied-text');
      if (txt) txt.textContent = t(key);
      show(denied, true);
    } else {
      show(denied, false);
    }
  }
  if (section) show(section, true);
  const hint = $('#bk-card')?.querySelector('[data-i18n="bk.instanceHint"]');
  if (hint) {
    hint.textContent = t('bk.instanceHint').replace('{origin}', location.origin);
  }
}

function renderSettings() {
  const seg = $('#network-choice');
  seg.innerHTML = '';
  for (const net of state.networks) {
    const b = document.createElement('button');
    b.dataset.net = net;
    b.innerHTML = `<span class="net-dot ${net}"></span>${net}`;
    b.addEventListener('click', () => switchNetwork(net));
    seg.appendChild(b);
  }
  $('#totp-toggle').checked = !!state.user.totpEnabled;
  applyNetworkUi();
  loadCredentials();
  loadAgentTokens();
  loadAgentStations();
  refreshPushToggle();
  refreshSelfCustody();
}

// ---------- Self-Custody (WebAuthn-PRF) ----------
async function refreshSelfCustody() {
  const toggle = $('#sc-toggle');
  const row = toggle?.closest('.toggle-row');
  try {
    // Immer den echten Custody-Status vom Server holen – der Server-Modus sagt
    // nichts über das einzelne Wallet aus (Altkonten aus der Custodial-Zeit
    // haben self_custody=0, auch wenn der Server non-custodial läuft).
    const c = await api('/api/wallet/custody');
    state.selfCustody = c.selfCustody;
    state.custodialMode = !!c.custodialMode;
    state.credentials = c.credentials || [];
  } catch { return; }
  // Toggle: im Custodial-Modus immer sichtbar (Opt-in), im Non-Custodial-Modus
  // nur für Altkonten, die noch auf Self-Custody migrieren müssen.
  if (row) show(row, state.custodialMode || !state.selfCustody);
  if (toggle) {
    toggle.checked = state.selfCustody;
    toggle.disabled = state.selfCustody;
  }
  show($('#sc-info'), state.selfCustody);
  show($('#sc-seed-box'), false);
  hideExportedKey();
  // Nie in einer fremden Seite: Dort ließe sich der Klick unterschieben.
  show($('#export-key'), state.selfCustody && window.self === window.top);
  if (needsCustodyMigration()) setMsg($('#sc-msg'), t('sc.legacyNote'));
}

let exportKeyTimer = null;

function hideExportedKey() {
  clearTimeout(exportKeyTimer);
  $('#export-key-value').textContent = '';
  show($('#export-key-box'), false);
  show($('#btn-export-key'), true);
}

/** Zeigt den privaten Schlüssel nach Passkey-Bestätigung, höchstens zwei Minuten. Er bleibt auf dem Gerät. */
async function exportKey() {
  const msg = $('#export-key-msg');
  setMsg(msg, '');
  if (!confirm(t('key.confirm'))) return;
  try {
    const { keys } = await api('/api/wallet/custody');
    const out = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!out) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === out.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    const seed = await unwrapSeed(row.wrapped, out.prf);
    $('#export-key-value').textContent = encodePrivateKey(seed);
    seed.fill(0);
    show($('#export-key-box'), true);
    show($('#btn-export-key'), false);
    clearTimeout(exportKeyTimer);
    exportKeyTimer = setTimeout(hideExportedKey, 120_000);
  } catch (err) {
    setMsg(msg, authErrorMessage(err));
  }
}

async function onSelfCustodyToggle() {
  const toggle = $('#sc-toggle');
  setMsg($('#sc-msg'), '');
  if (!toggle.checked) return;
  if (!prfMaybeSupported()) {
    toggle.checked = false;
    return setMsg($('#sc-msg'), t('sc.noprf'));
  }
  if (!confirm(t('sc.confirm'))) { toggle.checked = false; return; }
  try {
    // 1) Seed per Passkey-Bestätigung exportieren (nur solange custodial).
    setMsg($('#sc-msg'), t('sc.exporting'), true);
    const { challengeId, options } = await api('/api/wallet/custody/export/options', {});
    const assertion = await getPasskeyAssertion(options);
    const { seedHex, enableTicket } = await api('/api/wallet/custody/export/verify', { challengeId, response: assertion });

    // 2) PRF-Geheimnis vom Passkey holen und Seed damit verschlüsseln.
    setMsg($('#sc-msg'), t('sc.wrapping'), true);
    // Genau den Passkey nehmen, mit dem gerade bestätigt wurde: keine Kontoauswahl
    // bei mehreren Passkeys, und nie ein (evtl. inzwischen gelöschter) aus dem Cache.
    const out = await getPrfOutput([assertion.id]);
    if (!out) { toggle.checked = false; return setMsg($('#sc-msg'), t('sc.noprf')); }
    const seed = hexToBytes(seedHex);
    const wrapped = await wrapSeed(seed, out.prf);
    // Gegenprobe vor dem Punkt ohne Rückkehr: Lässt sich der Blob wieder öffnen?
    const check = await unwrapSeed(wrapped, out.prf);
    const same = check.length === seed.length && check.every((b, i) => b === seed[i]);
    check.fill(0);
    if (!same) throw new Error(t('sc.noprf'));

    // 3) Aktivieren: Server löscht seinen Schlüssel (nur mit Ticket aus Schritt 1).
    await api('/api/wallet/custody/enable', { credentialId: out.credentialId, wrapped, enableTicket });
    seed.fill(0);
    state.selfCustody = true;
    toggle.disabled = true;
    show($('#sc-info'), true);
    // Backup-Seed einmalig anzeigen.
    $('#sc-seed').textContent = seedHex;
    show($('#sc-seed-box'), true);
    setMsg($('#sc-msg'), '✅ ' + t('sc.enabled'), true);
    toast(t('sc.enabled'));
    buzz(25);
  } catch (err) {
    toggle.checked = false;
    setMsg($('#sc-msg'), err.name === 'NotAllowedError' ? t('pay.reject') : err.message);
  }
}

// ---------- Push-Benachrichtigungen ----------
const urlBase64ToUint8Array = (base64) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function refreshPushToggle() {
  const toggle = $('#push-toggle');
  if (!pushSupported()) {
    toggle.disabled = true;
    setMsg($('#push-msg'), t('push.unsupported'));
    return;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    toggle.checked = !!sub;
  } catch { /* egal */ }
}

async function onPushToggle() {
  const toggle = $('#push-toggle');
  setMsg($('#push-msg'), '');
  try {
    const reg = await navigator.serviceWorker.ready;
    if (toggle.checked) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        toggle.checked = false;
        return setMsg($('#push-msg'), t('push.denied'));
      }
      const { publicKey } = await api('/api/push/vapid');
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await api('/api/push/subscribe', { subscription: sub });
      setMsg($('#push-msg'), t('push.active'), true);
      buzz(15);
    } else {
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api('/api/push/unsubscribe', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setMsg($('#push-msg'), t('push.disabled'), true);
    }
  } catch (err) {
    toggle.checked = !toggle.checked;
    setMsg($('#push-msg'), err.message);
  }
}

// ---------- Passkeys / Geräte ----------
async function loadCredentials() {
  const box = $('#cred-list');
  try {
    const [{ credentials }, custody] = await Promise.all([
      api('/api/auth/credentials'),
      api('/api/wallet/custody').catch(() => null), // Liste auch ohne diese Angabe zeigen
    ]);
    const withKey = custody?.selfCustody ? new Set(custody.keys.map((k) => k.credential_id)) : null;
    box.innerHTML = '';
    for (const c of credentials) {
      const div = document.createElement('div');
      div.className = 'cred-item';
      const date = new Date(c.createdAt * 1000).toLocaleDateString(getLang());
      const label = c.label || (c.backedUp ? t('cred.synced') : t('cred.thisDevice'));
      div.innerHTML = `
        <div class="cred-ico">${c.backedUp ? '☁️' : '📱'}</div>
        <div class="cred-main">
          <div class="cred-label"></div>
          <div class="muted small">${c.backedUp ? t('cred.syncedPrefix') : ''}${t('cred.since')} ${date}</div>
        </div>
        <button class="cred-del ghost small" data-i18n-title="cred.remove" title="${t('cred.remove')}">✕</button>`;
      div.querySelector('.cred-label').textContent = label;
      div.querySelector('.cred-del').addEventListener('click', () => removeCredential({ ...c, label }));
      if (withKey && !withKey.has(c.id)) {
        const note = document.createElement('div');
        note.className = 'small cred-nokey';
        note.textContent = t('cred.noSend');
        const btn = document.createElement('button');
        btn.className = 'secondary small cred-enable';
        btn.textContent = t('cred.enableSend');
        btn.addEventListener('click', () => onEnableSending(c.id, btn));
        div.querySelector('.cred-main').append(note, btn);
      }
      box.appendChild(div);
    }
    if (!credentials.length) box.innerHTML = `<p class="muted small">${t('cred.none')}</p>`;
  } catch (err) {
    box.innerHTML = `<p class="muted small">${escHtml(err.message)}</p>`;
  }
}

/** PRF-Ausgabe des neuen Passkeys, falls der zweite Schritt einen weiteren Tap braucht (iOS). */
let pendingEnroll = null;
let pendingEnrollTimer = null;

function setPendingEnroll(out) {
  clearTimeout(pendingEnrollTimer);
  pendingEnroll?.prf.fill(0);
  pendingEnroll = out;
  if (out) pendingEnrollTimer = setTimeout(() => setPendingEnroll(null), 120_000);
}

/**
 * Hinterlegt den Wallet-Schlüssel für einen weiteren Passkey. Ein Passkey, der schon
 * senden kann, öffnet den Schlüssel; der neue verschlüsselt ihn. Alles auf dem Gerät.
 */
async function enableSending(credentialId) {
  const msg = $('#cred-msg');
  if (pendingEnroll?.credentialId !== credentialId) {
    setMsg(msg, t('cred.confirmNew'), true);
    const out = await getPrfOutput([credentialId]);
    if (!out) throw new Error(t('cred.newNoPrf'));
    setPendingEnroll(out);
  }
  const newPrf = pendingEnroll.prf.slice();
  let seed = null;
  try {
    const { keys } = await api('/api/wallet/custody');
    setMsg(msg, t('cred.confirmOld'), true);
    const old = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!old) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === old.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    seed = await unwrapSeed(row.wrapped, old.prf);
    const wrapped = await wrapSeed(seed, newPrf);
    // Gegenprobe: Der neue Blob muss sich öffnen lassen und zu dieser Wallet gehören.
    const check = await unwrapSeed(wrapped, newPrf);
    const address = await addressFromSeed(check);
    check.fill(0);
    if (state.address && address !== state.address) throw new Error(t('sc.nokey'));
    await api('/api/wallet/custody/enroll', { credentialId, wrapped });
    setPendingEnroll(null);
  } finally {
    seed?.fill(0);
    newPrf.fill(0);
  }
  setMsg(msg, t('cred.sendReady'), true);
}

async function onEnableSending(credentialId, btn) {
  btn.disabled = true;
  try {
    await enableSending(credentialId);
    buzz(20);
  } catch (err) {
    setMsg($('#cred-msg'), authErrorMessage(err));
  }
  loadCredentials();
}

async function addPasskey() {
  setMsg($('#cred-msg'), '');
  const label = prompt(t('cred.namePrompt'), '') || undefined;
  try {
    const [{ challengeId, options }, { selfCustody }] = await Promise.all([
      api('/api/auth/credentials/add/options', { label }),
      api('/api/wallet/custody'),
    ]);
    const response = await createPasskey(selfCustody ? withPrfEval(options) : options);
    await api('/api/auth/credentials/add/verify', { challengeId, response });
    buzz(20);
    toast(t('cred.added'));
    if (selfCustody) {
      // Anmelden geht jetzt schon. Klappt der zweite Teil nicht, bleibt der Knopf in der Liste.
      const out = prfOutFromCredResponse(response);
      if (out) setPendingEnroll({ prf: out.prf, credentialId: response.id });
      try {
        await enableSending(response.id);
      } catch (err) {
        setMsg($('#cred-msg'), `${t('cred.sendPending')} (${authErrorMessage(err)})`);
      }
    }
    loadCredentials();
  } catch (err) {
    if (err.name === 'NotAllowedError') return setMsg($('#cred-msg'), t('pay.reject'));
    setMsg($('#cred-msg'), err.message);
  }
}

async function removeCredential(cred) {
  if (!confirm(`${t('cred.removeConfirmPre')} „${cred.label}"${t('cred.removeConfirmPost')}`)) return;
  try {
    await api(`/api/auth/credentials/${encodeURIComponent(cred.id)}`, undefined, 'DELETE');
    toast(t('cred.removed'));
    loadCredentials();
  } catch (err) {
    setMsg($('#cred-msg'), err.message);
  }
}

async function onTotpToggle() {
  const checked = $('#totp-toggle').checked;
  setMsg($('#totp-msg'), '');
  if (checked && !state.user.totpEnabled) {
    // Einrichtung starten
    try {
      const { setupId, secret, otpauth } = await api('/api/2fa/setup', {});
      sessionStorage.setItem('ob_totp_setup', setupId);
      $('#totp-secret').textContent = secret;
      renderQr($('#totp-qr'), otpauth);
      show($('#totp-setup'), true);
      show($('#totp-disable'), false);
    } catch (err) {
      $('#totp-toggle').checked = false;
      setMsg($('#totp-msg'), err.message);
    }
  } else if (!checked && state.user.totpEnabled) {
    // Deaktivierung anbieten (Code nötig) – Haken bleibt bis dahin gesetzt
    $('#totp-toggle').checked = true;
    show($('#totp-disable'), true);
    show($('#totp-setup'), false);
    $('#totp-disable-code').focus();
  } else {
    show($('#totp-setup'), false);
    show($('#totp-disable'), false);
  }
}

async function enableTotp() {
  try {
    await api('/api/2fa/enable', {
      setupId: sessionStorage.getItem('ob_totp_setup'),
      code: $('#totp-code').value,
    });
    sessionStorage.removeItem('ob_totp_setup');
    state.user.totpEnabled = true;
    show($('#totp-setup'), false);
    $('#totp-code').value = '';
    setMsg($('#totp-msg'), t('totp.nowActive'), true);
    toast(t('set.2fa'));
    buzz(20);
  } catch (err) {
    setMsg($('#totp-msg'), err.message);
  }
}

async function disableTotp() {
  try {
    await api('/api/2fa/disable', { code: $('#totp-disable-code').value });
    state.user.totpEnabled = false;
    $('#totp-toggle').checked = false;
    show($('#totp-disable'), false);
    $('#totp-disable-code').value = '';
    setMsg($('#totp-msg'), t('totp.nowInactive'), true);
  } catch (err) {
    setMsg($('#totp-msg'), err.message);
  }
}

// ---------- Barkeeper: eigene Projekte & Gas Station ----------
function fillNetworkSelect(sel) {
  sel.innerHTML = '';
  for (const net of state.networks) {
    const o = document.createElement('option');
    o.value = net; o.textContent = net;
    sel.appendChild(o);
  }
}

// Bricht eine noch laufende vorherige loadProjects()-Anfrage ab, damit eine
// spät eintreffende alte Antwort (z. B. wegen der Guthaben-Abfrage je Station)
// nicht eine neuere Ansicht überschreibt oder eine frische Bearbeitung verwirft.
let projectsAbort = null;

async function loadProjects() {
  projectsAbort?.abort();
  const controller = new AbortController();
  projectsAbort = controller;

  const box = $('#project-list');
  fillNetworkSelect($('#np-network'));
  try {
    const { projects } = await api('/api/projects', undefined, undefined, controller.signal);
    if (controller.signal.aborted) return; // durch neueren Aufruf überholt
    box.innerHTML = '';
    if (!projects.length) {
      box.innerHTML = `<p class="muted small" data-i18n="bk.none">Noch kein Projekt. Erstelle eines, um Barkeeper zu werden.</p>`;
    }
    for (const p of projects) box.appendChild(renderProject(p));
    state.barkeeperHasProjects = projects.length > 0;
    applyBarkeeperUi();
    applyI18n(box);
    box.dataset.loadedAt = String(Date.now()); // Signal: Re-Render abgeschlossen (u. a. für Tests)
  } catch (err) {
    if (err.name === 'AbortError') return;
    box.innerHTML = `<p class="warn small">${escHtml(err.message)}</p>`;
  }
}

function renderProject(p) {
  const el = document.createElement('div');
  el.className = 'project';
  el.innerHTML = `
    <div class="project-head">
      <strong class="p-name"></strong>
      <span class="net-dot ${escHtml(p.network)}"></span><span class="small muted p-net"></span>
    </div>
    <div class="p-row"><span class="muted small" data-i18n="bk.id">Projekt-ID</span>
      <code class="p-id"></code></div>
    <div class="p-row"><span class="muted small" data-i18n="bk.station">Station-Adresse</span>
      <code class="p-station" title="Zum Aufladen hierhin IOTA senden"></code></div>
    <div class="p-row"><span class="muted small" data-i18n="bk.balance">Station-Guthaben</span>
      <strong class="p-balance"></strong></div>
    <a class="guide-link p-code"><span class="guide-icon" aria-hidden="true">🎮</span><strong data-i18n="bk.code">Code zum Einbinden</strong></a>
    <div class="field"><label data-i18n="bk.network">Netzwerk</label>
      <select class="select p-network"></select></div>
    <div class="field"><label data-i18n="bk.gasper">Gas pro Bezug (IOTA)</label>
      <input class="p-gas" type="text" inputmode="decimal" /></div>
    <div class="field"><label data-i18n="bk.maxper">Max. Bezüge pro Nutzer</label>
      <input class="p-max" type="number" min="0" max="1000" step="1" /></div>
    <div class="field"><label data-i18n="bk.origins">Erlaubte Herkünfte (eine pro Zeile, leer = alle)</label>
      <textarea class="p-origins" rows="2"></textarea>
      <p class="muted small" data-i18n="bk.loginOrigins">Für den Login muss die Adresse deines Spiels hier stehen.</p></div>
    <div class="field"><label data-i18n="bk.agePolicy">Altersbeschränkung <span class="badge">Demo</span></label>
      <select class="select p-age">
        <option value="0" data-i18n="bk.ageOff">Aus</option>
        <option value="16" data-i18n="bk.age16">16+</option>
        <option value="18" data-i18n="bk.age18">18+</option>
      </select>
      <p class="muted small" data-i18n="bk.ageNote">(Demo – in Entwicklung) Prüft aktuell nur den Selbstauskunfts-Nachweis; echte eID-/KYC-Aussteller folgen, sobald verfügbar. Auf Mainnet-Projekten wird der Demo-Nachweis abgelehnt.</p>
    </div>
    <label class="toggle-row"><div><strong data-i18n="bk.enabled">Aktiv</strong></div>
      <input type="checkbox" class="switch p-enabled" /></label>
    <div class="btn-row">
      <button class="primary p-save" data-i18n="bk.save">Speichern</button>
      <button class="secondary p-log" data-i18n="bk.log">Protokoll</button>
      <button class="secondary p-secret" data-i18n="bk.newSecret">Neues Secret</button>
      <button class="danger p-del" data-i18n="bk.delete">Löschen</button>
    </div>
    <div class="p-grants small muted"></div>
    <div class="p-listing">
      <label class="toggle-row"><span>📣 <span data-i18n="apps.listing">Öffentlich in der App-Liste zeigen</span> <span class="badge l-state"></span></span>
        <input type="checkbox" class="switch l-on" disabled /></label>
      <p class="muted small" data-i18n="apps.secret">Ohne Häkchen bleibt dein Projekt geheim und erscheint nicht in der Liste. Anmelden und Bezahlen funktionieren trotzdem.</p>
      <div class="l-form hidden">
      <p class="small" data-i18n="apps.proof">Lege auf deiner Webseite diese Textdatei mit deiner Projekt-ID als Inhalt an:</p>
      <code class="small wrap l-file"></code>
      <div class="field"><label data-i18n="apps.url">Adresse deines Spiels</label>
        <input class="l-url" placeholder="https://deineapp.com/" autocapitalize="none" spellcheck="false" /></div>
      <div class="field"><label data-i18n="apps.desc">Ein Satz zu deinem Spiel (max. 140 Zeichen)</label>
        <input class="l-desc" maxlength="140" /></div>
      <button class="primary l-save" data-i18n="apps.publish">Prüfen und zeigen</button>
      </div>
      <p class="msg l-msg" role="status"></p>
    </div>
    <p class="msg p-msg" role="status"></p>`;

  el.querySelector('.p-name').textContent = p.name;
  el.querySelector('.p-net').textContent = p.network;
  el.querySelector('.p-id').textContent = p.id;
  el.querySelector('.p-code').href = `/einbinden.html?project=${encodeURIComponent(p.id)}`;
  el.querySelector('.p-station').textContent = p.stationAddress;
  el.querySelector('.p-balance').textContent = '…';
  // Guthaben separat nachladen statt die ganze Liste darauf warten zu lassen.
  api(`/api/projects/${encodeURIComponent(p.id)}/balance`)
    .then((r) => {
      el.querySelector('.p-balance').textContent = r.balance == null ? '—' : `${fmtIota(r.balance)} IOTA`;
    })
    .catch(() => { el.querySelector('.p-balance').textContent = '—'; });
  const netSel = el.querySelector('.p-network');
  for (const net of state.networks) {
    const o = document.createElement('option');
    o.value = net; o.textContent = net;
    if (net === p.network) o.selected = true;
    netSel.appendChild(o);
  }
  el.querySelector('.p-gas').value = fmtIota(p.gasPerGrant).replace(',', '.');
  el.querySelector('.p-max').value = p.maxGrantsPerUser;
  el.querySelector('.p-origins').value = (p.allowedOrigins || []).join('\n');
  el.querySelector('.p-age').value = String(p.agePolicy || 0);
  el.querySelector('.p-enabled').checked = p.enabled;

  setupListing(el, p);
  const pmsg = el.querySelector('.p-msg');
  el.querySelector('.p-station').addEventListener('click', () => {
    navigator.clipboard?.writeText(p.stationAddress); toast(t('copied'));
  });
  el.querySelector('.p-save').addEventListener('click', async () => {
    const gasPerGrant = parseIotaToNanos(el.querySelector('.p-gas').value);
    if (!gasPerGrant) return setMsg(pmsg, t('bk.badgas'));
    try {
      await api(`/api/projects/${encodeURIComponent(p.id)}`, {
        gasPerGrant,
        maxGrantsPerUser: Number(el.querySelector('.p-max').value),
        allowedOrigins: el.querySelector('.p-origins').value.split('\n').map((s) => s.trim()).filter(Boolean),
        enabled: el.querySelector('.p-enabled').checked,
        network: el.querySelector('.p-network').value,
        agePolicy: Number(el.querySelector('.p-age').value),
      }, 'PATCH');
      setMsg(pmsg, '✅ ' + t('saved'), true);
      toast(t('saved'));
    } catch (err) { setMsg(pmsg, err.message); }
  });
  el.querySelector('.p-log').addEventListener('click', async () => {
    const box = el.querySelector('.p-grants');
    try {
      const { grants } = await api(`/api/projects/${encodeURIComponent(p.id)}/grants`);
      box.innerHTML = grants.length
        ? grants.map((g) => `${g.username}: ${fmtIota(g.amount)} · ${g.status}`).join('<br>')
        : t('bk.nolog');
    } catch (err) { box.textContent = err.message; }
  });
  el.querySelector('.p-secret').addEventListener('click', async () => {
    if (!confirm(t('bk.newSecretConfirm'))) return;
    try {
      const r = await api(`/api/projects/${encodeURIComponent(p.id)}/secret`, {});
      alert(`${t('bk.secretonce')}\n\nProject-ID: ${p.id}\nSecret: ${r.secret}`);
    } catch (err) { setMsg(pmsg, err.message); }
  });
  el.querySelector('.p-del').addEventListener('click', async () => {
    if (!confirm(t('bk.delconfirm'))) return;
    try { await api(`/api/projects/${encodeURIComponent(p.id)}`, undefined, 'DELETE'); loadProjects(); }
    catch (err) { setMsg(pmsg, err.message); }
  });
  return el;
}

function setupListing(el, p) {
  const q = (s) => el.querySelector(s);
  const path = `/api/projects/${encodeURIComponent(p.id)}/listing`;
  let listed = false;
  const fileHint = () => {
    let origin = (p.allowedOrigins || [])[0] || 'https://…';
    try { origin = new URL(q('.l-url').value).origin; } catch { /* noch unvollständig */ }
    q('.l-file').textContent = `${origin}/.well-known/orange-bar.txt`;
  };
  const showState = (l) => {
    q('.l-state').textContent = l.hidden ? t('apps.stateHidden') : l.listed ? t('apps.stateOn') : t('apps.stateOff');
    listed = l.listed;
  };
  const run = async (body, method, done) => {
    q('.l-save').disabled = true;
    setMsg(q('.l-msg'), '…', true);
    try {
      showState(await api(path, body, method));
      setMsg(q('.l-msg'), done, true);
    } catch (err) { setMsg(q('.l-msg'), err.message); }
    q('.l-save').disabled = false;
  };
  fileHint();
  api(path).then((l) => {
    q('.l-url').value = l.url || (p.allowedOrigins || [])[0] || '';
    q('.l-desc').value = l.description;
    showState(l);
    fileHint();
    q('.l-on').checked = l.listed;
    show(q('.l-form'), l.listed);
    q('.l-on').disabled = false;
  }).catch(() => {});
  q('.l-url').addEventListener('input', fileHint);
  q('.l-save').addEventListener('click', () => void run(
    { url: q('.l-url').value.trim(), description: q('.l-desc').value }, 'POST', '✅ ' + t('saved')));
  // Häkchen setzen öffnet nur das Formular; öffentlich wird es erst mit „Prüfen und zeigen“.
  q('.l-on').addEventListener('change', async () => {
    const on = q('.l-on').checked;
    if (!on && listed) {
      q('.l-on').disabled = true;
      await run(undefined, 'DELETE', t('apps.nowSecret'));
      q('.l-on').checked = listed; // bei einem Fehler bleibt es sichtbar
      q('.l-on').disabled = false;
    } else setMsg(q('.l-msg'), '');
    show(q('.l-form'), q('.l-on').checked);
  });
}

// ---------- App-Liste ----------
function renderApp(a, admin) {
  const el = document.createElement('div');
  el.className = 'card glass app-card';
  const add = (tag, cls, text, parent = el) => {
    const n = document.createElement(tag);
    n.className = cls;
    n.textContent = text; // Texte stammen von Fremden: nie als HTML
    parent.appendChild(n);
    return n;
  };
  const host = new URL(a.url).host;
  add('strong', 'app-name', a.name);
  add('div', 'small app-host', host);
  if (a.description) add('p', 'small', a.description);
  add('p', 'small muted', [
    `${a.payments} ${t('apps.payments')}`, `${a.logins} ${t('apps.logins')}`,
    a.network === 'mainnet' ? '' : `${a.network}: ${t('apps.play')}`,
  ].filter(Boolean).join(' · '));
  const row = add('div', 'app-actions', '');
  const open = add('a', 'app-open', t('apps.open'), row);
  if (/^https?:$/.test(new URL(a.url).protocol)) open.href = a.url;
  open.target = '_blank';
  open.rel = 'noopener';
  const act = (label, path, body, done) => {
    const b = add('button', 'secondary', label, row);
    b.type = 'button';
    b.addEventListener('click', async () => {
      try {
        await api(`/api/directory/${encodeURIComponent(a.id)}/${path}`, body);
        done(b);
      } catch (err) { toast(err.message); }
    });
  };
  if (admin) {
    if (a.reports) add('p', 'warn small', `${t('apps.reports')}: ${a.reports}`);
    act(a.hidden ? t('apps.show') : t('apps.hide'), 'hide', { hidden: !a.hidden }, loadApps);
  } else {
    act(t('apps.report'), 'report', {}, (b) => { b.disabled = true; toast(t('apps.reported')); });
  }
  return el;
}

async function loadApps() {
  const box = $('#apps-list');
  let data = { apps: [] };
  let error = '';
  try { data = await api('/api/directory'); } catch (err) { error = err.message; }
  box.replaceChildren(...data.apps.map((a) => renderApp(a, data.admin)));
  if (error || !box.children.length) {
    const p = document.createElement('p');
    p.className = 'muted small';
    p.textContent = error || t('apps.none');
    box.appendChild(p);
  }
}

async function createProject() {
  setMsg($('#project-msg'), '');
  const name = $('#np-name').value.trim();
  try {
    const r = await api('/api/projects', {
      name,
      network: $('#np-network').value,
      allowedOrigins: $('#np-origins').value.split('\n').map((s) => s.trim()).filter(Boolean),
    });
    // Secret nur EINMAL anzeigen.
    show($('#new-project-form'), false);
    $('#np-name').value = '';
    alert(`${t('bk.secretonce')}\n\nProject-ID: ${r.project.id}\nSecret: ${r.secret}`);
    buzz(20);
    loadProjects();
  } catch (err) {
    setMsg($('#project-msg'), err.message);
  }
}

// ---------- Rückleitung nach Deep-Links (?pay / ?verify) ----------
// `return` aus der URL wird nie direkt benutzt: Der Server prüft es gegen
// ORANGE_ORIGINS, ORANGE_TRUSTED_APPS und die Origins des Projekts.
function returnQuery(params) {
  const ret = params.get('return');
  return ret ? `?return=${encodeURIComponent(ret)}` : '';
}

function trustedReturnUrl(res) {
  if (res.returnRejected) console.warn('[orange-bar] Rückleitungs-URL nicht freigegeben – keine Weiterleitung.');
  return typeof res.returnUrl === 'string' ? res.returnUrl : null;
}


// ---------- Mintly Lab NFT-Mint (?mint_sign=1 / ?mint_batch=1) ----------
// maybeHandleMintSignRequest_v12
const MINT_SIGN_STORE = 'mintly.mint_sign.v12';
const MINT_BATCH_STORE = 'mintly.mint_batch.v12';
// Frühere Patch-Versionen legten den Seed hier ab: Reste beim Start löschen.
try {
  for (const k of Object.keys(sessionStorage)) if (k.startsWith('mintly.mint_unlock.')) sessionStorage.removeItem(k);
} catch { /* ignore */ }
const DEFAULT_BATCH_GAP_MS = 5000;
let mintSignReturnUrl = null;
let mintBatchBusy = false;

/** Unlock: Seed nur im RAM dieser Seite, nie im Browser-Speicher. */
let mintUnlock = null; // { seed: Uint8Array, expiresAt }

/** Vollflächen-Overlay: verdeckt Senden-Formular / leeren schwarzen Bereich. */
function ensureMintTickerHost() {
  let root = document.getElementById('mintly-mint-overlay');
  if (!root) {
    root = document.createElement('div');
    root.id = 'mintly-mint-overlay';
    root.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:flex-start;justify-content:center;padding:max(16px,env(safe-area-inset-top,16px)) 16px 96px;background:rgba(4,10,14,0.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);overflow:auto;';
    const card = document.createElement('div');
    card.id = 'mintly-mint-ticker';
    card.setAttribute('role', 'status');
    card.style.cssText = 'width:100%;max-width:28rem;margin-top:12vh;background:rgba(8,28,36,0.98);color:#fff;border:1px solid rgba(8,145,178,0.55);border-radius:16px;padding:16px;box-shadow:0 16px 48px rgba(0,0,0,0.55);';
    root.appendChild(card);
    document.body.appendChild(root);
  }
  root.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  return document.getElementById('mintly-mint-ticker');
}

function hideMintTickerHost() {
  const root = document.getElementById('mintly-mint-overlay');
  if (root) root.style.display = 'none';
  document.body.style.overflow = '';
  try {
    const pay = $('#pay-banner');
    if (pay) show(pay, false);
  } catch { /* ignore */ }
}

function clearMintUnlock() {
  if (mintUnlock?.seed) {
    try { mintUnlock.seed.fill(0); } catch { /* ignore */ }
  }
  mintUnlock = null;
}

function mintUnlockValid() {
  if (!mintUnlock?.seed || !(mintUnlock.expiresAt > Date.now())) return false;
  // Verhindere „gültigen“ aber geleerten Seed (alles 0)
  let nonzero = false;
  for (let i = 0; i < mintUnlock.seed.length; i++) {
    if (mintUnlock.seed[i] !== 0) { nonzero = true; break; }
  }
  return nonzero;
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Live-Ticker: erledigt / Rest / Fortschrittsbalken (+ optional Return-Button). */
function renderMintBatchTicker(banner, opts) {
  const total = opts.total || 0;
  const done = opts.done || 0;
  const failed = opts.failed || 0;
  const current = opts.current || 0; // 1-basiert während Arbeit, 0 = idle
  const remaining = Math.max(0, total - done - failed - (opts.inFlight ? 1 : 0));
  const processed = done + failed;
  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  const status = escHtml(opts.status || '');
  const waitSec = opts.waitSec;
  banner.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;width:100%">
      <div style="font-weight:800;font-size:1.15rem;letter-spacing:0.01em">🃏 NFT-Mint ${current > 0 ? current + '/' + total : total + ' Karten'}</div>
      <div style="display:flex;justify-content:space-between;gap:8px;font-size:0.95rem;font-variant-numeric:tabular-nums">
        <span>✅ ${done} fertig</span>
        <span>⏳ ${remaining} offen</span>
        <span>${failed ? ('❌ ' + failed) : (pct + '%')}</span>
      </div>
      <div style="height:12px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden">
        <div style="height:100%;width:${pct}%;background:#0891b2;transition:width 0.25s ease"></div>
      </div>
      <div style="font-size:0.9rem;color:rgba(255,255,255,0.78);line-height:1.4">${status}${waitSec != null ? (' · noch ' + waitSec + 's Pause') : ''}</div>
      <div style="margin-top:2px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1)">
        <div style="font-size:0.78rem;font-weight:700;color:rgba(255,255,255,0.9);margin-bottom:6px">Was passiert hier? (ganz einfach)</div>
        <div style="font-size:0.78rem;color:rgba(255,255,255,0.72);line-height:1.45">
          <strong style="color:#fff">Mint</strong> heißt: Wir stempeln dein Sammelbild dauerhaft auf die Blockchain.
          Danach ist es unveränderlich und nachweisbar deins.
          Dafür zahlst du ein bisschen IOTA als Netzwerkgebühr und Speicher-Kaution – die Kaution kann später beim Löschen (Burn) wieder frei werden.
        </div>
        <div style="font-size:0.72rem;color:rgba(255,255,255,0.55);margin-top:8px;line-height:1.4">
          Balken = Fortschritt · ✅ fertig · ⏳ noch offen · Fenster offen lassen · Passkey nur einmal.
        </div>
      </div>
    </div>
  `;
  if (opts.showReturn) {
    const wrap = banner.firstElementChild || banner;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Zurück zur App';
    btn.style.cssText = 'margin-top:8px;align-self:stretch;padding:0.85rem 1rem;font-weight:700;border:0;border-radius:12px;background:#0891b2;color:#fff;cursor:pointer;font-size:1rem;width:100%';
    btn.addEventListener('click', () => {
      if (typeof opts.onReturn === 'function') opts.onReturn();
    });
    wrap.appendChild(btn);
  }
}

async function sleepWithTicker(banner, baseOpts, gapMs) {
  const steps = Math.max(1, Math.ceil(gapMs / 250));
  const stepMs = gapMs / steps;
  for (let s = steps; s >= 1; s--) {
    const waitSec = Math.max(1, Math.ceil((s * stepMs) / 1000));
    renderMintBatchTicker(banner, { ...baseOpts, waitSec, status: baseOpts.status || 'Pause für Gas/Chain – kein Passkey nötig' });
    await sleepMs(stepMs);
  }
}

(function persistMintSignRequestEarly() {
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('mint_sign') === '1') {
      sessionStorage.setItem(MINT_SIGN_STORE, JSON.stringify({
        returnUrl: params.get('return'),
        token: params.get('token'),
        api: params.get('api'),
        cardId: params.get('card_id'),
      }));
    } else if (params.get('mint_batch') === '1') {
      sessionStorage.setItem(MINT_BATCH_STORE, JSON.stringify({
        returnUrl: params.get('return'),
        batchId: params.get('batch'),
        api: params.get('api'),
      }));
    } else {
      // Frische Navigation ohne Mint-Deep-Link → alten Store verwerfen
      sessionStorage.removeItem(MINT_SIGN_STORE);
      sessionStorage.removeItem(MINT_BATCH_STORE);
      try {
        for (const k of ['v8','v9','v10','v11']) {
          sessionStorage.removeItem('mintly.mint_sign.' + k);
          sessionStorage.removeItem('mintly.mint_batch.' + k);
        }
      } catch { /* ignore */ }
      hideMintTickerHost();
    }
  } catch { /* ignore */ }
})();

async function ensureMintUnlock(keys, ttlSec, msgEl) {
  if (mintUnlockValid()) return mintUnlock;
  clearMintUnlock();
  setMsg(msgEl, t('pay.check'), true);
  const out = await getPrfOutput(keys.map((k) => k.credential_id));
  if (!out) throw new Error(t('sc.noprf'));
  const row = keys.find((k) => k.credential_id === out.credentialId);
  if (!row) throw new Error(t('sc.nokey'));
  const seed = await unwrapSeed(row.wrapped, out.prf);
  // Eigene Kopie – Signatur-Libs dürfen den Unlock-Seed nicht leeren
  const seedCopy = new Uint8Array(seed);
  try { seed.fill(0); } catch { /* ignore */ }
  const ttlMs = Math.max(60, Number(ttlSec) || 300) * 1000;
  mintUnlock = { seed: seedCopy, expiresAt: Date.now() + ttlMs };
  return mintUnlock;
}

async function signProvidedTxWithUnlock(txBytesB64, msgEl, ttlSec) {
  if (!usesSelfCustodySigning()) {
    throw new Error('Mint-Signatur nur im Self-Custody-Modus verfügbar.');
  }
  const { keys } = await api('/api/wallet/custody');
  const unlock = await ensureMintUnlock(keys, ttlSec, msgEl);
  // Pro Signatur frische Kopie – Unlock bleibt erhalten
  const seedForSign = new Uint8Array(unlock.seed);
  const signatureB64 = await signIotaTransactionBytes(b64ToU8(txBytesB64), seedForSign);
  try { seedForSign.fill(0); } catch { /* ignore */ }
  setMsg(msgEl, t('sc.submitting'), true);
  return api('/api/wallet/tx/submit', { txBytesB64, signatureB64 });
}

async function fetchFreshMintTx(apiBase, token) {
  const res = await fetch(apiBase + '/mints/sign-payload/' + encodeURIComponent(token));
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  const txB64 = data.txBytesFull || data.txBytes || null;
  if (!txB64) throw new Error('Keine Mint-TX');
  return { txB64, cardId: data.cardId || null };
}

async function postMintBatchResults(apiBase, batchId, results) {
  try {
    const res = await fetch(apiBase + '/mints/batch-sign-results/' + encodeURIComponent(batchId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ results }),
    });
    if (!res.ok) {
      console.warn('[mint-batch] results POST', res.status);
    }
  } catch (err) {
    console.warn('[mint-batch] results POST failed', err);
  }
}

async function maybeHandleMintSignRequest() {
  const params = new URLSearchParams(location.search);
  let stored = null;
  try { stored = JSON.parse(sessionStorage.getItem(MINT_SIGN_STORE) || 'null'); } catch { stored = null; }

  if (params.get('mint_sign') !== '1' && !stored) return;
  if (params.get('mint_batch') === '1' || sessionStorage.getItem(MINT_BATCH_STORE)) return;
  if (params.get('app_login') === '1' || params.get('pay')) return;

  const requestedReturn = params.get('return') || stored?.returnUrl || null;
  const token = params.get('token') || stored?.token || null;
  const apiBase = (params.get('api') || stored?.api || '').replace(/\/+$/, '');
  let cardId = params.get('card_id') || stored?.cardId || null;
  // Tx nie aus dem Link übernehmen, nur von der freigegebenen App laden.
  let txB64 = null;

  history.replaceState({}, '', location.pathname);
  try {
    await assertTrustedApp(apiBase, requestedReturn);
    mintSignReturnUrl = requestedReturn;
  } catch (err) {
    mintSignReturnUrl = null;
    sessionStorage.removeItem(MINT_SIGN_STORE);
    toast(err.message);
    return;
  }

  if (token && apiBase) {
    try {
      const fresh = await fetchFreshMintTx(apiBase, token);
      txB64 = fresh.txB64;
      if (!cardId) cardId = fresh.cardId;
    } catch (err) {
      toast('Mint-Payload nicht ladbar: ' + (err.message || err));
      try { sessionStorage.removeItem(MINT_SIGN_STORE); } catch { /* ignore */ }
      redirectMintSign('rejected', null, cardId);
      return;
    }
  }

  if (!txB64 || !cardId) {
    toast('Mint-Anfrage unvollständig');
    try { sessionStorage.removeItem(MINT_SIGN_STORE); } catch { /* ignore */ }
    redirectMintSign('rejected', null, cardId);
    return;
  }
  if (needsCustodyMigration()) {
    toast(t('sc.migrate'));
    try { sessionStorage.removeItem(MINT_SIGN_STORE); } catch { /* ignore */ }
    redirectMintSign('rejected', null, cardId);
    return;
  }
  const banner = ensureMintTickerHost();
  banner.innerHTML = mintUnlockValid()
    ? `🃏 NFT-Mint für Mintly Lab<br><span class="muted">Unlock aktiv – wird signiert …</span>`
    : `🃏 NFT-Mint für Mintly Lab<br><span class="muted">Passkey bestätigen …</span>`;
  show(banner, true);
  try {
    const result = await signProvidedTxWithUnlock(txB64, banner, 300);
    try { sessionStorage.removeItem(MINT_SIGN_STORE); } catch { /* ignore */ }
    toast('✅ NFT gemintet');
    redirectMintSign('confirmed', result.digest, cardId);
  } catch (err) {
    show(banner, false);
    clearMintUnlock();
    try { sessionStorage.removeItem(MINT_SIGN_STORE); } catch { /* ignore */ }
    toast(err.message || 'Mint fehlgeschlagen');
    redirectMintSign('rejected', null, cardId);
  }
}

async function maybeHandleMintBatchRequest() {
  if (mintBatchBusy) return;

  const params = new URLSearchParams(location.search);
  let stored = null;
  try { stored = JSON.parse(sessionStorage.getItem(MINT_BATCH_STORE) || 'null'); } catch { stored = null; }

  if (params.get('mint_batch') !== '1' && !stored) return;
  if (params.get('app_login') === '1' || params.get('pay')) return;

  mintBatchBusy = true;
  const requestedReturn = params.get('return') || stored?.returnUrl || null;
  const batchId = params.get('batch') || stored?.batchId || null;
  const apiBase = (params.get('api') || stored?.api || '').replace(/\/+$/, '');

  history.replaceState({}, '', location.pathname);
  try {
    await assertTrustedApp(apiBase, requestedReturn);
    mintSignReturnUrl = requestedReturn;
  } catch (err) {
    mintBatchBusy = false;
    mintSignReturnUrl = null;
    sessionStorage.removeItem(MINT_BATCH_STORE);
    toast(err.message);
    return;
  }

  if (!batchId || !apiBase) {
    mintBatchBusy = false;
    toast('Mint-Batch unvollständig');
    try { sessionStorage.removeItem(MINT_BATCH_STORE); } catch { /* ignore */ }
    redirectMintBatch('rejected', batchId);
    return;
  }
  if (needsCustodyMigration()) {
    mintBatchBusy = false;
    toast(t('sc.migrate'));
    try { sessionStorage.removeItem(MINT_BATCH_STORE); } catch { /* ignore */ }
    redirectMintBatch('rejected', batchId);
    return;
  }

  let items = [];
  let unlockTtlSec = 300;
  let batchGapMs = DEFAULT_BATCH_GAP_MS;
  try {
    const res = await fetch(apiBase + '/mints/batch-sign-payload/' + encodeURIComponent(batchId));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    items = Array.isArray(data.items) ? data.items : [];
    unlockTtlSec = data.unlockTtlSec || 300;
    batchGapMs = Math.max(1500, Number(data.batchGapMs) || DEFAULT_BATCH_GAP_MS);
  } catch (err) {
    mintBatchBusy = false;
    toast('Batch-Payload nicht ladbar: ' + (err.message || err));
    try { sessionStorage.removeItem(MINT_BATCH_STORE); } catch { /* ignore */ }
    redirectMintBatch('rejected', batchId);
    return;
  }

  if (!items.length) {
    mintBatchBusy = false;
    toast('Keine Mints im Batch');
    try { sessionStorage.removeItem(MINT_BATCH_STORE); } catch { /* ignore */ }
    redirectMintBatch('rejected', batchId);
    return;
  }

  const banner = ensureMintTickerHost();
  const estMin = Math.max(1, Math.ceil((items.length * (batchGapMs + 2500)) / 60000));
  renderMintBatchTicker(banner, {
    total: items.length,
    done: 0,
    failed: 0,
    current: 0,
    status: 'Zuerst einmal Passkey / Face ID – dann automatisch (ca. ' + estMin + ' Min.)',
  });
  show(banner, true);

  const results = [];
  try {
    // Einmal Unlock VOR der Schleife – danach kein getPrfOutput mehr
    if (!usesSelfCustodySigning()) throw new Error('Mint-Signatur nur im Self-Custody-Modus verfügbar.');
    const { keys } = await api('/api/wallet/custody');
    if (!mintUnlockValid()) {
      renderMintBatchTicker(banner, {
        total: items.length,
        done: 0,
        failed: 0,
        current: 0,
        status: 'Passkey / Face ID einmal bestätigen …',
      });
      await ensureMintUnlock(keys, unlockTtlSec, banner);
    } else {
      renderMintBatchTicker(banner, {
        total: items.length,
        done: 0,
        failed: 0,
        current: 0,
        status: 'Unlock aktiv – starte Mints …',
      });
    }
    if (!mintUnlockValid()) throw new Error(t('sc.noprf'));

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const doneSoFar = results.filter((r) => r.status === 'confirmed').length;
      const failedSoFar = results.filter((r) => r.status === 'rejected').length;
      renderMintBatchTicker(banner, {
        total: items.length,
        done: doneSoFar,
        failed: failedSoFar,
        current: i + 1,
        inFlight: true,
        status: 'Signieren & senden …',
      });
      if (!it.signToken) {
        results.push({ cardId: it.cardId, status: 'rejected', digest: null, error: 'no_token' });
        await postMintBatchResults(apiBase, batchId, results);
        continue;
      }
      try {
        if (!mintUnlockValid()) {
          await ensureMintUnlock(keys, unlockTtlSec, banner);
        }
        const fresh = await fetchFreshMintTx(apiBase, it.signToken);
        const cardId = fresh.cardId || it.cardId;
        const seedForSign = new Uint8Array(mintUnlock.seed);
        const signatureB64 = await signIotaTransactionBytes(b64ToU8(fresh.txB64), seedForSign);
        try { seedForSign.fill(0); } catch { /* ignore */ }
        const result = await api('/api/wallet/tx/submit', { txBytesB64: fresh.txB64, signatureB64 });
        results.push({ cardId, status: 'confirmed', digest: result.digest });
        await postMintBatchResults(apiBase, batchId, results);
        if (mintUnlock) {
          mintUnlock.expiresAt = Math.max(mintUnlock.expiresAt, Date.now() + 60_000);
        }
        const doneNow = results.filter((r) => r.status === 'confirmed').length;
        const failedNow = results.filter((r) => r.status === 'rejected').length;
        if (i < items.length - 1) {
          await sleepWithTicker(banner, {
            total: items.length,
            done: doneNow,
            failed: failedNow,
            current: i + 1,
            status: 'Fertig – Pause für Gas/Chain',
          }, batchGapMs);
        } else {
          renderMintBatchTicker(banner, {
            total: items.length,
            done: doneNow,
            failed: failedNow,
            current: items.length,
            status: 'Alle erledigt.',
          });
        }
      } catch (err) {
        results.push({
          cardId: it.cardId,
          status: 'rejected',
          digest: null,
          error: String(err.message || err),
        });
        await postMintBatchResults(apiBase, batchId, results);
        const doneNow = results.filter((r) => r.status === 'confirmed').length;
        const failedNow = results.filter((r) => r.status === 'rejected').length;
        renderMintBatchTicker(banner, {
          total: items.length,
          done: doneNow,
          failed: failedNow,
          current: i + 1,
          status: 'Fehler: ' + String(err.message || err).slice(0, 80),
        });
        if (/noprf|nokey|Passkey|WebAuthn|NotAllowed|Abort/i.test(String(err.message || err))) {
          clearMintUnlock();
          break;
        }
        if (i < items.length - 1) {
          await sleepWithTicker(banner, {
            total: items.length,
            done: doneNow,
            failed: failedNow,
            current: i + 1,
            status: 'Weiter mit nächster Karte',
          }, batchGapMs);
        }
      }
    }

    try {
      await postMintBatchResults(apiBase, batchId, results);
    } catch { /* ignore */ }

    try { sessionStorage.removeItem(MINT_BATCH_STORE); } catch { /* ignore */ }
    const ok = results.filter((r) => r.status === 'confirmed').length;
    const failedFinal = results.filter((r) => r.status === 'rejected').length;
    toast(ok ? ('✅ ' + ok + '/' + items.length + ' NFTs gemintet') : 'Mint-Batch fehlgeschlagen');
    clearMintUnlock();
    renderMintBatchTicker(banner, {
      total: items.length,
      done: ok,
      failed: failedFinal,
      current: items.length,
      status: ok === items.length
        ? 'Fertig – alle NFTs gemintet.'
        : (ok > 0 ? (ok + ' von ' + items.length + ' gemintet.') : 'Batch fehlgeschlagen.'),
      showReturn: true,
      onReturn: () => {
        mintBatchBusy = false;
        redirectMintBatch(ok > 0 ? 'confirmed' : 'rejected', batchId);
      },
    });
  } catch (err) {
    clearMintUnlock();
    try { await postMintBatchResults(apiBase, batchId, results); } catch { /* ignore */ }
    try { sessionStorage.removeItem(MINT_BATCH_STORE); } catch { /* ignore */ }
    toast(err.message || 'Mint-Batch fehlgeschlagen');
    show(banner, true);
    const okCatch = results.filter((r) => r.status === 'confirmed').length;
    renderMintBatchTicker(banner, {
      total: items.length,
      done: okCatch,
      failed: Math.max(0, results.length - okCatch),
      current: 0,
      status: String(err.message || 'Mint-Batch fehlgeschlagen').slice(0, 120),
      showReturn: true,
      onReturn: () => {
        mintBatchBusy = false;
        redirectMintBatch(okCatch > 0 ? 'confirmed' : 'rejected', batchId);
      },
    });
  }
}

function redirectMintSign(status, digest, cardId) {
  hideMintTickerHost();
  if (!mintSignReturnUrl) return;
  try {
    const url = new URL(mintSignReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_mint', '1');
    url.searchParams.set('ob_status', status);
    if (digest) url.searchParams.set('ob_digest', digest);
    if (cardId) url.searchParams.set('card_id', cardId);
    location.href = url.toString();
  } catch { /* ungültige return-URL */ }
}

function redirectMintBatch(status, batchId) {
  hideMintTickerHost();
  if (!mintSignReturnUrl) return;
  try {
    const url = new URL(mintSignReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_mint_batch', '1');
    url.searchParams.set('ob_status', status);
    if (batchId) url.searchParams.set('batch', batchId);
    location.href = url.toString();
  } catch { /* ungültige return-URL */ }
}


// ---------- Mintly Lab NFT-Burn (?burn_sign=1 / ?burn_batch=1) ----------
// maybeHandleBurnSignRequest_v7
const BURN_SIGN_STORE = 'mintly.burn_sign.v7';
const BURN_BATCH_STORE = 'mintly.burn_batch.v7';
const DEFAULT_BURN_GAP_MS = 4000;
/** Nur echte Passkey-/WebAuthn-Abbrüche – NICHT Chain-„aborted“ (Gas/Version). */
const BURN_AUTH_ABORT_RE = /noprf|nokey|Passkey|WebAuthn|NotAllowedError|AbortError|The operation either timed out or was not allowed/i;
const BURN_RETRYABLE_RE = /version|objectnotfound|object.?not.?found|aborted|concurrent|stale|referenced|lock|congest/i;
let burnSignReturnUrl = null;
let burnBatchBusy = false;

/** Vollflächen-Overlay: verdeckt Senden-Formular / leeren schwarzen Bereich. */
function ensureBurnTickerHost() {
  let root = document.getElementById('mintly-burn-overlay');
  if (!root) {
    root = document.createElement('div');
    root.id = 'mintly-burn-overlay';
    root.style.cssText = 'position:fixed;inset:0;z-index:100000;display:flex;align-items:flex-start;justify-content:center;padding:max(16px,env(safe-area-inset-top,16px)) 16px 96px;background:rgba(6,4,8,0.92);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);overflow:auto;';
    const card = document.createElement('div');
    card.id = 'mintly-burn-ticker';
    card.setAttribute('role', 'status');
    card.style.cssText = 'width:100%;max-width:28rem;margin-top:12vh;background:rgba(40,12,18,0.98);color:#fff;border:1px solid rgba(225,29,72,0.55);border-radius:16px;padding:16px;box-shadow:0 16px 48px rgba(0,0,0,0.55);';
    root.appendChild(card);
    document.body.appendChild(root);
  }
  root.style.display = 'flex';
  document.body.style.overflow = 'hidden';
  return document.getElementById('mintly-burn-ticker');
}

function hideBurnTickerHost() {
  const root = document.getElementById('mintly-burn-overlay');
  if (root) root.style.display = 'none';
  document.body.style.overflow = '';
  try {
    const pay = $('#pay-banner');
    if (pay) show(pay, false);
  } catch { /* ignore */ }
}

(function persistBurnSignRequestEarly() {
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('burn_sign') === '1') {
      sessionStorage.setItem(BURN_SIGN_STORE, JSON.stringify({
        returnUrl: params.get('return'),
        token: params.get('token'),
        api: params.get('api'),
        cardId: params.get('card_id'),
        nftId: params.get('nft_id'),
      }));
    } else if (params.get('burn_batch') === '1') {
      sessionStorage.setItem(BURN_BATCH_STORE, JSON.stringify({
        returnUrl: params.get('return'),
        batch: params.get('batch'),
        api: params.get('api'),
      }));
    } else {
      // Frische Navigation ohne Burn-Deep-Link → keinen alten Batch wiederbeleben
      // (sonst blockiert Overlay den App-Login / Passkey).
      sessionStorage.removeItem(BURN_SIGN_STORE);
      sessionStorage.removeItem(BURN_BATCH_STORE);
      try {
        sessionStorage.removeItem('mintly.burn_sign.v2');
        sessionStorage.removeItem('mintly.burn_batch.v2');
        sessionStorage.removeItem('mintly.burn_sign.v3');
        sessionStorage.removeItem('mintly.burn_batch.v3');
        sessionStorage.removeItem('mintly.burn_sign.v4');
        sessionStorage.removeItem('mintly.burn_batch.v4');
        sessionStorage.removeItem('mintly.burn_sign.v5');
        sessionStorage.removeItem('mintly.burn_batch.v5');
        sessionStorage.removeItem('mintly.burn_sign.v6');
        sessionStorage.removeItem('mintly.burn_batch.v6');
      } catch { /* ignore */ }
      hideBurnTickerHost();
    }
  } catch { /* ignore */ }
})();

async function fetchFreshBurnTx(apiBase, token) {
  const res = await fetch(apiBase + '/burns/sign-payload/' + encodeURIComponent(token));
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  const txB64 = data.txBytesFull || data.txBytes || null;
  if (!txB64) throw new Error('Keine Burn-TX');
  return { txB64, cardId: data.cardId || null, nftId: data.nftId || null };
}

async function postBurnBatchResults(apiBase, batchId, results) {
  try {
    await fetch(apiBase + '/burns/batch-sign-results/' + encodeURIComponent(batchId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ results }),
    });
  } catch { /* ignore */ }
}

function renderBurnBatchTicker(banner, opts) {
  const total = opts.total || 0;
  const done = opts.done || 0;
  const failed = opts.failed || 0;
  const current = opts.current || 0;
  const remaining = Math.max(0, total - done - failed - (opts.inFlight ? 1 : 0));
  const processed = done + failed;
  const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
  banner.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;width:100%">
      <div style="font-weight:800;font-size:1.15rem;letter-spacing:0.01em">🔥 NFT-Burn ${current > 0 ? current + '/' + total : total + ' NFTs'}</div>
      <div style="display:flex;justify-content:space-between;gap:8px;font-variant-numeric:tabular-nums;font-size:0.95rem">
        <span>✅ ${done} fertig</span><span>⏳ ${remaining} offen</span><span>${failed ? ('❌ ' + failed) : (pct + '%')}</span>
      </div>
      <div style="height:12px;border-radius:999px;background:rgba(255,255,255,0.12);overflow:hidden">
        <div style="height:100%;width:${pct}%;background:#e11d48;transition:width 0.25s ease"></div>
      </div>
      <div style="font-size:0.9rem;color:rgba(255,255,255,0.78);line-height:1.4">${escHtml(opts.status || '')}${opts.waitSec != null ? (' · noch ' + opts.waitSec + 's') : ''}</div>
      <div style="margin-top:2px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1)">
        <div style="font-size:0.78rem;font-weight:700;color:rgba(255,255,255,0.9);margin-bottom:6px">Was passiert hier? (ganz einfach)</div>
        <div style="font-size:0.78rem;color:rgba(255,255,255,0.72);line-height:1.45">
          Ein NFT ist wie ein digitales Sammelbild auf der Blockchain: einmal da, unveränderlich und nachweisbar deins.
          <strong style="color:#fff">Burn</strong> heißt: Wir werfen dieses Bild endgültig weg.
          Die IOTA, die beim Erstellen als Speicher-Kaution hinterlegt wurden, werden dabei wieder freigegeben (kleine Netzwerkgebühren können abgehen).
        </div>
        <div style="font-size:0.72rem;color:rgba(255,255,255,0.55);margin-top:8px;line-height:1.4">
          Balken = Fortschritt · ✅ weg · ⏳ noch dran · Fenster offen lassen · Passkey nur einmal.
        </div>
      </div>
    </div>
  `;
  if (opts.showReturn) {
    const wrap = banner.firstElementChild || banner;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Zurück zur App';
    btn.style.cssText = 'margin-top:8px;align-self:stretch;padding:0.85rem 1rem;font-weight:700;border:0;border-radius:12px;background:#e11d48;color:#fff;cursor:pointer;font-size:1rem;width:100%';
    btn.addEventListener('click', () => { if (typeof opts.onReturn === 'function') opts.onReturn(); });
    wrap.appendChild(btn);
  }
}

async function sleepWithBurnTicker(banner, baseOpts, gapMs) {
  const steps = Math.max(1, Math.ceil(gapMs / 250));
  const stepMs = gapMs / steps;
  for (let s = steps; s >= 1; s--) {
    renderBurnBatchTicker(banner, { ...baseOpts, waitSec: Math.max(1, Math.ceil((s * stepMs) / 1000)), status: baseOpts.status || 'Pause' });
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

async function maybeHandleBurnSignRequest() {
  const params = new URLSearchParams(location.search);
  let stored = null;
  try { stored = JSON.parse(sessionStorage.getItem(BURN_SIGN_STORE) || 'null'); } catch { stored = null; }
  if (params.get('burn_sign') !== '1' && !stored) return;
  if (params.get('burn_batch') === '1' || params.get('mint_batch') === '1' || params.get('mint_sign') === '1') return;
  if (params.get('app_login') === '1' || params.get('pay')) return;
  if (burnBatchBusy) return;

  const requestedReturn = params.get('return') || stored?.returnUrl || null;
  const token = params.get('token') || stored?.token || null;
  const apiBase = (params.get('api') || stored?.api || '').replace(/\/+$/, '');
  let cardId = params.get('card_id') || stored?.cardId || null;
  let nftId = params.get('nft_id') || stored?.nftId || null;
  history.replaceState({}, '', location.pathname);
  try {
    await assertTrustedApp(apiBase, requestedReturn);
    burnSignReturnUrl = requestedReturn;
  } catch (err) {
    burnSignReturnUrl = null;
    sessionStorage.removeItem(BURN_SIGN_STORE);
    toast(err.message);
    return;
  }

  let txB64 = null;
  if (token && apiBase) {
    try {
      const fresh = await fetchFreshBurnTx(apiBase, token);
      txB64 = fresh.txB64;
      if (!cardId) cardId = fresh.cardId;
      if (!nftId) nftId = fresh.nftId;
    } catch (err) {
      toast('Burn-Payload nicht ladbar: ' + (err.message || err));
      try { sessionStorage.removeItem(BURN_SIGN_STORE); } catch { /* ignore */ }
      redirectBurnSign('rejected', null, cardId, nftId);
      return;
    }
  }
  if (!txB64 || !nftId) {
    toast('Burn-Anfrage unvollständig');
    try { sessionStorage.removeItem(BURN_SIGN_STORE); } catch { /* ignore */ }
    redirectBurnSign('rejected', null, cardId, nftId);
    return;
  }
  if (typeof needsCustodyMigration === 'function' && needsCustodyMigration()) {
    toast(typeof t === 'function' ? t('sc.migrate') : 'Self-Custody erforderlich');
    try { sessionStorage.removeItem(BURN_SIGN_STORE); } catch { /* ignore */ }
    redirectBurnSign('rejected', null, cardId, nftId);
    return;
  }

  const banner = ensureBurnTickerHost();
  banner.innerHTML = '🔥 NFT vernichten<br><span class="muted">Passkey bestätigen …</span><br><span class="muted" style="display:block;margin-top:8px;font-size:0.8rem;line-height:1.35">Ganz einfach: Das digitale Sammelbild wird endgültig von der Blockchain gelöscht. Hinterlegte IOTA-Speicher-Kaution wird wieder freigegeben.</span>';
  show(banner, true);
  try {
    if (typeof signProvidedTxWithUnlock !== 'function') throw new Error('Mint-Unlock-Patch fehlt');
    const result = await signProvidedTxWithUnlock(txB64, banner, 300);
    try { sessionStorage.removeItem(BURN_SIGN_STORE); } catch { /* ignore */ }
    toast('🔥 NFT vernichtet');
    redirectBurnSign('confirmed', result.digest, cardId, nftId);
  } catch (err) {
    show(banner, false);
    try { sessionStorage.removeItem(BURN_SIGN_STORE); } catch { /* ignore */ }
    toast(err.message || 'Burn fehlgeschlagen');
    redirectBurnSign('rejected', null, cardId, nftId);
  }
}

async function maybeHandleBurnBatchRequest() {
  const params = new URLSearchParams(location.search);
  let stored = null;
  try { stored = JSON.parse(sessionStorage.getItem(BURN_BATCH_STORE) || 'null'); } catch { stored = null; }
  if (params.get('burn_batch') !== '1' && !stored) return;
  if (params.get('app_login') === '1' || params.get('pay')) return;
  if (burnBatchBusy) return;
  burnBatchBusy = true;

  const requestedReturn = params.get('return') || stored?.returnUrl || null;
  const batchId = params.get('batch') || stored?.batch || null;
  const apiBase = (params.get('api') || stored?.api || '').replace(/\/+$/, '');
  history.replaceState({}, '', location.pathname);
  try {
    await assertTrustedApp(apiBase, requestedReturn);
    burnSignReturnUrl = requestedReturn;
  } catch (err) {
    burnBatchBusy = false;
    burnSignReturnUrl = null;
    sessionStorage.removeItem(BURN_BATCH_STORE);
    toast(err.message);
    return;
  }

  if (!batchId || !apiBase) {
    burnBatchBusy = false;
    toast('Burn-Batch unvollständig');
    redirectBurnBatch('rejected', batchId);
    return;
  }

  let items = [];
  let unlockTtlSec = 300;
  let batchGapMs = DEFAULT_BURN_GAP_MS;
  try {
    const res = await fetch(apiBase + '/burns/batch-sign-payload/' + encodeURIComponent(batchId));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    items = data.items || [];
    unlockTtlSec = data.unlockTtlSec || 300;
    batchGapMs = data.batchGapMs || DEFAULT_BURN_GAP_MS;
  } catch (err) {
    burnBatchBusy = false;
    toast('Burn-Batch nicht ladbar: ' + (err.message || err));
    redirectBurnBatch('rejected', batchId);
    return;
  }

  if (!items.length) {
    burnBatchBusy = false;
    toast('Keine Burns im Batch');
    redirectBurnBatch('rejected', batchId);
    return;
  }

  const banner = ensureBurnTickerHost();
  renderBurnBatchTicker(banner, { total: items.length, done: 0, failed: 0, status: 'Zuerst einmal Passkey …' });
  show(banner, true);
  const results = [];
  try {
    if (!usesSelfCustodySigning()) throw new Error('Burn nur im Self-Custody-Modus');
    const { keys } = await api('/api/wallet/custody');
    if (typeof mintUnlockValid === 'function' && !mintUnlockValid()) {
      renderBurnBatchTicker(banner, { total: items.length, status: 'Passkey / Face ID einmal bestätigen …' });
      await ensureMintUnlock(keys, unlockTtlSec, banner);
    }
    if (typeof mintUnlockValid === 'function' && !mintUnlockValid()) throw new Error(t('sc.noprf'));

    let stopBatch = false;
    for (let i = 0; i < items.length; i++) {
      if (stopBatch) break;
      const it = items[i];
      const doneSoFar = results.filter((r) => r.status === 'confirmed').length;
      const failedSoFar = results.filter((r) => r.status === 'rejected').length;
      renderBurnBatchTicker(banner, {
        total: items.length, done: doneSoFar, failed: failedSoFar, current: i + 1, inFlight: true, status: 'Vernichten …',
      });
      if (!it.signToken) {
        results.push({ nftId: it.nftId, cardId: it.cardId, signToken: null, status: 'rejected', digest: null, error: 'no_token' });
        await postBurnBatchResults(apiBase, batchId, results);
        continue;
      }
      let lastErr = null;
      let confirmed = false;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          if (typeof mintUnlockValid === 'function' && !mintUnlockValid()) {
            if (typeof mintUnlockValid === 'function' && !mintUnlockValid()) {
              await ensureMintUnlock(keys, unlockTtlSec, banner);
            }
          }
          if (typeof mintUnlockValid === 'function' && !mintUnlockValid()) throw new Error(t('sc.noprf'));
          const fresh = await fetchFreshBurnTx(apiBase, it.signToken);
          const seedForSign = new Uint8Array(mintUnlock.seed);
          const signatureB64 = await signIotaTransactionBytes(b64ToU8(fresh.txB64), seedForSign);
          try { seedForSign.fill(0); } catch { /* ignore */ }
          const result = await api('/api/wallet/tx/submit', { txBytesB64: fresh.txB64, signatureB64 });
          results.push({
            nftId: fresh.nftId || it.nftId,
            cardId: fresh.cardId || it.cardId,
            signToken: it.signToken,
            status: 'confirmed',
            digest: result.digest,
          });
          await postBurnBatchResults(apiBase, batchId, results);
          if (mintUnlock) {
            mintUnlock.expiresAt = Math.max(mintUnlock.expiresAt, Date.now() + 60_000);
          }
          confirmed = true;
          break;
        } catch (err) {
          lastErr = err;
          const msg = String(err && (err.message || err) || '');
          if (BURN_AUTH_ABORT_RE.test(msg)) {
            if (typeof clearMintUnlock === 'function') clearMintUnlock();
            stopBatch = true;
            break;
          }
          if (attempt < 3 && BURN_RETRYABLE_RE.test(msg)) {
            const doneNow = results.filter((r) => r.status === 'confirmed').length;
            const failedNow = results.filter((r) => r.status === 'rejected').length;
            renderBurnBatchTicker(banner, {
              total: items.length, done: doneNow, failed: failedNow, current: i + 1, inFlight: true,
              status: 'Retry ' + attempt + '/3 · frische Gas-TX …',
            });
            await sleepWithBurnTicker(
              banner,
              { total: items.length, done: doneNow, failed: failedNow, current: i + 1, status: 'Retry' },
              Math.max(batchGapMs, 5000),
            );
            continue;
          }
          break;
        }
      }
      if (!confirmed) {
        results.push({
          nftId: it.nftId, cardId: it.cardId, signToken: it.signToken,
          status: 'rejected', digest: null, error: String((lastErr && (lastErr.message || lastErr)) || 'burn_failed'),
        });
        await postBurnBatchResults(apiBase, batchId, results);
        if (stopBatch) break;
      }
      if (i < items.length - 1 && !stopBatch) {
        const doneNow = results.filter((r) => r.status === 'confirmed').length;
        const failedNow = results.filter((r) => r.status === 'rejected').length;
        await sleepWithBurnTicker(
          banner,
          { total: items.length, done: doneNow, failed: failedNow, current: i + 1, status: confirmed ? 'Pause' : 'Weiter' },
          batchGapMs,
        );
      }
    }

    await postBurnBatchResults(apiBase, batchId, results);
    try { sessionStorage.removeItem(BURN_BATCH_STORE); } catch { /* ignore */ }
    const ok = results.filter((r) => r.status === 'confirmed').length;
    const failedFinal = results.filter((r) => r.status === 'rejected').length;
    toast(ok ? ('🔥 ' + ok + '/' + items.length + ' NFTs vernichtet') : 'Burn-Batch fehlgeschlagen');
    if (typeof clearMintUnlock === 'function') clearMintUnlock();
    renderBurnBatchTicker(banner, {
      total: items.length, done: ok, failed: failedFinal, current: items.length,
      status: ok ? 'Fertig.' : 'Batch fehlgeschlagen.',
      showReturn: true,
      onReturn: () => { burnBatchBusy = false; redirectBurnBatch(ok > 0 ? 'confirmed' : 'rejected', batchId); },
    });
  } catch (err) {
    if (typeof clearMintUnlock === 'function') clearMintUnlock();
    await postBurnBatchResults(apiBase, batchId, results);
    try { sessionStorage.removeItem(BURN_BATCH_STORE); } catch { /* ignore */ }
    toast(err.message || 'Burn-Batch fehlgeschlagen');
    const okCatch = results.filter((r) => r.status === 'confirmed').length;
    renderBurnBatchTicker(banner, {
      total: items.length, done: okCatch, failed: Math.max(0, results.length - okCatch),
      status: String(err.message || 'Burn-Batch fehlgeschlagen').slice(0, 120),
      showReturn: true,
      onReturn: () => { burnBatchBusy = false; redirectBurnBatch(okCatch > 0 ? 'confirmed' : 'rejected', batchId); },
    });
  }
}

function redirectBurnSign(status, digest, cardId, nftId) {
  hideBurnTickerHost();
  if (!burnSignReturnUrl) return;
  try {
    const url = new URL(burnSignReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_burn', '1');
    url.searchParams.set('ob_status', status);
    if (digest) url.searchParams.set('ob_digest', digest);
    if (cardId) url.searchParams.set('card_id', cardId);
    if (nftId) url.searchParams.set('nft_id', nftId);
    location.href = url.toString();
  } catch { /* ignore */ }
}

function redirectBurnBatch(status, batchId) {
  hideBurnTickerHost();
  if (!burnSignReturnUrl) return;
  try {
    const url = new URL(burnSignReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_burn_batch', '1');
    url.searchParams.set('ob_status', status);
    if (batchId) url.searchParams.set('batch', batchId);
    location.href = url.toString();
  } catch { /* ignore */ }
}


// ---------- Mintly Lab Gutschein-Entwertung (?void_sign=1) ----------
// maybeHandleVoidSignRequest_v1
const VOID_SIGN_STORE = 'mintly.void_sign.v1';
let voidSignReturnUrl = null;

(function persistVoidSignRequestEarly() {
  try {
    const params = new URLSearchParams(location.search);
    if (params.get('void_sign') === '1') {
      sessionStorage.setItem(VOID_SIGN_STORE, JSON.stringify({
        returnUrl: params.get('return'),
        token: params.get('token'),
        api: params.get('api'),
        cardId: params.get('card_id'),
        nftId: params.get('nft_id'),
      }));
    }
  } catch { /* ignore */ }
})();

function redirectVoidSign(status, digest, cardId, nftId) {
  if (!voidSignReturnUrl) return;
  try {
    const url = new URL(voidSignReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_void', '1');
    url.searchParams.set('ob_status', status);
    if (digest) url.searchParams.set('ob_digest', digest);
    if (cardId) url.searchParams.set('card_id', cardId);
    if (nftId) url.searchParams.set('nft_id', nftId);
    location.href = url.toString();
  } catch { /* ignore */ }
}

async function maybeHandleVoidSignRequest() {
  const params = new URLSearchParams(location.search);
  let stored = null;
  try { stored = JSON.parse(sessionStorage.getItem(VOID_SIGN_STORE) || 'null'); } catch { stored = null; }
  if (params.get('void_sign') !== '1' && !stored) return;
  if (params.get('burn_sign') === '1' || params.get('mint_sign') === '1' || params.get('mint_batch') === '1' || params.get('burn_batch') === '1') return;
  if (params.get('app_login') === '1' || params.get('pay')) return;

  const requestedReturn = params.get('return') || stored?.returnUrl || null;
  const token = params.get('token') || stored?.token || null;
  const apiBase = (params.get('api') || stored?.api || '').replace(/\/+$/, '');
  let cardId = params.get('card_id') || stored?.cardId || null;
  let nftId = params.get('nft_id') || stored?.nftId || null;
  history.replaceState({}, '', location.pathname);
  try {
    await assertTrustedApp(apiBase, requestedReturn);
    voidSignReturnUrl = requestedReturn;
  } catch (err) {
    voidSignReturnUrl = null;
    sessionStorage.removeItem(VOID_SIGN_STORE);
    toast(err.message);
    return;
  }

  let txB64 = null;
  if (token && apiBase) {
    try {
      const res = await fetch(apiBase + '/vouchers/void/sign-payload/' + encodeURIComponent(token));
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      txB64 = data.txBytesFull || data.txBytes || null;
      if (!cardId) cardId = data.cardId || null;
      if (!nftId) nftId = data.nftId || null;
    } catch (err) {
      toast('Entwertungs-Payload nicht ladbar: ' + (err.message || err));
      try { sessionStorage.removeItem(VOID_SIGN_STORE); } catch { /* ignore */ }
      redirectVoidSign('rejected', null, cardId, nftId);
      return;
    }
  }
  if (!txB64 || !nftId) {
    toast('Entwertungs-Anfrage unvollständig');
    try { sessionStorage.removeItem(VOID_SIGN_STORE); } catch { /* ignore */ }
    redirectVoidSign('rejected', null, cardId, nftId);
    return;
  }

  const banner = typeof ensureBurnTickerHost === 'function' ? ensureBurnTickerHost() : null;
  if (banner) {
    banner.innerHTML = '🎫 Gutschein entwerten<br><span class="muted">Passkey bestätigen — der Kellner sieht das auf deinem Handy.</span>';
    show(banner, true);
  }
  try {
    if (typeof signProvidedTxWithUnlock !== 'function') throw new Error('Mint-Unlock-Patch fehlt');
    const result = await signProvidedTxWithUnlock(txB64, banner || document.body, 300);
    try { sessionStorage.removeItem(VOID_SIGN_STORE); } catch { /* ignore */ }
    toast('Gutschein entwertet');
    redirectVoidSign('confirmed', result.digest, cardId, nftId);
  } catch (err) {
    if (banner && typeof hideBurnTickerHost === 'function') hideBurnTickerHost();
    try { sessionStorage.removeItem(VOID_SIGN_STORE); } catch { /* ignore */ }
    toast(err.message || 'Entwertung fehlgeschlagen');
    redirectVoidSign('rejected', null, cardId, nftId);
  }
}

// ---------- In-Game-Zahlungsanfrage (?pay=<id>[&return=<url>]) ----------
let payOrigin = null;
let payReturnUrl = null;
let payRequestId = null;
let payReturnTimer = null;

function payReturnAppName() {
  if (!payReturnUrl) return null;
  try { return new URL(payReturnUrl, location.origin).hostname.replace(/^www\./, ''); } catch { return null; }
}

function payBackToAppLabel() {
  const app = payReturnAppName();
  return app ? t('pay.backToApp').replace('{app}', app) : t('pay.backToAppGeneric');
}

async function returnToGameFromPay() {
  const id = payRequestId;
  if (!payReturnUrl || !id) return;
  try {
    const pr = await api(`/api/pay/request/${encodeURIComponent(id)}`);
    let status = pr.status;
    if (status === 'pending') {
      try { await api(`/api/pay/request/${encodeURIComponent(id)}/reject`, {}); } catch { /* egal */ }
      status = 'rejected';
    }
    sessionStorage.removeItem('ob_pay_request');
    show($('#pay-banner'), false);
    redirectBack(id, status, pr.txDigest || undefined);
  } catch {
    redirectBack(id, 'rejected');
  }
}

function showPayReturnPrompt(id, status, digest) {
  clearTimeout(payReturnTimer);
  const app = payReturnAppName();
  const banner = $('#pay-banner');
  const label = payBackToAppLabel();
  const go = () => {
    clearTimeout(payReturnTimer);
    redirectBack(id, status, digest);
  };
  if (banner && app) {
    const done = status === 'confirmed';
    const hint = done ? t('pay.backAfterOk') : t('pay.backAfterOther');
    banner.innerHTML = `${done ? '✅' : '↩️'} <strong>${hint}</strong><br />
      <button id="btn-pay-back-app" type="button" class="primary" style="margin-top:10px">${label}</button>`;
    banner.querySelector('#btn-pay-back-app').addEventListener('click', go);
    show(banner, true);
    payReturnTimer = setTimeout(go, 1600);
  } else {
    go();
  }
}

async function maybeHandlePayRequest() {
  const params = new URLSearchParams(location.search);
  const id = params.get('pay');
  if (!id) return;
  try {
    // Redirect-Modus: Rückleitungsziel prüft der Server (kein offener Redirect).
    const pr = await api(`/api/pay/request/${encodeURIComponent(id)}${returnQuery(params)}`);
    payReturnUrl = trustedReturnUrl(pr);
    if (pr.status !== 'pending') {
      if (payReturnUrl) redirectBack(id, pr.status);
      return;
    }
    sessionStorage.setItem('ob_pay_request', pr.id);
    payOrigin = pr.origin;
    payRequestId = pr.id;
    if (pr.network && pr.network !== state.network) await switchNetwork(pr.network);
    goto('send');
    $('#send-to').value = pr.to;
    $('#send-amount').value = fmtIota(pr.amountNanos).replace(',', '.');
    const banner = $('#pay-banner');
    const backBtn = payReturnUrl
      ? `<button id="btn-pay-back-app" type="button" class="secondary" style="margin-top:10px">${payBackToAppLabel()}</button>`
      : '';
    banner.innerHTML = `🎮 <strong>${t('pay.request')}</strong> · <code></code>${pr.memo ? ' – „<em></em>“' : ''}<br />
      <span class="muted small">${t('pay.check')}</span>
      ${pr.projectId ? `<button id="btn-claim-gas" class="secondary" style="margin-top:10px">⛽ ${t('pay.getgas')}</button>` : ''}
      <button id="btn-pay-reject" class="secondary" style="margin-top:10px">${t('pay.reject')}</button>
      ${backBtn}`;
    banner.querySelector('code').textContent = pr.origin;
    if (pr.memo) banner.querySelector('em').textContent = pr.memo;
    banner.querySelector('#btn-pay-reject').addEventListener('click', rejectPayRequest);
    banner.querySelector('#btn-pay-back-app')?.addEventListener('click', () => void returnToGameFromPay());
    if (pr.projectId) {
      banner.querySelector('#btn-claim-gas').addEventListener('click', () => claimGas(pr.id));
      // Ohne Guthaben automatisch einmal Gas anbieten (still, Fehler ignorieren).
      maybeAutoClaimGas(pr.id);
    }
    show(banner, true);
  } catch { /* ungültige Anfrage ignorieren */ }
}

// Gas aus der Projekt-Station beziehen (durch den Barkeeper gesponsert).
async function claimGas(payReqId) {
  setMsg($('#send-msg'), t('pay.gasclaiming'), true);
  try {
    const r = await api('/api/projects/claim-gas', { payRequestId: payReqId });
    setMsg($('#send-msg'), `✅ ${t('pay.gasok')} (${short(r.digest)})`, true);
    toast(t('pay.gasok'));
    buzz(15);
    refreshHome();
  } catch (err) {
    setMsg($('#send-msg'), err.message);
  }
}

async function maybeAutoClaimGas(payReqId) {
  try {
    const s = await api('/api/wallet/summary');
    if (s.balance && BigInt(s.balance.totalBalance) > 0n) return; // schon Gas vorhanden
    await api('/api/projects/claim-gas', { payRequestId: payReqId });
    toast('⛽ ' + t('pay.gasok'));
    refreshHome();
  } catch { /* Limit erreicht o. Ä. – der Button bleibt für manuelle Versuche */ }
}

async function rejectPayRequest() {
  if (!payRequestId) return;
  try { await api(`/api/pay/request/${encodeURIComponent(payRequestId)}/reject`, {}); } catch { /* egal */ }
  sessionStorage.removeItem('ob_pay_request');
  show($('#pay-banner'), false);
  notifyGame('rejected');
}

function finishPayRequest(result) {
  const id = payRequestId || sessionStorage.getItem('ob_pay_request');
  sessionStorage.removeItem('ob_pay_request');
  show($('#pay-banner'), false);
  // Digest = Tx wurde angenommen → Spiel freischalten (außer explizit failure).
  const gameStatus = result.status === 'failure' ? 'failed'
    : (result.digest || result.status === 'success' || result.ok) ? 'confirmed' : 'pending';
  notifyGame(gameStatus, result.digest, id);
}

// Ergebnis ans Spiel melden: per postMessage (Popup) oder Redirect zurück.
function notifyGame(status, digest, id = payRequestId) {
  if (window.opener && payOrigin && payOrigin !== 'unbekannt') {
    window.opener.postMessage({ type: 'orange-bar:payment', status, digest }, payOrigin);
    setTimeout(() => window.close(), 1200);
  } else if (payReturnUrl && id) {
    showPayReturnPrompt(id, status, digest);
  } else if (id) {
    // Kein Return-Pfad: Status trotzdem in der UI zeigen (Spiel merkt nichts).
    toast(status === 'confirmed' ? t('send.txConfirmed') : status);
  }
}

function redirectBack(id, status, digest) {
  try {
    const url = new URL(payReturnUrl, location.origin);
    // Nur http(s)-Rückleitungen zulassen (kein javascript:/data: o. Ä.).
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_pay', id);
    url.searchParams.set('ob_status', status);
    if (digest) url.searchParams.set('ob_digest', digest);
    location.href = url.toString();
  } catch { /* ungültige return-URL ignorieren */ }
}

// ---------- ILF Ei-NFT-Mint (?ilf_mint=<orderId>&engine=&return=&ilf_mint_exp=&ilf_mint_attest=) ----------
let ilfMintReturnUrl = null;
let ilfMintOrderId = null;

function stashIlfMintFromUrl() {
  const params = new URLSearchParams(location.search);
  const orderId = params.get('ilf_mint');
  if (!orderId) return;
  sessionStorage.setItem(
    'ob_ilf_mint',
    JSON.stringify({
      orderId,
      engine: params.get('engine'),
      return: params.get('return'),
      exp: params.get('ilf_mint_exp'),
      attest: params.get('ilf_mint_attest'),
      kind: params.get('ilf_mint_kind') === 'burn' ? 'burn' : 'mint',
    }),
  );
}

function readIlfMintPending() {
  try {
    return JSON.parse(sessionStorage.getItem('ob_ilf_mint') || 'null');
  } catch {
    return null;
  }
}

async function runIlfMint() {
  const pending = readIlfMintPending();
  if (!pending?.orderId || !pending.engine || !pending.exp || !pending.attest) {
    throw new Error('ILF-Mint-Anfrage unvollständig — bitte im Spiel erneut „NFT minten“ starten.');
  }
  if (!state.address) throw new Error('Bitte zuerst in Orange Bar anmelden.');
  await assertTrustedApp(pending.engine, pending.return);
  ilfMintOrderId = pending.orderId;
  ilfMintReturnUrl = pending.return;
  const msgEl = $('#send-msg');
  setMsg(msgEl, '');
  const qs = new URLSearchParams({ address: state.address, exp: pending.exp, attest: pending.attest });
  const res = await fetch(
    `${String(pending.engine).replace(/\/$/, '')}/api/shop/orange-bar/mint/${encodeURIComponent(pending.orderId)}/payload?${qs}`,
    { credentials: 'omit' },
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = payload.detail || payload.error || `Mint-Daten (${res.status})`;
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  setMsg(msgEl, t('pay.check'), true);
  let result;
  if (state.selfCustody) {
    const { keys } = await api('/api/wallet/custody');
    const out = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!out) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === out.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    const seed = await unwrapSeed(row.wrapped, out.prf);
    const signatureB64 = await signIotaTransactionBytes(b64ToU8(payload.tx_bytes_b64), seed);
    seed.fill(0);
    setMsg(msgEl, t('sc.submitting'), true);
    result = await api('/api/wallet/tx/submit', { txBytesB64: payload.tx_bytes_b64, signatureB64 });
  } else {
    result = await confirmAndSend(
      { kind: 'programmable', txBytesB64: payload.tx_bytes_b64, mintOrderId: pending.orderId },
      msgEl,
    );
  }
  sessionStorage.removeItem('ob_ilf_mint');
  buzz(25);
  toast(`${t('send.sentDigest')} ${short(result.digest)}`);
  finishIlfMint(result.digest);
}

async function maybeHandleIlfMint() {
  stashIlfMintFromUrl();
  const pending = readIlfMintPending();
  if (!pending?.orderId) return;
  ilfMintReturnUrl = pending.return;
  ilfMintOrderId = pending.orderId;
  goto('send');
  const banner = $('#pay-banner');
  banner.innerHTML = pending.kind === 'burn'
    ? `🐣 <strong>ILF Ei-NFT verbrennen</strong><br />
    <span class="muted small">Dein Ei ist geschlüpft und die Kreatur liegt als NFT in deiner Wallet. Das Ei-NFT wird jetzt verbrannt — bitte mit Passkey bestätigen.</span>
    <button id="btn-ilf-mint-run" class="primary" style="margin-top:10px">Verbrennen mit Passkey bestätigen</button>`
    : `🥚 <strong>ILF Ei-NFT-Mint</strong><br />
    <span class="muted small">On-Chain-Mint aus der Eierhöhle — bitte mit Passkey bestätigen.</span>
    <button id="btn-ilf-mint-run" class="primary" style="margin-top:10px">Mint mit Passkey bestätigen</button>`;
  show(banner, true);
  banner.querySelector('#btn-ilf-mint-run').addEventListener('click', () => {
    void runIlfMint().catch((err) => {
      setMsg($('#send-msg'), err.name === 'NotAllowedError' ? t('send.confirmCancelled') : err.message);
    });
  });
  if (!state.address) {
    setMsg($('#auth-msg'), 'Bitte anmelden, danach „Mint mit Passkey bestätigen“.', true);
  }
}

function finishIlfMint(digest) {
  if (!ilfMintReturnUrl || !digest) return;
  try {
    const url = new URL(ilfMintReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_mint', ilfMintOrderId || '');
    url.searchParams.set('ob_mint_digest', digest);
    location.href = url.toString();
  } catch { /* ungültige return-URL ignorieren */ }
}

// ---------- ILF Owner-Sign (?ilf_owner_sign=&engine=&return=&ilf_owner_sign_exp=&ilf_owner_sign_attest=) ----------
let ilfOwnerSignReturnUrl = null;
let ilfOwnerSignId = null;

function stashIlfOwnerSignFromUrl() {
  const params = new URLSearchParams(location.search);
  const signId = params.get('ilf_owner_sign');
  if (!signId) return;
  sessionStorage.setItem(
    'ob_ilf_owner_sign',
    JSON.stringify({
      signId,
      engine: params.get('engine'),
      return: params.get('return'),
      exp: params.get('ilf_owner_sign_exp'),
      attest: params.get('ilf_owner_sign_attest'),
      action: params.get('ilf_owner_action') || '',
    }),
  );
}

function readIlfOwnerSignPending() {
  try {
    return JSON.parse(sessionStorage.getItem('ob_ilf_owner_sign') || 'null');
  } catch {
    return null;
  }
}

async function runIlfOwnerSign() {
  const pending = readIlfOwnerSignPending();
  if (!pending?.signId || !pending.engine || !pending.exp || !pending.attest) {
    throw new Error('ILF-Signatur-Anfrage unvollständig — bitte im Spiel erneut starten.');
  }
  if (!state.address) throw new Error('Bitte zuerst in Orange Bar anmelden.');
  await assertTrustedApp(pending.engine, pending.return);
  ilfOwnerSignId = pending.signId;
  ilfOwnerSignReturnUrl = pending.return;
  const msgEl = $('#send-msg');
  setMsg(msgEl, '');
  const qs = new URLSearchParams({ address: state.address, exp: pending.exp, attest: pending.attest });
  const res = await fetch(
    `${String(pending.engine).replace(/\/$/, '')}/api/shop/orange-bar/owner-sign/${encodeURIComponent(pending.signId)}/payload?${qs}`,
    { credentials: 'omit' },
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = payload.detail || payload.error || `Signatur-Daten (${res.status})`;
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  setMsg(msgEl, t('pay.check'), true);
  let signatureB64;
  if (state.selfCustody) {
    const { keys } = await api('/api/wallet/custody');
    const out = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!out) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === out.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    const seed = await unwrapSeed(row.wrapped, out.prf);
    signatureB64 = await signPersonalMessage(b64ToU8(payload.message_b64), seed);
    seed.fill(0);
  } else {
    const result = await confirmAndSend(
      { kind: 'owner_sign', messageB64: payload.message_b64, signId: pending.signId },
      msgEl,
    );
    signatureB64 = result.signatureB64;
  }
  sessionStorage.removeItem('ob_ilf_owner_sign');
  buzz(25);
  toast('Signatur bestätigt');
  finishIlfOwnerSign(signatureB64);
}

async function maybeHandleIlfOwnerSign() {
  stashIlfOwnerSignFromUrl();
  const pending = readIlfOwnerSignPending();
  if (!pending?.signId) return;
  ilfOwnerSignReturnUrl = pending.return;
  ilfOwnerSignId = pending.signId;
  goto('send');
  const banner = $('#pay-banner');
  const isHatch = String(pending.action || '') === 'egg.hatch';
  if (isHatch) {
    banner.innerHTML = `🐣 <strong>ILF Schlupf bestätigen</strong><br />
      <span class="muted small">Einmal Passkey: Signatur für den Schlupf. Die Kreatur wird an deine Orange-Bar-Wallet gebunden.</span>
      <label class="toggle-row" style="margin-top:12px">
        <span>Ich bestätige die Wallet-Bindung beim Schlupf.</span>
        <input type="checkbox" id="ilf-hatch-wallet-ack" />
      </label>
      <button id="btn-ilf-owner-sign-run" class="primary" style="margin-top:10px" disabled>
        Schlupf mit Passkey bestätigen
      </button>`;
    const ack = banner.querySelector('#ilf-hatch-wallet-ack');
    const btn = banner.querySelector('#btn-ilf-owner-sign-run');
    ack.addEventListener('change', () => {
      btn.disabled = !ack.checked;
    });
  } else {
    banner.innerHTML = `🥚 <strong>ILF Wallet-Signatur</strong><br />
      <span class="muted small">Owner-Bestätigung für Brutstation / Eier — bitte mit Passkey signieren.</span>
      <button id="btn-ilf-owner-sign-run" class="primary" style="margin-top:10px">Mit Passkey signieren</button>`;
  }
  show(banner, true);
  banner.querySelector('#btn-ilf-owner-sign-run').addEventListener('click', () => {
    if (isHatch) {
      const ack = banner.querySelector('#ilf-hatch-wallet-ack');
      if (!ack?.checked) {
        setMsg($('#send-msg'), 'Bitte Wallet-Bindung bestätigen.', true);
        return;
      }
      window.__ilfHatchWalletAck = true;
    }
    void runIlfOwnerSign().catch((err) => {
      setMsg($('#send-msg'), err.name === 'NotAllowedError' ? t('send.confirmCancelled') : err.message);
    });
  });
  if (!state.address) {
    setMsg($('#auth-msg'), 'Bitte anmelden, danach „Mit Passkey signieren“.', true);
  }
}

function finishIlfOwnerSign(signatureB64) {
  if (!ilfOwnerSignReturnUrl || !signatureB64) return;
  try {
    const url = new URL(ilfOwnerSignReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_owner_sign', ilfOwnerSignId || '');
    url.searchParams.set('ob_owner_signature', signatureB64);
    if (window.__ilfHatchWalletAck) {
      url.searchParams.set('ob_hatch_wallet_ack', '1');
      window.__ilfHatchWalletAck = false;
    }
    location.href = url.toString();
  } catch { /* ungültige return-URL ignorieren */ }
}

// ---------- Anmeldung für eine andere App (?app_login=1&api=…&return=…) ----------
// Gilt für jede freigegebene App (Life Forms, Mintly Lab, Event Bridge, …):
// Der Button nennt die App, aus der man kommt, und führt angemeldet dorthin
// zurück. Die internen Namen (ilf…) stammen aus der ersten Integration.
// Hier läuft der Life-Forms-Link; Apps mit api=https://host/api nutzen
// maybeShowAppLoginBanner() mit denselben Texten.
// Der Abschluss-Button darf nicht in #pane-send entstehen: das Pane ist beim
// Öffnen versteckt (display:none). iOS/WebKit liefert Taps auf so erzeugte
// Buttons danach oft nicht aus, und location.href nach einem await wird in
// der In-App-WebView ebenfalls verschluckt. Deshalb liegt das Banner oben
// (sichtbar) und die Rückkehr ist ein echter Link.
const ILF_SHOP_LINK_KEY = 'ob_ilf_shop_link';
let ilfShopRedirectPromise = null;
let ilfLinkEpoch = 0;
let ilfLinkStaleTimer = null;
// Der Server bestätigt die Anmeldung für 120 s. Danach lehnt die App sie ab,
// deshalb wird ein älterer Link nicht mehr benutzt, sondern neu geholt.
const APP_RETURN_LINK_TTL_MS = 90_000;

const KNOWN_APP_NAMES = {
  'mintlylab.com': 'Mintly Lab',
  'iotabridge.mintlylab.com': 'IOTA Event Bridge',
  'iotabridge.assistentenplanung.de': 'IOTA Event Bridge',
};

function appReturnName(pending) {
  try {
    if (new URL(pending.api).pathname.startsWith('/api/shop/orange-bar/link/')) return 'IOTA Life Forms';
    const host = new URL(pending.return).hostname.replace(/^www\./, '');
    return KNOWN_APP_NAMES[host] || host || 'App';
  } catch { return 'App'; }
}

function appReturnText(key, name = appReturnName(readIlfShopLinkPending())) {
  const pick = (de, es, en) => ({ de, es })[getLang()] || en;
  return {
    title: pick(`Anmeldung für ${name}`, `Iniciar sesión en ${name}`, `Sign in to ${name}`),
    hint: pick(
      'Nach der Passkey-Anmeldung geht es zurück zur App. Dort bist du angemeldet und kannst deine Wallet nutzen.',
      'Después de iniciar sesión con tu passkey vuelves a la app, con la sesión iniciada y tu cartera lista para usar.',
      'After signing in with your passkey you go back to the app, signed in and ready to use your wallet.',
    ),
    go: pick(`Zurück zu ${name}`, `Volver a ${name}`, `Back to ${name}`),
    dismiss: pick('Nicht jetzt', 'Ahora no', 'Not now'),
    signin: pick('Bitte zuerst mit deinem Passkey anmelden.', 'Primero inicia sesión con tu passkey.', 'Please sign in with your passkey first.'),
    busy: pick('Verbinde …', 'Conectando …', 'Connecting …'),
    ready: pick(`Angemeldet. Tippe auf „Zurück zu ${name}“.`, `Sesión iniciada. Toca “Volver a ${name}”.`, `Signed in. Tap “Back to ${name}”.`),
    timeout: pick('Zeitüberschreitung. Bitte noch einmal tippen.', 'Se ha agotado el tiempo. Toca de nuevo.', 'Timed out. Please tap again.'),
    failed: pick('Verbindung fehlgeschlagen.', 'La conexión ha fallado.', 'Connection failed.'),
    incomplete: pick('Anfrage unvollständig. Bitte in der App erneut starten.', 'Solicitud incompleta. Empieza de nuevo en la app.', 'Incomplete request. Please start again in the app.'),
  }[key];
}

function writeIlfShopLinkPending(data) {
  const raw = JSON.stringify(data);
  sessionStorage.setItem(ILF_SHOP_LINK_KEY, raw);
  try { localStorage.setItem(ILF_SHOP_LINK_KEY, raw); } catch { /* privater Modus */ }
}

function clearIlfShopLinkPending() {
  sessionStorage.removeItem(ILF_SHOP_LINK_KEY);
  try { localStorage.removeItem(ILF_SHOP_LINK_KEY); } catch { /* privater Modus */ }
  ilfShopRedirectPromise = null;
  clearTimeout(ilfLinkStaleTimer);
}

function isIlfShopLinkApi(apiUrl) {
  try {
    return /\/api\/shop\/orange-bar\/link\/[A-Za-z0-9_-]+$/.test(new URL(String(apiUrl)).pathname);
  } catch {
    return false;
  }
}

function dropStaleNonIlfShopLink() {
  const pending = readIlfShopLinkPending();
  if (pending?.api && !isIlfShopLinkApi(pending.api)) clearIlfShopLinkPending();
}

function stashAppLoginFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('app_login') !== '1') return;
  const apiUrl = params.get('api');
  const ret = params.get('return');
  if (!apiUrl || !ret) return;
  if (!isIlfShopLinkApi(apiUrl)) return;
  writeIlfShopLinkPending({ api: apiUrl, return: ret });
  params.delete('app_login');
  params.delete('api');
  params.delete('return');
  const qs = params.toString();
  window.history.replaceState({}, '', location.pathname + (qs ? `?${qs}` : '') + location.hash);
}

function readIlfShopLinkPending() {
  for (const store of [sessionStorage, localStorage]) {
    try {
      const parsed = JSON.parse(store.getItem(ILF_SHOP_LINK_KEY) || 'null');
      if (parsed?.api && parsed?.return) return parsed;
    } catch { /* ungültiger Speicher */ }
  }
  return null;
}

async function fetchIlfShopRedirect() {
  const pending = readIlfShopLinkPending();
  if (!pending?.api || !pending.return) {
    throw new Error(appReturnText('incomplete'));
  }
  if (!state.address) throw new Error(appReturnText('signin'));
  const result = await api(
    '/api/ilf/shop-link/complete',
    { api: pending.api, return: pending.return },
    'POST',
    AbortSignal.timeout(20000),
  );
  if (!result.redirect || !/^https?:\/\//i.test(result.redirect)) {
    throw new Error('Keine Rückkehr-URL vom Server.');
  }
  return result.redirect;
}

function loadIlfShopRedirect() {
  if (!ilfShopRedirectPromise) {
    ilfShopRedirectPromise = fetchIlfShopRedirect().catch((err) => {
      ilfShopRedirectPromise = null;
      throw err;
    });
  }
  return ilfShopRedirectPromise;
}

function ensureIlfLinkBanner() {
  let banner = $('#ilf-link-banner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'ilf-link-banner';
    banner.className = 'pay-banner hidden';
    const main = $('#app') || document.body;
    main.insertBefore(banner, main.firstChild);
  }
  if (!$('#ilf-link-style')) {
    const style = document.createElement('style');
    style.id = 'ilf-link-style';
    style.textContent = '#ilf-link-banner{position:relative;z-index:5;margin-top:8px}a.ilf-link-go{display:block;width:100%;box-sizing:border-box;text-align:center;text-decoration:none;margin-top:10px;padding:16px;border-radius:14px;font-weight:700;font-size:1.05rem;color:#1a1005;background:linear-gradient(100deg,#ff7a00,#ffa347);box-shadow:0 6px 24px rgba(255,122,0,.35);touch-action:manipulation}';
    document.head.appendChild(style);
  }
  return banner;
}

function renderIlfLinkBanner() {
  const banner = ensureIlfLinkBanner();
  show(banner, true);
  banner.innerHTML = `🔐 <strong id="ilf-link-title"></strong><br />
    <span id="ilf-link-hint" class="muted small"></span>
    <p id="ilf-link-msg" class="msg" role="status"></p>
    <button type="button" id="btn-ilf-shop-link" class="primary"></button>
    <button type="button" id="btn-ilf-shop-dismiss" class="secondary"></button>`;
  // Der App-Name kommt aus der URL: nur als Text einsetzen, nie als HTML.
  banner.querySelector('#ilf-link-title').textContent = appReturnText('title');
  banner.querySelector('#ilf-link-hint').textContent = appReturnText('hint');
  const btn = banner.querySelector('#btn-ilf-shop-link');
  btn.textContent = appReturnText('go');
  btn.addEventListener('click', () => { void onIlfShopLinkClick(); });
  const dismiss = banner.querySelector('#btn-ilf-shop-dismiss');
  dismiss.textContent = appReturnText('dismiss');
  dismiss.addEventListener('click', () => {
    ilfLinkEpoch += 1;
    clearIlfShopLinkPending();
    show(banner, false);
  });
}

function presentIlfReturnLink(url) {
  const btn = $('#btn-ilf-shop-link');
  if (!btn) return;
  const link = document.createElement('a');
  link.id = 'ilf-link-go';
  link.className = 'ilf-link-go';
  link.target = '_top';
  link.textContent = appReturnText('go');
  link.href = url;
  btn.replaceWith(link);

  const createdAt = Date.now();
  const expire = () => {
    if (!link.isConnected) return;
    ilfShopRedirectPromise = null;
    renderIlfLinkBanner();
  };
  clearTimeout(ilfLinkStaleTimer);
  ilfLinkStaleTimer = setTimeout(expire, APP_RETURN_LINK_TTL_MS);
  link.addEventListener('click', (event) => {
    // Timer laufen im Hintergrund-Tab verspätet, daher hier noch einmal prüfen.
    if (Date.now() - createdAt >= APP_RETURN_LINK_TTL_MS) {
      event.preventDefault();
      expire();
      void onIlfShopLinkClick();
      return;
    }
    clearIlfShopLinkPending();
  });
  setMsg($('#ilf-link-msg'), appReturnText('ready'), true);
}

function ilfLinkErrorText(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return appReturnText('timeout');
  if (err?.name === 'NotAllowedError') return t('common.cancelled');
  return err?.message || appReturnText('failed');
}

/** Holt den Rückkehr-Link und zeigt ihn an; null bei Fehler oder Abbruch. */
async function prepareIlfReturnLink() {
  const btn = $('#btn-ilf-shop-link');
  if (btn) btn.textContent = appReturnText('busy');
  const epoch = ilfLinkEpoch;
  try {
    const url = await loadIlfShopRedirect();
    if (epoch !== ilfLinkEpoch) return null;
    presentIlfReturnLink(url);
    return url;
  } catch (err) {
    if (epoch !== ilfLinkEpoch) return null;
    if (btn) btn.textContent = appReturnText('go');
    setMsg($('#ilf-link-msg'), ilfLinkErrorText(err));
    return null;
  }
}

async function onIlfShopLinkClick() {
  if (!state.address) {
    setMsg($('#ilf-link-msg'), appReturnText('signin'));
    toast(appReturnText('signin'));
    return;
  }
  buzz(12);
  const url = await prepareIlfReturnLink();
  if (!url) return;
  clearIlfShopLinkPending();
  window.location.assign(url);
}

async function maybeHandleIlfShopLink() {
  dropStaleNonIlfShopLink();
  stashAppLoginFromUrl();
  const pending = readIlfShopLinkPending();
  if (!pending?.api) {
    $('#ilf-link-banner')?.classList.add('hidden');
    return;
  }
  renderIlfLinkBanner();
  if (!state.address) {
    setMsg($('#ilf-link-msg'), appReturnText('signin'), true);
    return;
  }
  await prepareIlfReturnLink();
}

// ---------- ILF Marktplatz (?ilf_market=…) ----------
async function maybeHandleIlfMarket() {
  const q = new URLSearchParams(location.search);
  if (q.get('ilf_market')) {
    sessionStorage.setItem('ob_ilf_market', JSON.stringify({
      stage: q.get('ilf_market'), engine: q.get('engine'), return: q.get('return'),
    }));
  }
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem('ob_ilf_market') || 'null'); } catch { return; }
  if (!pending?.stage || !state.address) return;
  goto('send');
  const banner = $('#pay-banner');
  banner.replaceChildren();
  show(banner, true);
  const text = document.createElement('p');
  text.textContent = 'Marktplatz-Anfrage wird geprüft…';
  banner.append(text);
  let payload;
  try { payload = await api('/api/ilf/market/payload', pending); }
  catch (e) { text.textContent = e.message; return; }
  const labels = {
    list: 'NFT zum Verkauf im Vertrag hinterlegen',
    buy: 'NFT kaufen — Zahlung und Übergabe gemeinsam',
    cancel: 'Angebot zurückziehen — NFT zurückerhalten',
  };
  text.textContent = `${labels[payload.action] || payload.action} (${payload.chain}). NFT: ${payload.nft_id}. Festpreis: ${Number(payload.price_nanos) / 1e9} IOTA.`;
  const button = document.createElement('button');
  button.className = 'primary';
  button.textContent = 'Mit Passkey bestätigen';
  banner.append(button);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      let result;
      if (state.selfCustody) {
        const { keys } = await api('/api/wallet/custody');
        const out = await getPrfOutput(keys.map((k) => k.credential_id));
        if (!out) throw new Error(t('sc.noprf'));
        const row = keys.find((k) => k.credential_id === out.credentialId);
        if (!row) throw new Error(t('sc.nokey'));
        const seed = await unwrapSeed(row.wrapped, out.prf);
        let signatureB64;
        try { signatureB64 = await signIotaTransactionBytes(b64ToU8(payload.tx_bytes_b64), seed); }
        finally { seed.fill(0); }
        result = await api('/api/wallet/tx/submit', {
          txBytesB64: payload.tx_bytes_b64, signatureB64,
          marketStage: pending.stage, engine: pending.engine,
        });
      } else {
        result = await confirmAndSend({ kind: 'marketplace', engine: pending.engine, stage: pending.stage }, $('#send-msg'));
      }
      if (result.status !== 'success' && !result.digest) throw new Error('Transaktion nicht erfolgreich.');
      const digest = result.digest;
      if (!digest) throw new Error('Transaktion nicht erfolgreich.');
      const url = new URL(pending.return);
      if (url.origin !== new URL(pending.engine).origin) throw new Error('Ungültiges Rückkehrziel.');
      url.searchParams.set('ob_market', pending.stage);
      url.searchParams.set('ob_market_digest', digest);
      sessionStorage.removeItem('ob_ilf_market');
      location.href = url.toString();
    } catch (e) {
      setMsg($('#send-msg'), e.message);
      button.disabled = false;
    }
  });
}


// ---------- Externe App-Anmeldung (?app_login=1&api=…&return=…) ----------
let appLoginCfg = null;

function readAppLoginFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('app_login') !== '1') return null;
  const apiParam = params.get('api');
  const retParam = params.get('return');
  if (apiParam && retParam && isIlfShopLinkApi(apiParam)) return null;
  const cfg = {
    return: retParam,
    api: apiParam,
    mode: params.get('mode') === 'payout' ? 'payout' : 'login',
    project: params.get('project'),
    state: params.get('state'),
  };
  if (!cfg.return || !(cfg.api || cfg.project)) return null;
  sessionStorage.setItem('ob_app_login', JSON.stringify(cfg));
  sessionStorage.setItem(NFT_EMBED_KEY, '1');
  history.replaceState({}, '', location.pathname);
  return cfg;
}

function loadAppLoginCfg() {
  if (appLoginCfg) return appLoginCfg;
  try {
    const raw = sessionStorage.getItem('ob_app_login');
    if (!raw) return null;
    appLoginCfg = JSON.parse(raw);
    return appLoginCfg;
  } catch {
    return null;
  }
}

function clearAppLoginCfg() {
  appLoginCfg = null;
  sessionStorage.removeItem('ob_app_login');
  setAppLoginFocusMode(false);
}

// mintly_app_login_focus_v4: Guthaben und Aktivität sind während der App-Anmeldung verdeckt.
function setAppLoginFocusMode(active) {
  const home = $('#pane-home');
  const banner = $('#app-login-banner');
  if (home) {
    home.querySelectorAll('.balance-hero, .quick-row, .card.glass').forEach((el) => {
      el.classList.toggle('hidden', !!active);
    });
    home.classList.toggle('app-login-focus', !!active);
  }
  if (!banner) return;
  if (active) {
    if (banner.parentElement !== document.body) {
      banner.__obHomeParent = banner.parentElement;
      banner.__obHomeNext = banner.nextSibling;
      document.body.appendChild(banner);
    }
    banner.classList.remove('hidden');
    banner.style.position = 'fixed';
    banner.style.left = '0';
    banner.style.right = '0';
    banner.style.top = 'max(52px, env(safe-area-inset-top))';
    banner.style.bottom = 'calc(var(--nav-h, 64px) + env(safe-area-inset-bottom, 0px))';
    banner.style.zIndex = '9000';
    banner.style.overflow = 'auto';
    banner.style.webkitOverflowScrolling = 'touch';
    banner.style.margin = '0';
    banner.style.maxWidth = 'none';
    banner.style.width = '100%';
    banner.style.boxSizing = 'border-box';
    banner.style.borderRadius = '0';
    banner.style.border = 'none';
    banner.style.background = 'var(--bg)';
    banner.style.padding = '20px 16px 28px';
    banner.style.color = 'var(--text)';
  } else {
    banner.style.cssText = '';
    if (banner.__obHomeParent) {
      banner.__obHomeParent.insertBefore(banner, banner.__obHomeNext || null);
      banner.__obHomeParent = null;
      banner.__obHomeNext = null;
    }
  }
}

function appLoginPrivacyHtml(mode) {
  const keys = mode === 'payout'
    ? ['app.loginprivacypayout']
    : ['app.loginprivacyWhat', 'app.loginprivacyWhere', 'app.loginprivacyServer', 'app.loginprivacyProviders'];
  return keys
    .map((k) => `<p class="muted small" style="margin:0.5rem 0 0;line-height:1.45">${t(k)}</p>`)
    .join('');
}

/**
 * Fremdes Spiel mit eigenem Projekt. Der Projektname ist frei wählbar, darum steht die
 * geprüfte Adresse groß im Titel, und der Passkey startet erst nach einem Tipp.
 */
async function showProjectLogin(cfg, banner) {
  const close = () => {
    clearAppLoginCfg();
    show(banner, false);
  };
  let info = null;
  let error = '';
  try {
    info = await api(`/api/app-login/info?${new URLSearchParams({
      project: cfg.project, return: cfg.return, state: cfg.state || '',
    })}`);
  } catch (err) { error = err.message; }
  if (loadAppLoginCfg() !== cfg) return;

  banner.innerHTML = `🔐 <strong>${escHtml(info ? appReturnText('title', info.host) : t('app.login'))}</strong>
    ${info ? `<p class="small" style="margin:0.5rem 0 0">${t('app.projectName')}: <strong>${escHtml(info.name)}</strong></p>
    <p class="muted small" style="margin:0.5rem 0 0;line-height:1.45">${t('app.projectPrivacy')}</p>
    <p class="muted small" style="margin:0.5rem 0 0;line-height:1.45">${t('app.projectCheck')}</p>` : ''}
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      ${info ? `<button id="btn-app-login" class="primary">${escHtml(appReturnText('go', info.host))}</button>` : ''}
      <button id="btn-app-login-cancel" class="secondary">${t('pay.reject')}</button>
    </div>
    <p id="app-login-msg" class="msg" role="status"></p>`;
  if (error) setMsg($('#app-login-msg'), error);
  show(banner, true);
  setAppLoginFocusMode(true);
  $('#btn-app-login-cancel').addEventListener('click', () => {
    close();
    if (info) location.href = info.cancelUrl; // vom Server geprüft
  });
  $('#btn-app-login')?.addEventListener('click', () => void confirmAppLogin());
}

function maybeShowAppLoginBanner() {
  const cfg = loadAppLoginCfg();
  const banner = $('#app-login-banner');
  if (!cfg || !banner) return;
  if (cfg.project) {
    void showProjectLogin(cfg, banner);
    return;
  }

  const name = appReturnName(cfg);
  const title = cfg.mode === 'payout'
    ? `${t('app.payout')} · ${name}`
    : appReturnText('title', name);

  banner.innerHTML = `🔐 <strong>${escHtml(title)}</strong>
    ${appLoginPrivacyHtml(cfg.mode)}
    <p class="muted small" style="margin:0.65rem 0 0;line-height:1.4">${t('app.loginhint')}</p>
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
      <button id="btn-app-login" class="primary">${escHtml(appReturnText('go', name))}</button>
      <button id="btn-app-login-cancel" class="secondary">${t('pay.reject')}</button>
    </div>
    <p id="app-login-msg" class="msg" role="status"></p>`;
  show(banner, true);
  setAppLoginFocusMode(true);
  $('#ilf-link-banner')?.classList.add('hidden');
  banner.querySelector('#btn-app-login-cancel').addEventListener('click', () => {
    clearAppLoginCfg();
    show(banner, false);
  });
  banner.querySelector('#btn-app-login').addEventListener('click', () => void confirmAppLogin());
  if (cfg.mode !== 'payout') void confirmAppLogin(true);
}

function isAppLoginPasskeyGestureError(err) {
  const name = err && err.name;
  const text = String((err && err.message) || err || '');
  return name === 'NotAllowedError' || name === 'AbortError' ||
    /not allowed|notallowed|gesture|user activation|the operation is insecure/i.test(text);
}

async function confirmAppLogin(fromAuto) {
  const cfg = loadAppLoginCfg();
  const msg = $('#app-login-msg');
  const btn = $('#btn-app-login');
  if (!cfg || btn?.disabled) return;
  if (btn) btn.disabled = true;
  setMsg(msg, t('app.loginbusy'), true);
  try {
    const prep = await api('/api/auth/external/login/prepare', {
      appApiBase: cfg.api,
      appReturnUrl: cfg.return,
      mode: cfg.mode,
      projectId: cfg.project || undefined,
      state: cfg.state || undefined,
    });
    const assertion = await getPasskeyAssertion(prep.options);
    const done = await api('/api/auth/external/login/confirm', {
      challengeId: prep.challengeId,
      response: assertion,
    });
    // Abgebrochen, während der Passkey-Dialog offen war.
    if (loadAppLoginCfg() !== cfg) return;
    clearAppLoginCfg();
    show($('#app-login-banner'), false);
    if (done.redirect) {
      toast(cfg.mode === 'payout' ? t('app.payoutok') : t('app.loginok'));
      setTimeout(() => { location.href = done.redirect; }, 400);
      return;
    }
    setMsg(msg, t('app.noRedirect'), false);
  } catch (err) {
    if (btn) btn.disabled = false;
    // Safari verlangt oft einen Tipp für den Passkey: Button anbieten statt Fehler.
    if (fromAuto && isAppLoginPasskeyGestureError(err)) {
      setMsg(msg, t('app.loginhint'), true);
      return;
    }
    setMsg(msg, err.message);
  }
}

// ================= Identity (Phase 1–2, siehe docs/IDENTITY_ARCHITECTURE.md) =====
//
// HINWEIS: Läuft mit did:key + einem klar markierten Demo-Aussteller
// (Selbstauskunft-Geburtsdatum → nur die Alters-Flags werden gespeichert).
// On-Chain-DIDs, SD-JWT/BBS+ und echte eID-/KYC-Aussteller sind (in
// Entwicklung) und werden implementiert, sobald das IOTA-Identity-Framework
// für Rebased bzw. die Aussteller veröffentlicht sind. Demo-Nachweise werden
// serverseitig auf Mainnet-Projekten abgelehnt.

// ---------- Einstellungen: eigener Vault ----------
let lastIotaDid = null;

function renderIotaIdentityPanel(me, iotaMe) {
  const meta = $('#id-iota-meta');
  const btnCreate = $('#btn-id-create-iota');
  const btnCopy = $('#btn-id-copy-did');
  const btnResolve = $('#btn-id-resolve');
  if (!meta) return;
  lastIotaDid = iotaMe?.did || me.iotaDid || null;
  const network = iotaMe?.network || state.network || 'testnet';
  const rows = [
    [t('id.network'), network],
    [t('id.didKey'), me.did || '—'],
    [t('id.didIota'), lastIotaDid || '—'],
    [t('id.status'), iotaMe?.status || me.iotaDidStatus || (lastIotaDid ? 'active' : '—')],
  ];
  meta.innerHTML = rows.map(([k, v]) => `<dt>${escHtml(k)}</dt><dd class="wrap">${escHtml(String(v))}</dd>`).join('');
  const hasIota = !!lastIotaDid;
  show(btnCopy, hasIota);
  show(btnResolve, hasIota);
  show(btnCreate, !hasIota);
  if (btnCreate) {
    btnCreate.disabled = needsCustodyMigration() || (!usesSelfCustodySigning() && !state.custodialMode);
    btnCreate.title = btnCreate.disabled ? t('id.iotaNeedSc') : '';
  }
  const docEl = $('#id-iota-doc');
  if (docEl && docEl.classList.contains('hidden')) docEl.textContent = '';
}

async function loadIdentity() {
  const box = $('#id-list');
  try {
    const [me, iotaMe] = await Promise.all([
      api('/api/identity/me'),
      api('/api/identity/iota/me').catch(() => null),
    ]);
    renderIotaIdentityPanel(me, iotaMe);
    show($('#id-agecheck'), !!me.ageCheck);
    void refreshOid4vciUi();
    void refreshOid4vpUi(me.credentials);
    box.innerHTML = '';
    if (!me.credentials.length) {
      box.innerHTML = `<p class="muted small">${t('id.none')}</p>`;
    }
    for (const c of me.credentials) {
      const div = document.createElement('div');
      div.className = 'cred-item';
      const exp = c.expiresAt ? new Date(c.expiresAt * 1000).toLocaleDateString(getLang()) : '—';
      div.innerHTML = `
        <div class="cred-ico">${c.demo ? '🧪' : '🪪'}</div>
        <div class="cred-main">
          <div class="cred-label"></div>
          <div class="muted small"></div>
        </div>
        <button class="cred-del ghost small" title="${t('cred.remove')}">✕</button>`;
      const src = c.format === 'oid4vci-jwt-vc' ? ` · ${t('id.oid4Badge')}` : '';
      div.querySelector('.cred-label').textContent = c.type + (c.demo ? ` (${t('id.demoBadge')})` : '') + src;
      div.querySelector('.muted').textContent = `${c.issuerDid.slice(0, 24)}… · ${t('id.until')} ${exp}`;
      div.querySelector('.cred-del').addEventListener('click', async () => {
        try { await api(`/api/identity/credentials/${encodeURIComponent(c.id)}`, undefined, 'DELETE'); loadIdentity(); }
        catch (err) { setMsg($('#id-msg'), err.message); }
      });
      box.appendChild(div);
    }
  } catch (err) {
    box.innerHTML = `<p class="warn small">${escHtml(err.message)}</p>`;
  }
}

let oid4vciStatus = null;

async function refreshOid4vciUi() {
  const panel = $('#id-oid4-panel');
  const details = $('#id-advanced-details');
  try {
    oid4vciStatus = await api('/api/identity/oid4vci/status');
    const on = !!oid4vciStatus?.configured;
    show(panel, on);
    show($('#btn-id-oid4-dev-offer'), !!oid4vciStatus?.devOffers);
    show($('#id-oid4-dev-hint'), !!oid4vciStatus?.devOffers);
    if (on && details) details.open = true;
  } catch {
    show(panel, false);
    show($('#id-oid4-dev-hint'), false);
  }
}

let oid4vpStatus = null;

async function refreshOid4vpUi(vaultCredentials = []) {
  const panel = $('#id-oid4vp-panel');
  const sel = $('#id-oid4vp-cred');
  try {
    oid4vpStatus = await api('/api/identity/oid4vp/status');
    const on = !!oid4vpStatus?.configured;
    show(panel, on);
    show($('#btn-id-oid4vp-dev-session'), !!oid4vpStatus?.devSessions);
    show($('#id-oid4vp-dev-hint'), !!oid4vpStatus?.devSessions);
    if (on) {
      const det = $('#id-advanced-details');
      if (det) det.open = true;
    }
    if (sel) {
      const presentable = vaultCredentials.filter((c) => ['oid4vci-jwt-vc', 'jwt-vc'].includes(c.format));
      sel.innerHTML = presentable.length
        ? presentable.map((c) => `<option value="${c.id}">${escHtml(c.type)} (${escHtml(c.id.slice(0, 8))}…)</option>`).join('')
        : `<option value="">${t('id.oid4vpNoCred')}</option>`;
    }
  } catch {
    show(panel, false);
  }
}

async function presentOid4vpCredential(msgEl) {
  setMsg(msgEl, '');
  const input = $('#id-oid4vp-request')?.value?.trim();
  if (!input) return setMsg(msgEl, t('id.oid4vpNeedRequest'));
  const credentialId = $('#id-oid4vp-cred')?.value;
  if (!credentialId) return setMsg(msgEl, t('id.oid4vpNoCred'));
  if (!usesSelfCustodySigning()) return setMsg(msgEl, t('id.oid4NeedSc'));
  try {
    setMsg(msgEl, t('id.checking'), true);
    const parsed = await api('/api/identity/oid4vp/parse', { input });
    const match = chosenOid4vpMatch(parsed.matches, credentialId);
    if (!match) throw new Error(t(parsed.matches?.length ? 'id.oid4vpChosenNoMatch' : 'id.oid4vpNoMatch'));
    const dcqlMatchId = match.dcqlId || 'cred1';
    setMsg(msgEl, t('pay.check'), true);
    const { challengeId, options } = await api('/api/identity/oid4vp/present/options', {
      input, credentialId: match.id, dcqlMatchId,
    });
    const response = await getPasskeyAssertion(options);
    const pack = await api('/api/identity/oid4vp/present/confirm', { challengeId, response });
    const me = await api('/api/identity/me');
    if (!me.did) throw new Error(t('id.oid4NoDid'));
    const { keys } = await api('/api/wallet/custody');
    const out = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!out) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === out.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    const seed = await unwrapSeed(row.wrapped, out.prf);
    const vpJwt = await signOid4vpJwt({
      holderDid: me.did,
      audience: pack.audience,
      nonce: pack.nonce,
      verifiableCredentials: [pack.vcJwt],
      secretSeed: seed,
    });
    seed.fill(0);
    const vpToken = { [pack.dcqlMatchId]: [vpJwt] };
    const sub = await api('/api/identity/oid4vp/submit', {
      responseUri: pack.target.responseUri,
      vpToken,
      state: pack.target.state,
      sessionId: pack.target.sessionId,
      ...(verifyRequestId ? { linkVerifyRequestId: verifyRequestId, credentialId: match.id } : {}),
    });
    if (sub.entitlement && verifyRequestId) notifyVerifyGame('verified');
    let doneMsg = t('id.oid4vpSent');
    if (sub.verifierSucceeded) doneMsg = t('id.oid4vpAccepted');
    else if (sub.session?.status) doneMsg = `${t('id.oid4vpSentMaybe')} (${sub.session.status})`;
    setMsg(msgEl, `✅ ${doneMsg}`, true);
    toast(sub.verifierSucceeded ? t('id.oid4vpAccepted') : t('id.oid4vpSent'));
  } catch (err) {
    setMsg(msgEl, err.message);
  }
}

async function createOid4vpDevSession() {
  const msgEl = $('#id-msg');
  setMsg(msgEl, '');
  try {
    const r = await api('/api/identity/oid4vp/dev/session', {});
    const ta = $('#id-oid4vp-request');
    if (ta && r.authorizationRequestUrl) ta.value = r.authorizationRequestUrl;
    setMsg(msgEl, t('id.oid4vpDevReady'), true);
    show($('#id-oid4vp-panel'), true);
  } catch (err) {
    setMsg(msgEl, err.message);
  }
}

async function receiveOid4vciCredential(msgEl) {
  setMsg(msgEl, '');
  const input = $('#id-oid4-offer')?.value?.trim();
  if (!input) return setMsg(msgEl, t('id.oid4NeedOffer'));
  const txCode = $('#id-oid4-tx')?.value?.trim() || undefined;
  if (!usesSelfCustodySigning()) return setMsg(msgEl, t('id.oid4NeedSc'));
  try {
    setMsg(msgEl, t('id.checking'), true);
    const parsed = await api('/api/identity/oid4vci/parse', { input, txCode });
    show($('#id-oid4-tx-wrap'), !!parsed.txCodeRequired);
    const { token, credentialIssuer, configurationIds } = await api('/api/identity/oid4vci/token', { input, txCode });
    const accessToken = token.access_token;
    if (!accessToken) throw new Error('Kein access_token von walt.id.');
    let cNonce = token.c_nonce;
    if (!cNonce) {
      const n = await api('/api/identity/oid4vci/nonce', { credentialIssuer, accessToken });
      cNonce = n.c_nonce;
    }
    const me = await api('/api/identity/me');
    if (!me.did) throw new Error(t('id.oid4NoDid'));
    setMsg(msgEl, t('pay.check'), true);
    const { keys } = await api('/api/wallet/custody');
    const out = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!out) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === out.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    const seed = await unwrapSeed(row.wrapped, out.prf);
    const configurationId = configurationIds[0];
    const proofJwt = await signOid4vciProofJwt({
      holderDid: me.did,
      audience: credentialIssuer,
      nonce: cNonce,
      secretSeed: seed,
    });
    seed.fill(0);
    const { credentials } = await api('/api/identity/oid4vci/credential', {
      credentialIssuer, accessToken, configurationId, proofJwt,
    });
    const stored = [];
    for (const jwt of credentials) {
      const r = await api('/api/identity/oid4vci/store', { jwt });
      stored.push(r.credential);
    }
    setMsg(msgEl, `✅ ${t('id.oid4Received')} (${stored.length})`, true);
    toast(t('id.oid4Received'));
    $('#id-oid4-offer').value = '';
    loadIdentity();
  } catch (err) {
    if (err.code === 'tx-code-required') show($('#id-oid4-tx-wrap'), true);
    setMsg(msgEl, err.message);
  }
}

async function createOid4vciDevOffer() {
  const msgEl = $('#id-msg');
  setMsg(msgEl, '');
  try {
    const r = await api('/api/identity/oid4vci/dev/offer', {});
    const text = r.offerUri || JSON.stringify(r.offer, null, 2);
    const ta = $('#id-oid4-offer');
    if (ta) ta.value = text;
    setMsg(msgEl, t('id.oid4DevReady'), true);
    show($('#id-oid4-panel'), true);
  } catch (err) {
    setMsg(msgEl, err.message);
  }
}

async function createIotaDid(msgEl) {
  setMsg(msgEl, '');
  if (needsCustodyMigration()) return setMsg(msgEl, t('sc.migrate'));
  if (!usesSelfCustodySigning()) return setMsg(msgEl, t('id.iotaNeedSc'));
  try {
    setMsg(msgEl, t('sc.building'), true);
    const { txBytesB64 } = await api('/api/identity/iota/create/prepare', {});
    const { keys } = await api('/api/wallet/custody');
    setMsg(msgEl, t('pay.check'), true);
    const out = await getPrfOutput(keys.map((k) => k.credential_id));
    if (!out) throw new Error(t('sc.noprf'));
    const row = keys.find((k) => k.credential_id === out.credentialId);
    if (!row) throw new Error(t('sc.nokey'));
    const seed = await unwrapSeed(row.wrapped, out.prf);
    const signatureB64 = await signIotaTransactionBytes(b64ToU8(txBytesB64), seed);
    seed.fill(0);
    setMsg(msgEl, t('sc.submitting'), true);
    const result = await api('/api/identity/iota/create/submit', { txBytesB64, signatureB64 });
    setMsg(msgEl, `✅ ${t('id.iotaCreated')}: ${short(result.did)}`, true);
    toast(t('id.iotaCreated'));
    buzz(20);
    loadIdentity();
  } catch (err) {
    if (err.code === 'insufficient-gas' || /GasIssue|genug|enough coins/i.test(err.message || '')) {
      setMsg(msgEl, t('id.iotaGas'));
    } else {
      setMsg(msgEl, err.message);
    }
  }
}

async function toggleIotaDidDocument() {
  const pre = $('#id-iota-doc');
  const btn = $('#btn-id-resolve');
  if (!pre || !lastIotaDid) return;
  if (!pre.classList.contains('hidden')) {
    show(pre, false);
    if (btn) btn.textContent = t('id.showDoc');
    return;
  }
  try {
    pre.textContent = t('id.checking');
    show(pre, true);
    const res = await api(`/api/identity/iota/resolve?did=${encodeURIComponent(lastIotaDid)}`);
    pre.textContent = JSON.stringify(res.document, null, 2);
    if (btn) btn.textContent = t('id.hideDoc');
  } catch (err) {
    pre.textContent = err.message;
  }
}

async function issueDemoCredential(birthdateInputId, msgEl, onDone) {
  setMsg(msgEl, '');
  const birthdate = $(birthdateInputId).value;
  if (!birthdate) return setMsg(msgEl, t('id.needBirthdate'));
  try {
    await api('/api/identity/demo-issue', { birthdate });
    setMsg(msgEl, '✅ ' + t('id.issued'), true);
    toast(t('id.issued'));
    buzz(15);
    onDone?.();
  } catch (err) {
    setMsg(msgEl, err.message);
  }
}

/** Welcher Vault-Typ zu einer Verify-Policy passt (age18 → AgeCredential, cred:X → X). */
function credentialTypeForVerifyPolicy(policyId) {
  if (policyId === 'age16' || policyId === 'age18') return 'AgeCredential';
  if (typeof policyId === 'string' && policyId.startsWith('cred:')) return policyId.slice(5);
  return null;
}

/** Passender gültiger Nachweis – geprüfte vor Demo-Nachweisen, sonst der neueste. */
function bestCredential(credentials, type) {
  let valid = credentials.filter((c) => c.type === type && (!c.expiresAt || c.expiresAt > Date.now() / 1000));
  // Bei mehreren Ausstellern (z. B. zwei Vereinen) den nehmen, den das Projekt akzeptiert.
  if (valid.some((c) => c.accepted)) valid = valid.filter((c) => c.accepted);
  return valid.find((c) => !c.demo) || valid[0] || null;
}

// ---------- Altersprüfung mit Ausweis (Prüfdienst, gleiche Registerkarte) ----------
const AGE_CHECK_KEY = 'ob_agecheck_return';
const AGE_CHECK_TOKEN = 'ob_agecheck_token';
const AGE_CHECK_OVER = /^agecheck-(foreign|unknown|closed)$/; // Einmal-Code ist wertlos
let ageCheckReturned = false;

async function startAgeCheck(msgEl) {
  setMsg(msgEl, t('id.checking'), true);
  try {
    // Gescannt, aber noch nicht bestätigt (Passkey abgebrochen): weitermachen statt neu bezahlen.
    const token = sessionStorage.getItem(AGE_CHECK_TOKEN);
    if (token) {
      const { status } = await api('/api/identity/age-check/refresh', { token }).catch((err) => {
        if (!AGE_CHECK_OVER.test(err.code)) throw err;
        return { status: 'pending' };
      });
      if (status !== 'pending') { ageCheckReturned = true; return void finishAgeCheckReturn(); }
      sessionStorage.removeItem(AGE_CHECK_TOKEN);
    }
    const { url } = await api('/api/identity/age-check/start', { basePath: obUrl('/').replace(/\/$/, '') });
    if (!url) { ageCheckReturned = true; return void finishAgeCheckReturn(); } // schon fertig oder in Prüfung
    // Laufende Verifizierungsanfrage (?verify=…&return=…) nach der Rückkehr fortsetzen.
    sessionStorage.setItem(AGE_CHECK_KEY, location.search);
    location.href = url;
  } catch (err) { setMsg(msgEl, err.message); }
}

/** Ganz am Anfang: Einmal-Code übernehmen und ?agecheck=… durch die ursprüngliche Adresse ersetzen. */
function takeAgeCheckReturn() {
  const token = new URLSearchParams(location.search).get('agecheck');
  if (token) {
    // Übersteht auch eine Anmeldung: Wer am PC beginnt und am Handy scannt, ist dort evtl. abgemeldet.
    sessionStorage.setItem(AGE_CHECK_TOKEN, token);
    const search = sessionStorage.getItem(AGE_CHECK_KEY) || '';
    sessionStorage.removeItem(AGE_CHECK_KEY);
    history.replaceState(null, '', location.pathname + search);
  }
  if (sessionStorage.getItem(AGE_CHECK_TOKEN)) ageCheckReturned = true;
}

/** Nachfragen und per Passkey bestätigen, dass die Prüfung zu diesem Konto gehört. */
async function confirmAgeCheck(token) {
  const sheet = $('#sheet-agecheck');
  $('#agecheck-confirm-text').textContent = t('id.ageCheckConfirm').replace('{name}', state.user?.username || '');
  show(sheet, true);
  const yes = await new Promise((resolve) => {
    $('#btn-agecheck-yes').onclick = () => resolve(true);
    $('#btn-agecheck-no').onclick = () => resolve(false);
  });
  show(sheet, false);
  if (!yes) return 'unconfirmed';
  const { challengeId, options } = await api('/api/identity/age-check/confirm/options', { token });
  const response = await getPasskeyAssertion(options);
  return (await api('/api/identity/age-check/confirm', { challengeId, response })).status;
}

/** Ergebnis beim eigenen Server abholen (der fragt den Prüfdienst). */
async function finishAgeCheckReturn() {
  if (!ageCheckReturned) return;
  ageCheckReturned = false;
  const token = sessionStorage.getItem(AGE_CHECK_TOKEN) || undefined;
  const verifying = !!verifyRequestId;
  const msgEl = verifying ? $('#verify-msg') : $('#id-msg');
  if (!verifying) goto('settings');
  setMsg(msgEl, t('id.ageCheckWait'), true);
  try {
    let status = 'pending';
    for (let i = 0; i < 15 && status === 'pending'; i++) {
      if (i) await new Promise((r) => setTimeout(r, 3000));
      ({ status } = await api('/api/identity/age-check/refresh', { token }));
    }
    if (status === 'confirm') status = await confirmAgeCheck(token);
    if (status !== 'pending') sessionStorage.removeItem(AGE_CHECK_TOKEN);
    const ok = status === 'issued';
    if (verifying) await refreshVerifyPane(); else await loadIdentity();
    setMsg(msgEl, (ok ? '✅ ' : '') + t({
      issued: 'id.ageCheckDone', declined: 'id.ageCheckDeclined', underage: 'id.ageCheckUnderage',
      review: 'id.ageCheckReview', pending: 'id.ageCheckOpen',
      unconfirmed: 'id.ageCheckUnconfirmed', foreign: 'id.ageCheckForeign',
    }[status] || 'id.ageCheckExpired'), ok);
  } catch (err) {
    // Passkey abgebrochen: Code behalten, der nächste Versuch fragt erneut.
    const cancelled = err.name === 'NotAllowedError';
    if (AGE_CHECK_OVER.test(err.code)) sessionStorage.removeItem(AGE_CHECK_TOKEN);
    setMsg(msgEl, cancelled ? t('id.ageCheckRetry')
      : err.code === 'agecheck-foreign' ? t('id.ageCheckForeign') : err.message);
  }
}

function isAgeVerifyPolicy(policyId) {
  return policyId === 'age16' || policyId === 'age18';
}

/** Anzeigename für Credential-Typen (OpenBadgeCredential → Open Badge). */
function humanCredentialTypeName(type) {
  if (!type || typeof type !== 'string') return String(type ?? '');
  const core = type.replace(/Credential$/i, '').trim() || type;
  return core.replace(/([a-z\d])([A-Z])/g, '$1 $2');
}

/** Lesbare Policy für Verify-Banner & Meldungen (statt age18 / cred:Foo). */
function formatVerifyPolicyLabel(policyId) {
  if (!policyId) return '—';
  if (policyId === 'age18') return t('id.policyAge18');
  if (policyId === 'age16') return t('id.policyAge16');
  if (typeof policyId === 'string' && policyId.startsWith('cred:')) {
    const typ = policyId.slice(5);
    return t('id.policyCred').replace('{type}', humanCredentialTypeName(typ));
  }
  return t('id.policyOther').replace('{policy}', String(policyId));
}

function openIdentityInSettings() {
  goto('settings');
  const det = $('#id-advanced-details');
  if (det) det.open = true;
  void loadIdentity();
}

// ---------- Deep-Link-Ziel: ?verify=<id>[&return=<url>] ----------
let verifyOrigin = null;
let verifyReturnUrl = null;
let verifyRequestId = null;
let verifyProjectId = null;
let verifyPolicyId = null;

async function maybeHandleVerifyRequest() {
  const params = new URLSearchParams(location.search);
  const id = params.get('verify');
  if (!id) return;
  try {
    const vr = await api(`/api/verify/request/${encodeURIComponent(id)}${returnQuery(params)}`);
    verifyReturnUrl = trustedReturnUrl(vr);
    if (vr.status !== 'pending') {
      if (verifyReturnUrl) redirectBackVerify(id, vr.status);
      return;
    }
    verifyOrigin = vr.origin;
    verifyRequestId = vr.id;
    verifyProjectId = vr.projectId;
    verifyPolicyId = vr.policy;
    goto('verify');

    const banner = $('#verify-banner');
    banner.innerHTML = `🎮 <strong>${t('id.requestFrom')}</strong> · <code></code><br />
      <span class="muted small">${t('id.policyLabel')}: <strong class="verify-policy-label"></strong></span>`;
    banner.querySelector('code').textContent = vr.origin;
    banner.querySelector('.verify-policy-label').textContent = formatVerifyPolicyLabel(vr.policy);
    show(banner, true);

    await refreshVerifyPane();
  } catch { /* ungültige Anfrage ignorieren */ }
}

async function refreshVerifyPane() {
  const status = await api(`/api/identity/status/${encodeURIComponent(verifyProjectId)}?policy=${encodeURIComponent(verifyPolicyId)}`);
  const me = await api(`/api/identity/me?project=${encodeURIComponent(verifyProjectId)}`);
  const credType = credentialTypeForVerifyPolicy(verifyPolicyId);
  const match = bestCredential(me.credentials, credType);
  const isAge = isAgeVerifyPolicy(verifyPolicyId);
  const isCredPolicy = typeof verifyPolicyId === 'string' && verifyPolicyId.startsWith('cred:');

  if (status.ok) {
    setMsg($('#verify-msg'), '✅ ' + t('id.alreadyVerified'), true);
    await shareVerification();
    return;
  }
  show($('#verify-agecheck'), isAge && !!me.ageCheck && (!match || match.demo));
  show($('#verify-need'), isAge && !match && !me.ageCheck); // Demo nur ohne echte Prüfung anbieten
  show($('#verify-need-cred'), !isAge && !match);
  show($('#verify-have'), !!match);
  const needCredText = $('#verify-need-cred-text');
  if (needCredText && !isAge && !match) {
    needCredText.textContent = credType
      ? t('id.needCredType').replace('{type}', humanCredentialTypeName(credType))
      : t('id.needCredUnknown').replace('{policy}', formatVerifyPolicyLabel(verifyPolicyId));
  }
  const haveText = $('#verify-have-text');
  if (haveText && match) {
    haveText.textContent = isCredPolicy ? t('id.haveCredExternal') : t('id.haveCred');
  }
}

async function shareVerification() {
  try {
    await api(`/api/identity/share/${encodeURIComponent(verifyRequestId)}`, {});
    notifyVerifyGame('verified');
  } catch { /* Policy evtl. gerade erst gesetzt – Nutzer sieht die Nachweis-UI */ }
}

async function presentVerification() {
  const msgEl = $('#verify-msg');
  setMsg(msgEl, '');
  try {
    const me = await api(`/api/identity/me?project=${encodeURIComponent(verifyProjectId)}`);
    const credType = credentialTypeForVerifyPolicy(verifyPolicyId);
    const cred = bestCredential(me.credentials, credType);
    if (!cred) {
      const miss = isAgeVerifyPolicy(verifyPolicyId)
        ? t('id.needCredAge')
        : t('id.needCredType').replace('{type}', humanCredentialTypeName(credType) || verifyPolicyId);
      return setMsg(msgEl, miss);
    }

    const { challengeId, options } = await api('/api/identity/present/options', {
      credentialId: cred.id, verifyRequestId, projectId: verifyProjectId, policyId: verifyPolicyId,
    });
    setMsg(msgEl, t('pay.check'), true);
    const response = await getPasskeyAssertion(options);
    setMsg(msgEl, t('id.checking'), true);
    await api('/api/identity/present/confirm', { challengeId, response });
    setMsg(msgEl, '✅ ' + t('id.verifiedNow'), true);
    buzz(20);
    notifyVerifyGame('verified');
  } catch (err) {
    setMsg(msgEl, err.name === 'NotAllowedError' ? t('pay.reject') : err.message);
  }
}

async function rejectVerifyRequest() {
  if (!verifyRequestId) return;
  try { await api(`/api/verify/request/${encodeURIComponent(verifyRequestId)}/reject`, {}); } catch { /* egal */ }
  show($('#verify-banner'), false);
  notifyVerifyGame('rejected');
}

function notifyVerifyGame(status) {
  if (window.opener && verifyOrigin && verifyOrigin !== 'unbekannt') {
    window.opener.postMessage({ type: 'orange-bar:verify', status }, verifyOrigin);
    setTimeout(() => window.close(), 1200);
  } else if (verifyReturnUrl) {
    redirectBackVerify(verifyRequestId, status);
  }
}

function redirectBackVerify(id, status) {
  try {
    const url = new URL(verifyReturnUrl, location.origin);
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_verify', id);
    url.searchParams.set('ob_status', status);
    location.href = url.toString();
  } catch { /* ungültige return-URL ignorieren */ }
}

// ---------- KI-Agenten (Phase 2) ----------
async function loadAgentTokens() {
  const box = $('#ag-list');
  if (!box) return;
  try {
    const { tokens } = await api('/api/agent/tokens');
    box.innerHTML = '';
    for (const tok of tokens) {
      const div = document.createElement('div');
      div.className = 'cred-item';
      const exp = new Date(tok.expiresAt * 1000).toLocaleDateString(getLang());
      const scopes = (tok.scopes || []).join(', ');
      const limits = [];
      if (tok.maxAmountNanos) limits.push(`max ${fmtIota(tok.maxAmountNanos)}`);
      if (tok.dailyLimitNanos) limits.push(`day ${fmtIota(tok.dailyLimitNanos)}`);
      if (tok.networkLock) limits.push(tok.networkLock);
      const status = tok.active
        ? `${t('ag.expires')} ${exp}`
        : t('ag.inactive');
      const used = tok.active
        ? ` · ${t('ag.usedToday')} ${fmtIota(tok.todayUsedNanos || '0')}`
        : '';
      div.innerHTML = `
        <div class="cred-ico">🤖</div>
        <div class="cred-main">
          <div class="cred-label"></div>
          <div class="muted small"></div>
        </div>
        <button class="cred-del ghost small" type="button" title="${t('ag.revoke')}">✕</button>`;
      div.querySelector('.cred-label').textContent = tok.label;
      div.querySelector('.muted').textContent =
        `${scopes}${limits.length ? ` · ${t('ag.limits')}: ${limits.join(', ')}` : ''} · ${status}${used}`;
      div.querySelector('.cred-del').addEventListener('click', () => revokeAgentTokenUi(tok));
      box.appendChild(div);
    }
    if (!tokens.length) box.innerHTML = `<p class="muted small">${t('ag.none')}</p>`;
  } catch (err) {
    box.innerHTML = `<p class="muted small">${escHtml(err.message)}</p>`;
  }
}

async function createAgentTokenUi() {
  const msg = $('#ag-msg');
  setMsg(msg, '');
  const scopes = [];
  if ($('#ag-scope-read').checked) scopes.push('read');
  if ($('#ag-scope-pay').checked) scopes.push('pay_request');
  if ($('#ag-scope-station')?.checked) scopes.push('station_spend');
  if (!scopes.length) return setMsg(msg, t('ag.needScope'));

  const maxIota = $('#ag-max').value.trim();
  const dailyIota = $('#ag-daily').value.trim();
  let maxAmountNanos;
  let dailyLimitNanos;
  if (maxIota) {
    maxAmountNanos = parseIotaToNanos(maxIota);
    if (!maxAmountNanos) return setMsg(msg, t('bk.badgas'));
  }
  if (dailyIota) {
    dailyLimitNanos = parseIotaToNanos(dailyIota);
    if (!dailyLimitNanos) return setMsg(msg, t('bk.badgas'));
  }
  const days = Math.max(1, Math.min(365, Number($('#ag-ttl').value) || 30));
  const allowedTo = $('#ag-allowed').value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const body = {
    label: $('#ag-label').value.trim() || 'Agent',
    scopes,
    ttlSeconds: days * 24 * 3600,
    maxAmountNanos,
    dailyLimitNanos,
    networkLock: $('#ag-net').value || undefined,
    projectId: $('#ag-project').value.trim() || undefined,
    stationId: $('#ag-station-bind')?.value || undefined,
    allowedTo,
  };

  try {
    setMsg(msg, t('ag.confirming'), true);
    const { challengeId, options } = await api('/api/agent/tokens/prepare', body);
    const response = await getPasskeyAssertion(options);
    const created = await api('/api/agent/tokens/confirm', { challengeId, response });
    buzz(20);
    toast(t('ag.created'));
    setMsg(msg, '', true);
    show($('#ag-form'), false);
    show($('#ag-once'), true);
    $('#ag-token-text').textContent = created.token;
    renderQr($('#ag-token-qr'), created.token);
    loadAgentTokens();
  } catch (err) {
    if (err.name === 'NotAllowedError') return setMsg(msg, t('pay.reject'));
    setMsg(msg, err.message);
  }
}

async function revokeAgentTokenUi(tok) {
  if (!confirm(t('ag.revokeConfirm'))) return;
  try {
    await api(`/api/agent/tokens/${encodeURIComponent(tok.id)}`, undefined, 'DELETE');
    toast(t('ag.revoked'));
    loadAgentTokens();
  } catch (err) {
    setMsg($('#ag-msg'), err.message);
  }
}

async function loadAgentStations() {
  const box = $('#ag-station-list');
  const bind = $('#ag-station-bind');
  if (!box) return;
  try {
    const { stations } = await api('/api/agent/stations');
    box.innerHTML = '';
    if (bind) {
      const cur = bind.value;
      bind.innerHTML = `<option value="">${t('ag.stationBindNone')}</option>`;
      for (const s of stations) {
        const o = document.createElement('option');
        o.value = s.id;
        o.textContent = `${s.label} (${s.network})`;
        bind.appendChild(o);
      }
      bind.value = cur;
    }
    for (const s of stations) {
      const div = document.createElement('div');
      div.className = 'project';
      const bal = s.balance?.totalBalance != null ? fmtIota(s.balance.totalBalance) : '—';
      const limits = [];
      if (s.maxAmountNanos) limits.push(`max ${fmtIota(s.maxAmountNanos)}`);
      if (s.dailyLimitNanos) limits.push(`day ${fmtIota(s.dailyLimitNanos)}`);
      div.innerHTML = `
        <div class="project-head">
          <strong></strong>
          <span class="badge">${escHtml(s.network)}${s.enabled ? '' : ' · ' + t('ag.stationDisabled')}</span>
        </div>
        <div class="p-row muted small addr-chip wrap"></div>
        <div class="muted small">${t('bk.balance')}: ${bal} IOTA${limits.length ? ' · ' + limits.join(', ') : ''}</div>
        <div class="btn-row" style="margin-top:.5rem">
          <button type="button" class="secondary small ast-copy">${t('ag.stationFund')}</button>
          <button type="button" class="danger small ast-del">${t('bk.delete')}</button>
        </div>`;
      div.querySelector('strong').textContent = s.label;
      div.querySelector('.addr-chip').textContent = s.address;
      div.querySelector('.ast-copy').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(s.address);
          toast(t('ag.copyAddr'));
        } catch { /* ignore */ }
      });
      div.querySelector('.ast-del').addEventListener('click', async () => {
        if (!confirm(t('ag.stationDelete'))) return;
        try {
          await api(`/api/agent/stations/${encodeURIComponent(s.id)}`, undefined, 'DELETE');
          toast(t('ag.stationDeleted'));
          loadAgentStations();
        } catch (err) {
          setMsg($('#ag-station-msg'), err.message);
        }
      });
      box.appendChild(div);
    }
    if (!stations.length) box.innerHTML = `<p class="muted small">${t('ag.stationNone')}</p>`;
  } catch (err) {
    box.innerHTML = `<p class="muted small">${escHtml(err.message)}</p>`;
  }
}

async function createAgentStationUi() {
  const msg = $('#ag-station-msg');
  setMsg(msg, '');
  const maxIota = $('#ast-max').value.trim();
  const dailyIota = $('#ast-daily').value.trim();
  let maxAmountNanos;
  let dailyLimitNanos;
  if (maxIota) {
    maxAmountNanos = parseIotaToNanos(maxIota);
    if (!maxAmountNanos) return setMsg(msg, t('bk.badgas'));
  }
  if (dailyIota) {
    dailyLimitNanos = parseIotaToNanos(dailyIota);
    if (!dailyLimitNanos) return setMsg(msg, t('bk.badgas'));
  }
  const body = {
    label: $('#ast-label').value.trim() || 'Agent-Station',
    network: $('#ast-net').value || 'testnet',
    maxAmountNanos,
    dailyLimitNanos,
    allowedTo: $('#ast-allowed').value.split(/\n+/).map((s) => s.trim()).filter(Boolean),
  };
  try {
    setMsg(msg, t('ag.confirming'), true);
    const { challengeId, options } = await api('/api/agent/stations/prepare', body);
    const response = await getPasskeyAssertion(options);
    const { station } = await api('/api/agent/stations/confirm', { challengeId, response });
    buzz(20);
    toast(t('ag.stationCreated'));
    setMsg(msg, `${t('ag.stationCreated')}: ${station.address}`, true);
    show($('#ag-station-form'), false);
    loadAgentStations();
  } catch (err) {
    if (err.name === 'NotAllowedError') return setMsg(msg, t('pay.reject'));
    setMsg(msg, err.message);
  }
}

// ---------- Navigation ----------
function goto(name) {
  for (const pane of ['home', 'send', 'nfts', 'receive', 'apps', 'settings', 'verify']) {
    show($(`#pane-${pane}`), pane === name);
  }
  // 'verify' ist ein Deep-Link-Ziel (kein Bottom-Nav-Eintrag) – keinen Tab markieren.
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.goto === name));
  if (name !== 'nfts' && burnPicks) { setBurnPicking(false); renderNftList(); }
  if (name === 'home') refreshHome();
  if (name === 'nfts' || (name === 'send' && sendKind === 'nft')) loadNfts();
  if (name === 'apps') loadApps();
  if (name === 'settings') {
    if (state.barkeeperCanCreate || state.barkeeperHasProjects) loadProjects();
    else applyBarkeeperUi();
    loadIdentity();
    loadAgentTokens();
    loadAgentStations();
  }
  window.scrollTo({ top: 0 });
}

// ---------- Start ----------
function initLanguage() {
  setLang(detectLang());
  const sel = $('#lang-select');
  sel.innerHTML = '';
  for (const l of LANGS) {
    const o = document.createElement('option');
    o.value = l.code; o.textContent = l.name;
    sel.appendChild(o);
  }
  sel.value = getLang();
  sel.addEventListener('change', () => {
    setLang(sel.value);
    // Dynamisch gerenderte Bereiche neu aufbauen.
    if (state.user) { renderSettings(); }
    if (!$('#pane-apps').classList.contains('hidden')) loadApps();
    refreshNftToolbarI18n();
    if (nftObjects.length) {
      populateNftCollectionSelect();
      renderNftList();
      renderSendNftPicker();
      syncNftLoadMoreUi();
    }
    loadLegalFooter();
    renderPrfStatus();
  });
}

async function init() {
  takeAgeCheckReturn();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(obUrl('/sw.js')).catch(() => {});
  markEmbeddedSessionIfNeeded();
  initLanguage();
  await loadAppConfig();
  await loadLegalFooter();
  if (!state.custodialMode && passkeySupported()) await refreshPrfStatus();

  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => { buzz(); goto(b.dataset.goto); }));
  $('#btn-register').addEventListener('click', register);
  $('#btn-login').addEventListener('click', login);
  $('#btn-wallet-setup')?.addEventListener('click', confirmWalletSetup);
  $('#import-key-input').addEventListener('input', () => void previewImportKey());
  $('#btn-export-key').addEventListener('click', () => void exportKey());
  $('#btn-export-key-hide').addEventListener('click', hideExportedKey);
  $('#btn-export-key-copy').addEventListener('click', async () => {
    try {
      await copyText($('#export-key-value').textContent);
      setMsg($('#export-key-msg'), t('key.copied'), true);
    } catch {
      setMsg($('#export-key-msg'), t('key.copyFailed'));
    }
  });
  $('#btn-totp-login').addEventListener('click', submitLoginTotp);
  $('#btn-logout').addEventListener('click', logout);
  $('#btn-send').addEventListener('click', sendIota);
  $('#btn-nft-send').addEventListener('click', () => void sendSelectedNft('nft', $('#nft-msg')));
  $('#btn-send-nft').addEventListener('click', () => void sendSelectedNft('send-nft', $('#send-msg')));
  $('#btn-nft-pick').addEventListener('click', () => { buzz(); setBurnPicking(true); renderNftList(); });
  $('#btn-nft-pick-cancel').addEventListener('click', () => { buzz(); setBurnPicking(false); renderNftList(); });
  $('#btn-nft-pick-all').addEventListener('click', () => { buzz(); pickAllNfts(); });
  $('#btn-nft-pick-burn').addEventListener('click', () => void burnPickedNfts());
  $('#btn-send-nft-more').addEventListener('click', () => void loadMoreNfts());
  $$('#send-kind-seg button').forEach((b) => b.addEventListener('click', () => { buzz(); setSendKind(b.dataset.kind); }));
  for (const scope of ['nft', 'send-nft']) $(`#${scope}-burn`).addEventListener('change', () => { buzz(); syncNftBurn(scope); });
  initNftToolbar();
  $('#totp-toggle').addEventListener('change', onTotpToggle);
  $('#btn-totp-enable').addEventListener('click', enableTotp);
  $('#btn-totp-disable').addEventListener('click', disableTotp);
  $('#btn-new-project').addEventListener('click', () => {
    fillNetworkSelect($('#np-network'));
    show($('#new-project-form'), !$('#new-project-form').classList.contains('hidden') ? false : true);
  });
  $('#btn-create-project').addEventListener('click', createProject);
  $('#btn-add-passkey').addEventListener('click', addPasskey);
  $('#btn-id-issue').addEventListener('click', () =>
    issueDemoCredential('#id-birthdate', $('#id-msg'), loadIdentity));
  $('#btn-id-create-iota')?.addEventListener('click', () => createIotaDid($('#id-msg')));
  $('#btn-id-oid4-receive')?.addEventListener('click', () => receiveOid4vciCredential($('#id-msg')));
  $('#btn-id-oid4-dev-offer')?.addEventListener('click', () => createOid4vciDevOffer());
  $('#btn-id-oid4vp-present')?.addEventListener('click', () => presentOid4vpCredential($('#id-msg')));
  $('#btn-id-oid4vp-dev-session')?.addEventListener('click', () => createOid4vpDevSession());
  $('#btn-id-resolve')?.addEventListener('click', () => toggleIotaDidDocument());
  $('#btn-id-copy-did')?.addEventListener('click', async () => {
    if (!lastIotaDid) return;
    try {
      await navigator.clipboard.writeText(lastIotaDid);
      toast(t('copied') || t('key.copied'));
    } catch {
      setMsg($('#id-msg'), t('copyFailed'));
    }
  });
  $('#btn-new-agent').addEventListener('click', () => {
    show($('#ag-once'), false);
    show($('#ag-form'), $('#ag-form').classList.contains('hidden'));
  });
  $('#btn-create-agent').addEventListener('click', createAgentTokenUi);
  $('#btn-ag-copy').addEventListener('click', async () => {
    const text = $('#ag-token-text').textContent;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast(t('ag.copied'));
    } catch { /* ignore */ }
  });
  $('#btn-ag-done').addEventListener('click', () => {
    show($('#ag-once'), false);
    $('#ag-token-text').textContent = '';
    $('#ag-token-qr').innerHTML = '';
  });
  $('#btn-new-station')?.addEventListener('click', () => {
    show($('#ag-station-form'), $('#ag-station-form').classList.contains('hidden'));
  });
  $('#btn-create-station')?.addEventListener('click', createAgentStationUi);
  $('#btn-verify-issue').addEventListener('click', () =>
    issueDemoCredential('#verify-birthdate', $('#verify-msg'), refreshVerifyPane));
  $('#btn-id-agecheck').addEventListener('click', () => startAgeCheck($('#id-msg')));
  $('#btn-verify-agecheck').addEventListener('click', () => startAgeCheck($('#verify-msg')));
  $('#btn-verify-present').addEventListener('click', presentVerification);
  $('#btn-verify-goto-identity')?.addEventListener('click', () => { buzz(); openIdentityInSettings(); });
  $('#btn-verify-reject').addEventListener('click', rejectVerifyRequest);
  $('#push-toggle').addEventListener('change', onPushToggle);
  $('#sc-toggle').addEventListener('change', onSelfCustodyToggle);
  $('#net-pill').addEventListener('click', () => show($('#sheet-network'), true));
  $('#sheet-network-close').addEventListener('click', closeSheet);
  $('#sheet-network').addEventListener('click', (e) => { if (e.target === $('#sheet-network')) closeSheet(); });
  $$('.net-opt').forEach((b) => b.addEventListener('click', () => switchNetwork(b.dataset.net)));

  const copyAddress = async () => {
    try {
      await copyText(state.address);
      toast(t('copied'));
      buzz();
    } catch { toast('—'); }
  };
  $('#addr-chip').addEventListener('click', copyAddress);
  $('#btn-copy').addEventListener('click', copyAddress);
  $('#btn-share').addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: t('share.title'), text: state.address }); } catch { /* cancelled */ }
    } else copyAddress();
  });

  if (!passkeySupported()) show($('#no-passkey'), true);

  startAppConnect();
  stashAppLoginFromUrl();
  readAppLoginFromUrl();
  maybeHandleIlfMint();
  maybeHandleIlfOwnerSign();

  try {
    await ensureEmbedStorageAccess();
    const me = await api('/api/auth/me');
    if (me.user) {
      state.custodialMode = !!me.custodialMode;
      if (me.needsWalletSetup) {
        try {
          await setupNonCustodialWallet();
          me.address = (await api('/api/wallet/summary')).address;
        } catch (err) {
          show($('#view-auth'), true);
          setMsg($('#auth-msg'), err.message);
          return;
        }
      }
      if (!me.address) {
        show($('#view-auth'), true);
        setMsg($('#auth-msg'), t('wallet.missing'));
        return;
      }
      return enterWallet(me);
    }
  } catch { /* nicht angemeldet */ }
  maybeHandleIlfShopLink();
  show($('#view-auth'), true);
}

init();
