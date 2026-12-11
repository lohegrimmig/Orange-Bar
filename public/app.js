// Orange-Bar App-Logik: Passkey-Auth (+ optionale 2FA), Wallet, Senden mit
// Passkey-Bestätigung, NFTs, Aktivität, Netzwerk-Umschalter, Admin-Gas-Station
// und In-Game-Zahlungsanfragen (?pay=…).
import { passkeySupported, createPasskey, getPasskeyAssertion } from './webauthn-client.js';
import { LANGS, detectLang, setLang, getLang, t, applyI18n } from './i18n.js';
import { getPrfOutput, wrapSeed, unwrapSeed, prfMaybeSupported } from './prf.js';
import { signIotaTransactionBytes, signIotaPersonalMessageBytes, hexToBytes } from './iota-sign.js';
import { obUrl } from './ob-path.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const show = (el, on = true) => el.classList.toggle('hidden', !on);

const NANOS = 1_000_000_000n;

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

async function api(path, body, method, signal) {
  const res = await fetch(obUrl(path), {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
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

let suppressCopyHook = false;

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
  suppressCopyHook = true;
  let ok = false;
  try { ok = document.execCommand('copy'); }
  catch { ok = false; }
  finally {
    suppressCopyHook = false;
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

function fullAddressFromSelection() {
  const node = document.getSelection()?.anchorNode;
  const el = node && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
  if (!el?.closest) return '';
  if (el.closest('#addr-chip, #receive-address')) return String(state.address || '').trim();
  const station = el.closest('.p-station');
  return station ? station.textContent.trim() : '';
}

function selectVisibleAddress() {
  const el = $('#pane-receive')?.classList.contains('hidden') ? $('#address') : $('#receive-address');
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function renderQr(el, text) {
  try {
    const qr = window.qrcode(0, 'M'); // Version automatisch
    qr.addData(text);
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch {
    el.innerHTML = `<code class="wrap small">${text}</code>`;
  }
}

// ---------- Zustand ----------
const state = { user: null, address: null, network: 'testnet', networks: ['testnet', 'devnet', 'mainnet'], selfCustody: false };

// ---------- Auth ----------
async function register() {
  const username = $('#username').value.trim();
  setMsg($('#auth-msg'), '');
  await ensureEmbedStorageAccess();
  try {
    const { challengeId, options } = await api('/api/auth/register/options', { username });
    const response = await createPasskey(options);
    const result = await api('/api/auth/register/verify', { challengeId, response });
    buzz(20);
    enterWallet(result);
  } catch (err) {
    setMsg($('#auth-msg'), err.name === 'NotAllowedError' ? t('common.cancelled') : err.message);
  }
}

async function login() {
  const username = $('#username').value.trim();
  setMsg($('#auth-msg'), '');
  await ensureEmbedStorageAccess();
  try {
    const { challengeId, options } = await api('/api/auth/login/options', { username });
    const response = await getPasskeyAssertion(options);
    const result = await api('/api/auth/login/verify', { challengeId, response });
    if (result.twoFactorRequired) {
      // Zweiter Schritt: TOTP-Code
      sessionStorage.setItem('ob_2fa_ticket', result.ticket);
      show($('#totp-login'), true);
      $('#totp-login-code').focus();
      return;
    }
    buzz(20);
    enterWallet(result);
  } catch (err) {
    setMsg($('#auth-msg'), err.name === 'NotAllowedError' ? t('common.cancelled') : err.message);
  }
}

async function submitLoginTotp() {
  const ticket = sessionStorage.getItem('ob_2fa_ticket');
  try {
    const result = await api('/api/auth/login/2fa', { ticket, code: $('#totp-login-code').value });
    sessionStorage.removeItem('ob_2fa_ticket');
    show($('#totp-login'), false);
    buzz(20);
    enterWallet(result);
  } catch (err) {
    setMsg($('#totp-login-msg'), err.message);
  }
}

async function logout() {
  await api('/api/auth/logout', {});
  location.href = obUrl('/');
}

// ---------- Wallet ----------
function enterWallet({ address, user, networks }) {
  state.address = address;
  state.user = user;
  state.network = user.network || 'testnet';
  if (networks) state.networks = networks;

  show($('#view-auth'), false);
  show($('#view-wallet'), true);
  show($('#net-pill'), true);
  // Volle Adresse im DOM lassen. Eine gekürzte Zeichenkette mit „…“ lässt
  // sich markieren und kopieren, ist aber keine gültige IOTA-Adresse.
  // Die Kürzung ist nur optisch (text-overflow).
  $('#address').textContent = address || '';
  $('#addr-chip').title = address || '';
  $('#receive-address').textContent = address || '';
  $('#me-name').textContent = user.username;
  renderQr($('#receive-qr'), address);
  applyNetworkUi();
  renderSettings();
  goto('home');
  maybeHandlePayRequest();
  maybeHandleIlfMint();
  maybeHandleIlfMarket();
  maybeHandleIlfOwnerSign();
  maybeHandleAppLogin();
  maybeHandleVerifyRequest();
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
          <div class="act-digest">${it.digest}</div>
        </div>
        <div class="act-amount ${incoming ? 'in' : ''}">
          ${it.amountNanos != null ? `${incoming ? '+' : ''}${fmtIota(it.amountNanos)}` : '–'}
        </div>`;
      box.appendChild(div);
    }
  } catch (err) {
    box.innerHTML = `<p class="muted small">${err.message}</p>`;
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
  try {
    const payRequestId = sessionStorage.getItem('ob_pay_request') || undefined;
    let result;
    if (state.selfCustody) {
      result = await sendIotaSelfCustody(to, amountNanos, msgEl);
    } else {
      result = await confirmAndSend({ kind: 'iota', to, amountNanos, payRequestId }, msgEl);
    }
    if (payRequestId) finishPayRequest(result);
    buzz(25);
    setMsg(msgEl, `${t('send.sentDigest')} ${short(result.digest)}`, true);
    toast(t('send.txConfirmed'));
    refreshHome();
  } catch (err) {
    setMsg(msgEl, err.name === 'NotAllowedError' ? t('send.confirmCancelled') : err.message);
  }
}

// Self-Custody: Server baut Tx-Bytes, der Client entschlüsselt den Seed per
// Passkey-PRF und signiert LOKAL; nur die Signatur geht zurück an den Server.
async function sendIotaSelfCustody(to, amountNanos, msgEl) {
  setMsg(msgEl, t('sc.building'), true);
  const { txBytesB64 } = await api('/api/wallet/tx/build', { to, amountNanos });
  const { keys } = await api('/api/wallet/custody');
  setMsg(msgEl, t('pay.check'), true);
  const out = await getPrfOutput(keys.map((k) => k.credential_id));
  if (!out) throw new Error(t('sc.noprf'));
  const row = keys.find((k) => k.credential_id === out.credentialId);
  if (!row) throw new Error(t('sc.nokey'));
  const seed = await unwrapSeed(row.wrapped, out.prf);
  const signatureB64 = await signIotaTransactionBytes(b64ToU8(txBytesB64), seed);
  seed.fill(0); // Seed sofort aus dem Speicher wischen
  setMsg(msgEl, t('sc.submitting'), true);
  return api('/api/wallet/tx/submit', { txBytesB64, signatureB64 });
}

// ---------- NFTs ----------
let selectedNft = null;

function isCreatureNft(object) {
  return String(object?.type || '').includes('::CreatureNFT');
}

function nftLabel(object) {
  return object?.display?.name || object?.type?.split('::').pop() || t('nft.fallbackName');
}

function nftImageUrl(object) {
  const url = String(object?.display?.image_url || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
}

function selectNft(object, button) {
  selectedNft = object;
  $$('.nft, .creature-chip').forEach((node) => node.classList.remove('sel'));
  button.classList.add('sel');
  show($('#nft-send-form'), true);
  buzz();
}

function appendCreatureChip(row, object, { selectable }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'creature-chip';
  const imageUrl = nftImageUrl(object);
  if (imageUrl) {
    const image = document.createElement('img');
    image.alt = '';
    image.loading = 'lazy';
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
  name.textContent = nftLabel(object);
  button.appendChild(name);
  button.addEventListener('click', () => {
    if (selectable) selectNft(object, button);
    else goto('nfts');
  });
  row.appendChild(button);
}

function renderCreatureRow(row, creatures, options) {
  row.classList.toggle('single', creatures.length === 1);
  row.replaceChildren();
  for (const object of creatures) appendCreatureChip(row, object, options);
}

async function loadHomeCreatures() {
  const card = $('#home-creatures');
  const row = $('#home-creature-row');
  if (!card || !row) return;
  try {
    const { objects } = await api('/api/wallet/nfts');
    const creatures = (objects || []).filter(isCreatureNft);
    if (!creatures.length) {
      show(card, false);
      row.replaceChildren();
      return;
    }
    renderCreatureRow(row, creatures, { selectable: false });
    show(card, true);
  } catch {
    show(card, false);
  }
}

async function loadNfts() {
  const list = $('#nft-list');
  list.innerHTML = '<p class="muted small">Lade NFTs …</p>';
  try {
    const { objects } = await api('/api/wallet/nfts');
    if (!objects.length) {
      list.innerHTML = `<p class="muted small">${t('nft.none')}</p>`;
      return;
    }
    const creatures = objects.filter(isCreatureNft);
    const rest = objects.filter((object) => !isCreatureNft(object));
    list.replaceChildren();
    if (creatures.length) {
      const title = document.createElement('h3');
      title.className = 'nft-group';
      title.textContent = t('home.creatures');
      const row = document.createElement('div');
      row.className = 'creature-row';
      list.append(title, row);
      renderCreatureRow(row, creatures, { selectable: true });
    }
    if (rest.length) {
      if (creatures.length) {
        const title = document.createElement('h3');
        title.className = 'nft-group';
        title.textContent = t('nfts.other');
        list.appendChild(title);
      }
      const grid = document.createElement('div');
      grid.className = 'nft-grid';
      for (const object of rest) {
        const div = document.createElement('button');
        div.type = 'button';
        div.className = 'nft';
        const imageUrl = nftImageUrl(object);
        div.innerHTML = `${imageUrl ? '<img alt="" loading="lazy" />' : '<div class="nft-ph">🖼️</div>'}
          <div class="nft-name"></div><div class="nft-id muted"></div>`;
        if (imageUrl) div.querySelector('img').src = imageUrl;
        div.querySelector('.nft-name').textContent = nftLabel(object);
        div.querySelector('.nft-id').textContent = short(object.objectId);
        div.addEventListener('click', () => selectNft(object, div));
        grid.appendChild(div);
      }
      list.appendChild(grid);
    }
  } catch (err) {
    list.innerHTML = `<p class="warn">${err.message}</p>`;
  }
}

async function sendNft() {
  const msgEl = $('#nft-msg');
  setMsg(msgEl, '');
  if (!selectedNft) return setMsg(msgEl, t('nft.pickFirst'));
  const to = $('#nft-to').value.trim();
  try {
    const result = await confirmAndSend({ kind: 'nft', to, objectId: selectedNft.objectId }, msgEl);
    buzz(25);
    setMsg(msgEl, `${t('nft.sentDigest')} ${short(result.digest)}`, true);
    selectedNft = null;
    show($('#nft-send-form'), false);
    loadNfts();
  } catch (err) {
    setMsg(msgEl, err.name === 'NotAllowedError' ? t('send.confirmCancelled') : err.message);
  }
}

// ---------- 2FA (Einstellungen) ----------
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
  refreshPushToggle();
  refreshSelfCustody();
}

// ---------- Self-Custody (WebAuthn-PRF) ----------
async function refreshSelfCustody() {
  const toggle = $('#sc-toggle');
  try {
    const c = await api('/api/wallet/custody');
    state.selfCustody = c.selfCustody;
    state.credentials = c.credentials || [];
    toggle.checked = c.selfCustody;
    toggle.disabled = c.selfCustody; // aktiv = einseitig, nicht zurückschaltbar
    show($('#sc-info'), c.selfCustody);
    show($('#sc-seed-box'), false);
  } catch { /* egal */ }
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
    const { seedHex } = await api('/api/wallet/custody/export/verify', { challengeId, response: assertion });

    // 2) PRF-Geheimnis vom Passkey holen und Seed damit verschlüsseln.
    setMsg($('#sc-msg'), t('sc.wrapping'), true);
    const out = await getPrfOutput(state.credentials?.map((c) => c.id) || []);
    if (!out) { toggle.checked = false; return setMsg($('#sc-msg'), t('sc.noprf')); }
    const seed = hexToBytes(seedHex);
    const wrapped = await wrapSeed(seed, out.prf);

    // 3) Aktivieren: Server löscht seinen Schlüssel.
    await api('/api/wallet/custody/enable', { credentialId: out.credentialId, wrapped });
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
    const { credentials } = await api('/api/auth/credentials');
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
      box.appendChild(div);
    }
    if (!credentials.length) box.innerHTML = `<p class="muted small">${t('cred.none')}</p>`;
  } catch (err) {
    box.innerHTML = `<p class="muted small">${err.message}</p>`;
  }
}

async function addPasskey() {
  setMsg($('#cred-msg'), '');
  const label = prompt(t('cred.namePrompt'), '') || undefined;
  try {
    const { challengeId, options } = await api('/api/auth/credentials/add/options', { label });
    const response = await createPasskey(options);
    await api('/api/auth/credentials/add/verify', { challengeId, response });
    buzz(20);
    toast(t('cred.added'));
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
    setMsg($('#totp-msg'), '2FA wurde deaktiviert.', true);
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
    applyI18n(box);
    box.dataset.loadedAt = String(Date.now()); // Signal: Re-Render abgeschlossen (u. a. für Tests)
  } catch (err) {
    if (err.name === 'AbortError') return;
    box.innerHTML = `<p class="warn small">${err.message}</p>`;
  }
}

function renderProject(p) {
  const el = document.createElement('div');
  el.className = 'project';
  el.innerHTML = `
    <div class="project-head">
      <strong class="p-name"></strong>
      <span class="net-dot ${p.network}"></span><span class="small muted p-net"></span>
    </div>
    <div class="p-row"><span class="muted small" data-i18n="bk.id">Projekt-ID</span>
      <code class="p-id"></code></div>
    <div class="p-row"><span class="muted small" data-i18n="bk.station">Station-Adresse</span>
      <code class="p-station" title="Zum Aufladen hierhin IOTA senden"></code></div>
    <div class="p-row"><span class="muted small" data-i18n="bk.balance">Station-Guthaben</span>
      <strong class="p-balance"></strong></div>
    <div class="field"><label data-i18n="bk.gasper">Gas pro Bezug (IOTA)</label>
      <input class="p-gas" type="text" inputmode="decimal" /></div>
    <div class="field"><label data-i18n="bk.maxper">Max. Bezüge pro Nutzer</label>
      <input class="p-max" type="number" min="0" max="1000" step="1" /></div>
    <div class="field"><label data-i18n="bk.origins">Erlaubte Herkünfte (eine pro Zeile, leer = alle)</label>
      <textarea class="p-origins" rows="2"></textarea></div>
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
      <button class="danger p-del" data-i18n="bk.delete">Löschen</button>
    </div>
    <div class="p-grants small muted"></div>
    <p class="msg p-msg" role="status"></p>`;

  el.querySelector('.p-name').textContent = p.name;
  el.querySelector('.p-net').textContent = p.network;
  el.querySelector('.p-id').textContent = p.id;
  el.querySelector('.p-station').textContent = p.stationAddress;
  el.querySelector('.p-balance').textContent = '…';
  // Guthaben separat nachladen statt die ganze Liste darauf warten zu lassen.
  api(`/api/projects/${encodeURIComponent(p.id)}/balance`)
    .then((r) => {
      el.querySelector('.p-balance').textContent = r.balance == null ? '—' : `${fmtIota(r.balance)} IOTA`;
    })
    .catch(() => { el.querySelector('.p-balance').textContent = '—'; });
  el.querySelector('.p-gas').value = fmtIota(p.gasPerGrant).replace(',', '.');
  el.querySelector('.p-max').value = p.maxGrantsPerUser;
  el.querySelector('.p-origins').value = (p.allowedOrigins || []).join('\n');
  el.querySelector('.p-age').value = String(p.agePolicy || 0);
  el.querySelector('.p-enabled').checked = p.enabled;

  const pmsg = el.querySelector('.p-msg');
  el.querySelector('.p-station').addEventListener('click', async () => {
    try {
      await copyText(p.stationAddress);
      toast(t('copied'));
      buzz();
    } catch { toast(t('copyFailed')); }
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
        network: p.network,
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
  el.querySelector('.p-del').addEventListener('click', async () => {
    if (!confirm(t('bk.delconfirm'))) return;
    try { await api(`/api/projects/${encodeURIComponent(p.id)}`, undefined, 'DELETE'); loadProjects(); }
    catch (err) { setMsg(pmsg, err.message); }
  });
  return el;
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

// ---------- In-Game-Zahlungsanfrage (?pay=<id>[&return=<url>]) ----------
let payOrigin = null;
let payReturnUrl = null;
let payRequestId = null;

async function maybeHandlePayRequest() {
  const params = new URLSearchParams(location.search);
  const id = params.get('pay');
  if (!id) return;
  payReturnUrl = params.get('return'); // Redirect-Modus
  try {
    const pr = await api(`/api/pay/request/${encodeURIComponent(id)}`);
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
    banner.innerHTML = `🎮 <strong>${t('pay.request')}</strong> · <code></code>${pr.memo ? ' – „<em></em>“' : ''}<br />
      <span class="muted small">${t('pay.check')}</span>
      ${pr.projectId ? `<button id="btn-claim-gas" class="secondary" style="margin-top:10px">⛽ ${t('pay.getgas')}</button>` : ''}
      <button id="btn-pay-reject" class="secondary" style="margin-top:10px">${t('pay.reject')}</button>`;
    banner.querySelector('code').textContent = pr.origin;
    if (pr.memo) banner.querySelector('em').textContent = pr.memo;
    banner.querySelector('#btn-pay-reject').addEventListener('click', rejectPayRequest);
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
  sessionStorage.removeItem('ob_pay_request');
  show($('#pay-banner'), false);
  notifyGame('confirmed', result.digest);
}

// Ergebnis ans Spiel melden: per postMessage (Popup) oder Redirect zurück.
function notifyGame(status, digest) {
  if (window.opener && payOrigin && payOrigin !== 'unbekannt') {
    window.opener.postMessage({ type: 'orange-bar:payment', status, digest }, payOrigin);
    setTimeout(() => window.close(), 1200);
  } else if (payReturnUrl) {
    redirectBack(payRequestId, status);
  }
}

function redirectBack(id, status) {
  try {
    const url = new URL(payReturnUrl, location.origin);
    // Nur http(s)-Rückleitungen zulassen (kein javascript:/data: o. Ä.).
    if (!/^https?:$/.test(url.protocol)) return;
    url.searchParams.set('ob_pay', id);
    url.searchParams.set('ob_status', status);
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
  banner.innerHTML = `🥚 <strong>ILF Ei-NFT-Mint</strong><br />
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
    signatureB64 = await signIotaPersonalMessageBytes(b64ToU8(payload.message_b64), seed);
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

// ---------- ILF Shop-Wallet-Verknüpfung (?app_login=1&api=…&return=…) ----------
// Der Abschluss-Button darf nicht in #pane-send entstehen: das Pane ist beim
// Öffnen versteckt (display:none). iOS/WebKit liefert Taps auf so erzeugte
// Buttons danach oft nicht aus, und location.href nach einem await wird in
// der In-App-WebView ebenfalls verschluckt. Deshalb liegt das Banner oben
// (sichtbar) und die Rückkehr ist ein echter Link.
const ILF_SHOP_LINK_KEY = 'ob_ilf_shop_link';
let ilfShopRedirectPromise = null;
let ilfLinkEpoch = 0;

function writeIlfShopLinkPending(data) {
  const raw = JSON.stringify(data);
  sessionStorage.setItem(ILF_SHOP_LINK_KEY, raw);
  try { localStorage.setItem(ILF_SHOP_LINK_KEY, raw); } catch { /* privater Modus */ }
}

function clearIlfShopLinkPending() {
  sessionStorage.removeItem(ILF_SHOP_LINK_KEY);
  try { localStorage.removeItem(ILF_SHOP_LINK_KEY); } catch { /* privater Modus */ }
  ilfShopRedirectPromise = null;
}

function stashAppLoginFromUrl() {
  const params = new URLSearchParams(location.search);
  if (params.get('app_login') !== '1') return;
  const apiUrl = params.get('api');
  const ret = params.get('return');
  if (!apiUrl || !ret) return;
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
    throw new Error('ILF-Verknüpfung unvollständig — bitte im Spiel erneut starten.');
  }
  if (!state.address) throw new Error('Bitte zuerst in Orange Bar anmelden.');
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
  banner.innerHTML = `🎮 <strong>ILF-Spiel verbinden</strong><br />
    <span class="muted small">Nach dem Passkey-Login die Wallet mit dem Spiel verknüpfen (Shop / Eierhöhle).</span>
    <p id="ilf-link-msg" class="msg" role="status"></p>
    <button type="button" id="btn-ilf-shop-link" class="primary">Verbindung abschließen</button>
    <button type="button" id="btn-ilf-shop-dismiss" class="secondary">Nicht jetzt</button>`;
  banner.querySelector('#btn-ilf-shop-link').addEventListener('click', () => {
    void onIlfShopLinkClick();
  });
  banner.querySelector('#btn-ilf-shop-dismiss').addEventListener('click', () => {
    ilfLinkEpoch += 1;
    clearIlfShopLinkPending();
    show(banner, false);
  });
}

function presentIlfReturnLink(url) {
  const banner = ensureIlfLinkBanner();
  show(banner, true);
  let link = banner.querySelector('#ilf-link-go');
  if (!link) {
    link = document.createElement('a');
    link.id = 'ilf-link-go';
    link.className = 'ilf-link-go';
    link.target = '_top';
    link.textContent = 'Verbindung abschließen';
    const btn = banner.querySelector('#btn-ilf-shop-link');
    if (btn) btn.replaceWith(link);
    else banner.appendChild(link);
  }
  link.href = url;
  link.onclick = () => { clearIlfShopLinkPending(); };
  setMsg($('#ilf-link-msg'), 'Tippe auf „Verbindung abschließen“, um zum Spiel zurückzukehren.', true);
}

function ilfLinkErrorText(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return 'Zeitüberschreitung — bitte erneut auf „Verbindung abschließen“ tippen.';
  }
  if (err?.name === 'NotAllowedError') return t('common.cancelled');
  return err?.message || 'Verbindung fehlgeschlagen.';
}

async function onIlfShopLinkClick() {
  const btn = $('#btn-ilf-shop-link');
  const msg = $('#ilf-link-msg');
  if (!state.address) {
    setMsg(msg, 'Bitte zuerst in Orange Bar anmelden.');
    toast('Bitte zuerst anmelden');
    return;
  }
  if (btn) btn.textContent = 'Verbinde …';
  setMsg(msg, 'Verbindung wird hergestellt …', true);
  buzz(12);
  const epoch = ilfLinkEpoch;
  try {
    const url = await loadIlfShopRedirect();
    if (epoch !== ilfLinkEpoch) return;
    presentIlfReturnLink(url);
    clearIlfShopLinkPending();
    window.location.assign(url);
  } catch (err) {
    if (btn) btn.textContent = 'Verbindung abschließen';
    const text = ilfLinkErrorText(err);
    setMsg(msg, text);
    toast(text);
  }
}

async function maybeHandleAppLogin() {
  stashAppLoginFromUrl();
  const pending = readIlfShopLinkPending();
  if (!pending?.api) return;
  renderIlfLinkBanner();
  if (!state.address) {
    setMsg($('#ilf-link-msg'), 'Bitte anmelden, danach „Verbindung abschließen“.', true);
    return;
  }
  const btn = $('#btn-ilf-shop-link');
  if (btn) btn.textContent = 'Verbinde …';
  setMsg($('#ilf-link-msg'), 'Verbindung wird vorbereitet …', true);
  const epoch = ilfLinkEpoch;
  try {
    const url = await loadIlfShopRedirect();
    if (epoch !== ilfLinkEpoch) return;
    presentIlfReturnLink(url);
  } catch (err) {
    if (btn) btn.textContent = 'Verbindung abschließen';
    setMsg($('#ilf-link-msg'), ilfLinkErrorText(err));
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
async function loadIdentity() {
  const box = $('#id-list');
  try {
    const me = await api('/api/identity/me');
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
      div.querySelector('.cred-label').textContent = c.type + (c.demo ? ` (${t('id.demoBadge')})` : '');
      div.querySelector('.muted').textContent = `${c.issuerDid.slice(0, 24)}… · ${t('id.until')} ${exp}`;
      div.querySelector('.cred-del').addEventListener('click', async () => {
        try { await api(`/api/identity/credentials/${encodeURIComponent(c.id)}`, undefined, 'DELETE'); loadIdentity(); }
        catch (err) { setMsg($('#id-msg'), err.message); }
      });
      box.appendChild(div);
    }
  } catch (err) {
    box.innerHTML = `<p class="warn small">${err.message}</p>`;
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
  verifyReturnUrl = params.get('return');
  try {
    const vr = await api(`/api/verify/request/${encodeURIComponent(id)}`);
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
      <span class="muted small">${t('id.policyLabel')}: <strong>${vr.policy}</strong></span>`;
    banner.querySelector('code').textContent = vr.origin;
    show(banner, true);

    await refreshVerifyPane();
  } catch { /* ungültige Anfrage ignorieren */ }
}

async function refreshVerifyPane() {
  const status = await api(`/api/identity/status/${encodeURIComponent(verifyProjectId)}`);
  const me = await api('/api/identity/me');
  const req = { age16: 'AgeCredential', age18: 'AgeCredential' }[verifyPolicyId];
  const match = me.credentials.find((c) => c.type === req);

  if (status.ok) {
    setMsg($('#verify-msg'), '✅ ' + t('id.alreadyVerified'), true);
    await shareVerification();
    return;
  }
  show($('#verify-need'), !match);
  show($('#verify-have'), !!match);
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
    const me = await api('/api/identity/me');
    const req = { age16: 'AgeCredential', age18: 'AgeCredential' }[verifyPolicyId];
    const cred = me.credentials.find((c) => c.type === req);
    if (!cred) return setMsg(msgEl, t('id.needCred'));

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

// ---------- Navigation ----------
function goto(name) {
  for (const pane of ['home', 'send', 'nfts', 'receive', 'settings', 'verify']) {
    show($(`#pane-${pane}`), pane === name);
  }
  // 'verify' ist ein Deep-Link-Ziel (kein Bottom-Nav-Eintrag) – keinen Tab markieren.
  $$('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.goto === name));
  if (name === 'home') refreshHome();
  if (name === 'nfts') loadNfts();
  if (name === 'settings') { loadProjects(); loadIdentity(); }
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
  });
}

async function init() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(obUrl('/sw.js')).catch(() => {});
  initLanguage();

  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => { buzz(); goto(b.dataset.goto); }));
  $('#btn-register').addEventListener('click', register);
  $('#btn-login').addEventListener('click', login);
  $('#btn-totp-login').addEventListener('click', submitLoginTotp);
  $('#btn-logout').addEventListener('click', logout);
  $('#btn-send').addEventListener('click', sendIota);
  $('#btn-nft-send').addEventListener('click', sendNft);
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
  $('#btn-verify-issue').addEventListener('click', () =>
    issueDemoCredential('#verify-birthdate', $('#verify-msg'), refreshVerifyPane));
  $('#btn-verify-present').addEventListener('click', presentVerification);
  $('#btn-verify-reject').addEventListener('click', rejectVerifyRequest);
  $('#push-toggle').addEventListener('change', onPushToggle);
  $('#sc-toggle').addEventListener('change', onSelfCustodyToggle);
  $('#net-pill').addEventListener('click', () => show($('#sheet-network'), true));
  $('#sheet-network-close').addEventListener('click', closeSheet);
  $('#sheet-network').addEventListener('click', (e) => { if (e.target === $('#sheet-network')) closeSheet(); });
  $$('.net-opt').forEach((b) => b.addEventListener('click', () => switchNetwork(b.dataset.net)));

  document.addEventListener('copy', (event) => {
    const text = fullAddressFromSelection();
    if (!text) return;
    event.preventDefault();
    event.clipboardData?.setData('text/plain', text);
    if (suppressCopyHook) return;
    toast(t('copied'));
    buzz();
  });

  const copyAddress = async () => {
    try {
      await copyText(state.address);
      toast(t('copied'));
      buzz();
    } catch {
      selectVisibleAddress();
      toast(t('copyFailed'));
    }
  };
  const copyAddressUnlessSelecting = (event) => {
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed && event.currentTarget.contains(sel.anchorNode)) return;
    copyAddress();
  };
  $('#addr-chip').addEventListener('click', copyAddressUnlessSelecting);
  $('#addr-chip').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    copyAddress();
  });
  $('#receive-address').addEventListener('click', copyAddressUnlessSelecting);
  $('#btn-copy').addEventListener('click', copyAddress);
  $('#btn-share').addEventListener('click', async () => {
    if (navigator.share) {
      try { await navigator.share({ title: t('share.title'), text: state.address }); } catch { /* cancelled */ }
    } else copyAddress();
  });

  if (!passkeySupported()) show($('#no-passkey'), true);

  stashAppLoginFromUrl();
  try {
    await ensureEmbedStorageAccess();
    const me = await api('/api/auth/me');
    if (me.user) return enterWallet(me);
  } catch { /* nicht angemeldet */ }
  maybeHandleAppLogin();
  show($('#view-auth'), true);
}

init();

// Atomic marketplace transactions: the engine supplies unsigned, simulated bytes.
async function maybeHandleIlfMarket() {
  const q = new URLSearchParams(location.search);
  if (q.get('ilf_market')) sessionStorage.setItem('ob_ilf_market', JSON.stringify({
    stage: q.get('ilf_market'), engine: q.get('engine'), return: q.get('return') }));
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem('ob_ilf_market') || 'null'); } catch { return; }
  if (!pending?.stage || !state.address) return;
  goto('send');
  const banner = $('#pay-banner'); banner.replaceChildren(); show(banner, true);
  const text = document.createElement('p'); text.textContent = 'Marktplatz-Anfrage wird geprüft…'; banner.append(text);
  let payload;
  try { payload = await api('/api/ilf/market/payload', pending); }
  catch (e) { text.textContent = e.message; return; }
  const labels = { list: 'NFT zum Verkauf im Vertrag hinterlegen', buy: 'NFT kaufen — Zahlung und Übergabe gemeinsam', cancel: 'Angebot zurückziehen — NFT zurückerhalten' };
  text.textContent = `${labels[payload.action]} (${payload.chain}). NFT: ${payload.nft_id}. Festpreis: ${Number(payload.price_nanos) / 1e9} IOTA.`;
  const button = document.createElement('button'); button.className = 'primary'; button.textContent = 'Mit Passkey bestätigen'; banner.append(button);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      let result;
      if (state.selfCustody) {
        const { keys } = await api('/api/wallet/custody');
        const out = await getPrfOutput(keys.map(k => k.credential_id));
        if (!out) throw new Error(t('sc.noprf'));
        const row = keys.find(k => k.credential_id === out.credentialId);
        if (!row) throw new Error(t('sc.nokey'));
        const seed = await unwrapSeed(row.wrapped, out.prf);
        let signatureB64;
        try { signatureB64 = await signIotaTransactionBytes(b64ToU8(payload.tx_bytes_b64), seed); }
        finally { seed.fill(0); }
        result = await api('/api/wallet/tx/submit', { txBytesB64: payload.tx_bytes_b64, signatureB64, marketStage: pending.stage, engine: pending.engine });
      } else {
        result = await confirmAndSend({ kind: 'marketplace', engine: pending.engine, stage: pending.stage }, $('#send-msg'));
      }
      if (result.status !== 'success' || !result.digest) throw new Error('Transaktion nicht erfolgreich. Im Portal den Status prüfen.');
      const url = new URL(pending.return);
      if (url.origin !== new URL(pending.engine).origin) throw new Error('Ungültiges Rückkehrziel.');
      url.searchParams.set('ob_market', pending.stage); url.searchParams.set('ob_market_digest', result.digest);
      sessionStorage.removeItem('ob_ilf_market'); location.href = url.toString();
    } catch (e) { setMsg($('#send-msg'), e.message); button.disabled = false; }
  });
}
