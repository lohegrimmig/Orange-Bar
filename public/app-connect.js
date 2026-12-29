// Wallet-Zugang für freigegebene Apps (ORANGE_TRUSTED_APPS) im Popup. Anleitung: docs/APP_CONNECT.md.
//
//   App    öffnet  /?connect_app=1
//   Wallet → App   { type: 'orange-bar:ready' }
//   App    → Wallet { type: 'orange-bar:request', id, method, params }
//   Wallet → App   { type: 'orange-bar:response', id, result | error: { code, message } }
//
// Ohne Verbindung zum Fenster der App (Android öffnet statt des Popups die installierte Wallet) steht die
// Anfrage im Fragment: /?connect_app=1#ob=<base64url-JSON { id, method, params, returnUrl }>.
// Zurück geht es dann per Weiterleitung auf returnUrl#ob_response=<base64url-JSON>, nur zu freigegebenen Apps.
//
// Die Herkunft der App bestätigt der Browser (event.origin). Verschickt wird nur die Adresse
// oder eine Unterschrift; die Transaktion führt die App selbst aus.

const METHODS = ['connect', 'signTransaction', 'signMessage'];

/** Text einer Nachricht; null = nicht unterschreiben (kein Text oder für die Wallet selbst reserviert). */
export function readableMessage(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
  return !text.trim() || /^\s*orange-bar/i.test(text) ? null : text;
}

export const encodePayload = (value) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Anfrage aus dem Fragment; null, wenn keine gültige darin steht. Die Herkunft ist die der Rückkehr-Adresse. */
export function requestFromHash(hash) {
  if (!hash.startsWith('#ob=')) return null;
  try {
    const bytes = Uint8Array.from(atob(hash.slice(4).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const { id, method, params, returnUrl } = JSON.parse(new TextDecoder().decode(bytes));
    const url = new URL(returnUrl);
    if (typeof id !== 'string' || !METHODS.includes(method) || !/^https?:$/.test(url.protocol)) return null;
    url.hash = '';
    return { id, method, params: params || {}, origin: url.origin, returnUrl: url.href };
  } catch { return null; }
}

/** '0xabc…::pool::place_bet' → 'pool::place_bet' */
export const shortCall = (target) => target.split('::').slice(-2).join('::');

/** Letzter Namensteil eines Move-Typs ohne Typparameter. */
export const shortType = (type) => String(type).split('<')[0].split('::').pop();

/**
 * @param {object} deps
 * @param {Function} deps.api
 * @param {Function} deps.t
 * @param {Function} deps.fmtIota
 * @param {Function} deps.b64ToU8
 * @param {() => string|null} deps.getAddress
 * @param {(msg: string) => void} deps.onLoginNeeded  Hinweis auf der Anmeldeseite
 * @param {(kind: 'transaction'|'message', bytes: Uint8Array) => Promise<string>} deps.sign  mit Passkey
 */
export function createAppConnect({ api, t, fmtIota, b64ToU8, getAddress, onLoginNeeded, sign }) {
  // Eine schon offene Wallet bekommt die nächste Anfrage nur als neues Fragment.
  window.addEventListener('hashchange', () => { if (location.hash.startsWith('#ob=')) location.reload(); });
  const app = window.opener;
  const linked = app ? null : requestFromHash(location.hash);
  if ((!app && !linked) || new URLSearchParams(location.search).get('connect_app') !== '1') return { show() {} };

  let request = null; // { id, method, params, origin }
  let shown = null; // show() kommt nach der Anfrage und nach der Anmeldung, die Vorschau nur einmal
  const sheet = document.getElementById('sheet-app');
  const text = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, () => v), t(key));

  function reply(body) {
    const { id, origin, returnUrl } = request;
    request = null;
    if (!app) {
      history.replaceState({}, '', location.pathname); // „Zurück“ soll nicht noch einmal fragen
      location.href = `${returnUrl}#ob_response=${encodePayload({ id, ...body })}`;
      return;
    }
    app.postMessage({ type: 'orange-bar:response', id, ...body }, origin);
    window.close();
    sheet.classList.add('hidden'); // falls der Browser das Fenster offen lässt
  }

  function line(parent, tag, content, className = '') {
    const el = document.createElement(tag);
    el.textContent = content;
    el.className = className;
    parent.appendChild(el);
    return el;
  }

  /** Füllt die Vorschau und liefert die Funktion, die nach „Bestätigen“ das Ergebnis erzeugt. */
  async function prepare(body) {
    const { method, params } = request;
    const address = getAddress();
    if (method === 'connect') {
      line(body, 'p', address, 'wrap small');
      line(body, 'p', t('conn.connectNote'), 'muted small');
      return async () => ({ address });
    }
    if (params.address !== address) throw new Error(t('conn.otherWallet'));
    if (!(await api('/api/wallet/custody')).selfCustody) throw new Error(t('conn.selfCustody'));

    if (method === 'signMessage') {
      const bytes = b64ToU8(params.messageB64);
      const message = readableMessage(bytes);
      if (!message) throw new Error(t('conn.badMessage'));
      line(body, 'pre', message, 'conn-message small');
      return async () => ({ signatureB64: await sign('message', bytes) });
    }

    const { txBytesB64, network } = params;
    const bytes = b64ToU8(txBytesB64);
    const info = await api('/api/wallet/tx/inspect', { txBytesB64, network });
    const list = line(body, 'ul', '', 'conn-list small');
    line(list, 'li', `${t('set.network')}: ${network}`);
    for (const call of info.calls) line(list, 'li', `${t('conn.action')}: ${shortCall(call)}`).title = call;
    if (info.transfers) line(list, 'li', t('conn.transfers'));
    line(list, 'li', info.sponsored ? t('conn.gasSponsored') : `${t('conn.gas')}: ${fmtIota(info.gasNanos)} IOTA`);
    for (const { coinType, amount } of info.changes) {
      const iota = shortType(coinType) === 'IOTA' && /^0x0*2::iota::/.test(coinType);
      const value = iota ? `${fmtIota(amount)} IOTA` : `${amount} ${shortType(coinType)}`;
      line(list, 'li', `${t('conn.balance')}: ${amount.startsWith('-') ? '' : '+'}${value}`, 'conn-strong');
    }
    for (const type of info.objectsLost) line(list, 'li', `${t('conn.objectLost')}: ${shortType(type)}`, 'conn-strong');
    return async () => ({ signatureB64: await sign('transaction', bytes) });
  }

  async function show() {
    if (!request || shown === request) return;
    const current = request;
    const host = new URL(current.origin).host;
    if (!getAddress()) return onLoginNeeded(text('conn.login', { app: host }));
    shown = current;

    const body = document.getElementById('app-request-body');
    const msg = document.getElementById('app-request-msg');
    const ok = document.getElementById('app-request-ok');
    const setMsg = (value, good = false) => { msg.textContent = value; msg.className = `msg ${good ? 'ok' : 'err'}`; };
    document.getElementById('app-request-title').textContent = text(`conn.${current.method}`, { app: host });
    document.getElementById('app-request-cancel').onclick = () => reply({ error: { code: 'rejected', message: 'rejected' } });
    ok.disabled = true;
    ok.textContent = t(current.method === 'connect' ? 'conn.allow' : 'conn.sign');
    body.replaceChildren();
    setMsg('…', true);
    sheet.classList.remove('hidden');

    try {
      const run = await prepare(body);
      setMsg('');
      ok.disabled = false;
      ok.onclick = async () => {
        ok.disabled = true;
        setMsg('');
        try {
          const result = await run();
          if (request === current) reply({ result });
        } catch (err) {
          setMsg(err.name === 'NotAllowedError' ? t('send.confirmCancelled') : err.message);
          ok.disabled = false;
        }
      };
    } catch (err) {
      setMsg(err.message);
    }
  }

  if (linked) {
    void (async () => {
      const { trustedApps = [] } = await api('/api/config');
      if (trustedApps.includes(linked.origin)) {
        request = linked;
        return show();
      }
      // Nicht freigegeben: nur anzeigen, nie dorthin weiterleiten.
      document.getElementById('app-request-title').textContent = new URL(linked.origin).host;
      const msg = document.getElementById('app-request-msg');
      msg.textContent = t('app.untrusted');
      msg.className = 'msg err';
      document.getElementById('app-request-ok').classList.add('hidden');
      document.getElementById('app-request-cancel').onclick = () => sheet.classList.add('hidden');
      sheet.classList.remove('hidden');
    })().catch((err) => onLoginNeeded(err.message));
    return { show };
  }

  window.addEventListener('message', async (ev) => {
    const { type, id, method, params } = ev.data || {};
    if (ev.source !== app || type !== 'orange-bar:request' || request) return;
    if (typeof id !== 'string' || !METHODS.includes(method)) return;
    request = { id, method, params: params || {}, origin: ev.origin };
    try {
      const { trustedApps = [] } = await api('/api/config');
      if (!trustedApps.includes(ev.origin)) return reply({ error: { code: 'untrusted', message: t('app.untrusted') } });
      await show();
    } catch (err) {
      reply({ error: { code: 'failed', message: err.message } });
    }
  });
  app.postMessage({ type: 'orange-bar:ready' }, '*'); // enthält nichts Vertrauliches
  return { show };
}
