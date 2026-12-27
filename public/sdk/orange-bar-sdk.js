/**
 * Orange-Bar In-Game-SDK
 * ----------------------
 * Spiele binden dieses Skript ein und fordern Zahlungen an, ohne selbst
 * Wallet-Logik zu brauchen. Der Nutzer bestätigt in Orange-Bar per Passkey.
 *
 *   <script src="https://DEINE-ORANGE-BAR-DOMAIN/sdk/orange-bar-sdk.js"></script>
 *   <script>
 *     const ob = new OrangeBar('https://DEINE-ORANGE-BAR-DOMAIN');
 *     const result = await ob.requestPayment({
 *       to: '0x…',                 // Empfängeradresse des Spiels
 *       amountIota: '1.5',         // oder amountNanos: '1500000000'
 *       memo: 'Schwert des Feuers',
 *     });
 *     if (result.status === 'confirmed') { /* Item freischalten *\/ }
 *   </script>
 */
(function (global) {
  'use strict';

  const NANOS = 1000000000n;

  function toNanos({ amountNanos, amountIota }) {
    if (amountNanos != null) return BigInt(amountNanos).toString();
    const t = String(amountIota).trim().replace(',', '.');
    if (!/^\d+(\.\d{1,9})?$/.test(t)) throw new Error('Ungültiger IOTA-Betrag.');
    const [w, f = ''] = t.split('.');
    return (BigInt(w) * NANOS + BigInt(f.padEnd(9, '0'))).toString();
  }

  class OrangeBar {
    /**
     * @param {string} baseUrl  URL deiner Orange-Bar-Instanz.
     * @param {object} [opts]
     * @param {string} [opts.projectId]  Optionale Barkeeper-Projekt-ID. Bindet
     *   Zahlungen an dein Projekt (Origin-Allowlist als Schutz) und ermöglicht,
     *   dass Spieler Gas aus deiner Projekt-Station beziehen.
     */
    constructor(baseUrl, opts = {}) {
      this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
      if (!this.baseUrl) throw new Error('OrangeBar: baseUrl fehlt.');
      this.projectId = opts.projectId || null;
    }

    /** Legt serverseitig eine Zahlungsanfrage an und liefert ihre ID. */
    async createRequest({ to, amountNanos, amountIota, memo }) {
      const res = await fetch(`${this.baseUrl}/api/pay/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to, amountNanos: toNanos({ amountNanos, amountIota }), memo,
          projectId: this.projectId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
      return data.id;
    }

    /** Fragt den Status einer Zahlungsanfrage ab. */
    async getStatus(id) {
      const r = await fetch(`${this.baseUrl}/api/pay/request/${encodeURIComponent(id)}`);
      const s = await r.json();
      return { status: s.status, digest: s.txDigest || undefined };
    }

    /**
     * Fordert eine Zahlung an. Der Nutzer bestätigt in Orange-Bar per Passkey.
     * @param {object} opts
     * @param {'auto'|'popup'|'redirect'} [opts.mode='auto']
     *   - 'popup'    : Orange-Bar öffnet sich in einem Fenster (Desktop).
     *   - 'redirect' : Die aktuelle Seite navigiert zu Orange-Bar und kehrt danach
     *                  mit ?ob_pay=<id>&ob_status=… zurück (robust auf Mobil/In-App).
     *   - 'auto'     : Popup, mit automatischem Redirect-Fallback bei Blockade.
     * @param {string} [opts.returnUrl] Rückkehrziel im Redirect-Modus (Standard: aktuelle URL).
     * @returns {Promise<{status: 'confirmed'|'rejected'|'expired'|'closed', digest?: string}>}
     *   (im Redirect-Modus kehrt die Funktion nicht zurück – siehe checkReturn()).
     */
    async requestPayment(opts) {
      const { mode = 'auto', returnUrl } = opts;
      const id = await this.createRequest(opts);

      if (mode === 'redirect') return this._redirect(id, returnUrl);

      const popup = window.open(
        `${this.baseUrl}/?pay=${encodeURIComponent(id)}`,
        'orange-bar-pay',
        'width=430,height=740,menubar=no,toolbar=no'
      );
      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        if (mode === 'popup') throw new Error('Popup wurde blockiert – bitte Popups erlauben.');
        return this._redirect(id, returnUrl); // auto: Fallback
      }

      return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('message', onMessage);
          clearInterval(poll);
          resolve(result);
        };
        const onMessage = (ev) => {
          if (ev.origin !== this.baseUrl) return;
          if (ev.data && ev.data.type === 'orange-bar:payment') {
            finish({ status: ev.data.status, digest: ev.data.digest });
          }
        };
        window.addEventListener('message', onMessage);
        const poll = setInterval(async () => {
          try {
            const s = await this.getStatus(id);
            if (s.status && s.status !== 'pending') finish(s);
            else if (popup.closed) finish({ status: 'closed' });
          } catch { /* weiter versuchen */ }
        }, 1500);
      });
    }

    _redirect(id, returnUrl, param = 'pay') {
      const back = encodeURIComponent(returnUrl || window.location.href);
      window.location.href = `${this.baseUrl}/?${param}=${encodeURIComponent(id)}&return=${back}`;
      return new Promise(() => {}); // Navigation läuft; Ergebnis via checkReturn()
    }

    /**
     * Spieler per Orange-Bar anmelden (für jedes Spiel mit eigenem Projekt). Die Adresse
     * des Spiels muss im Projekt unter „Erlaubte Herkünfte“ stehen. Navigiert zur Wallet;
     * nach der Rückkehr checkLogin() aufrufen.
     * @param {object} [opts]
     * @param {string} [opts.returnUrl] Rückkehrziel (Standard: aktuelle Seite).
     */
    login({ returnUrl } = {}) {
      if (!this.projectId) throw new Error('OrangeBar: projectId fehlt.');
      const state = Array.from(global.crypto.getRandomValues(new Uint8Array(16)),
        (b) => b.toString(16).padStart(2, '0')).join('');
      window.sessionStorage.setItem('ob_login_state', state);
      window.location.href = `${this.baseUrl}/?${new URLSearchParams({
        app_login: '1', project: this.projectId, return: returnUrl || window.location.href, state,
      })}`;
    }

    /**
     * Beim Laden der Spielseite aufrufen. Räumt die URL auf.
     * @returns {null|{code: string}|{error: 'cancelled'|'state'}}
     *   code: an den EIGENEN Server schicken, der ihn mit dem Projekt-Secret bei
     *   POST /api/app-login/token einlöst (120 s gültig, einmal benutzbar).
     */
    checkLogin() {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('ob_code');
      const error = params.get('ob_error');
      if (params.get('ob_login') !== '1' || (!code && !error)) return null;
      const state = params.get('ob_state');
      const expected = window.sessionStorage.getItem('ob_login_state');
      window.sessionStorage.removeItem('ob_login_state');
      for (const k of ['ob_login', 'ob_code', 'ob_error', 'ob_state']) params.delete(k);
      const query = params.toString();
      window.history.replaceState({}, '', window.location.pathname
        + (query ? `?${query}` : '') + window.location.hash);
      // Ohne passenden state stammt der Link nicht aus diesem Browser (untergeschobener Login).
      if (!expected || state !== expected) return { error: 'state' };
      return code ? { code } : { error: 'cancelled' };
    }

    /**
     * Zur Orange-Bar navigieren, um die Wallet mit einer externen App zu verknüpfen
     * (Passkey-Bestätigung). `api` und `returnUrl` müssen auf der Orange-Bar-Instanz
     * in ORANGE_TRUSTED_APPS freigeschaltet sein.
     * @param {object} opts
     * @param {string} opts.api  Basis-URL der App-API (z. B. https://spiel.example/api).
     * @param {string} [opts.returnUrl] Callback auf der App (Standard: aktuelle Seite).
     * @param {'login'|'payout'} [opts.mode='login']  login = Challenge signieren;
     *   payout = nur Wallet-Adresse zurückgeben.
     */
    openWalletLogin({ api, returnUrl, mode = 'login' } = {}) {
      const apiBase = String(api || '').trim();
      if (!apiBase) throw new Error('OrangeBar: api fehlt.');
      const back = encodeURIComponent(returnUrl || window.location.href);
      const modeQ = mode === 'payout' ? '&mode=payout' : '';
      window.location.href =
        `${this.baseUrl}/?app_login=1&api=${encodeURIComponent(apiBase)}&return=${back}${modeQ}`;
    }

    /**
     * Nach Rückkehr von openWalletLogin() aufrufen. Liest ob_login/ob_payout-Parameter,
     * räumt die URL auf.
     * @returns {null|{ kind: 'login'|'payout', address: string, nonce?: string,
     *   signature?: string, attest?: string, exp?: string, displayName?: string }}
     */
    checkLoginReturn() {
      const params = new URLSearchParams(window.location.search);
      const isLogin = params.get('ob_login') === '1';
      const isPayout = params.get('ob_payout') === '1';
      if (!isLogin && !isPayout) return null;

      const address = params.get('ob_address') || '';
      if (!address) return null;

      const result = {
        kind: isPayout ? 'payout' : 'login',
        address,
        nonce: params.get('ob_nonce') || undefined,
        signature: params.get('ob_signature') || undefined,
        attest: params.get('ob_attest') || undefined,
        exp: params.get('ob_exp') || undefined,
        displayName: params.get('ob_display_name') || undefined,
      };

      const keys = [
        'ob_login', 'ob_payout', 'ob_address', 'ob_nonce', 'ob_signature',
        'ob_attest', 'ob_exp', 'ob_display_name',
      ];
      for (const k of keys) params.delete(k);
      const clean = window.location.pathname
        + (params.toString() ? `?${params}` : '') + window.location.hash;
      window.history.replaceState({}, '', clean);
      return result;
    }

    /**
     * Beim Zurückkehren aus dem Redirect-Modus aufrufen (z. B. beim Laden der
     * Spielseite). Liest ?ob_pay/?ob_verify & ?ob_status aus der URL, holt bei
     * Bedarf den finalen Status nach und räumt die URL auf.
     * @returns {Promise<null|{id, kind: 'pay'|'verify', status, digest?}>}
     */
    async checkReturn() {
      const params = new URLSearchParams(window.location.search);
      const payId = params.get('ob_pay');
      const verifyId = params.get('ob_verify');
      const id = payId || verifyId;
      if (!id) return null;
      const kind = payId ? 'pay' : 'verify';
      const urlStatus = params.get('ob_status');
      const urlDigest = params.get('ob_digest') || undefined;
      let result;
      try {
        result = kind === 'pay' ? await this.getStatus(id) : await this.getVerifyStatus(id);
        // Redirect sagt „confirmed“, API noch pending → kurz pollen (DB/Chain-Lag).
        if (kind === 'pay' && urlStatus === 'confirmed' && result.status === 'pending') {
          for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 400));
            result = await this.getStatus(id);
            if (result.status !== 'pending') break;
          }
          if (result.status === 'pending') {
            result = {
              status: 'confirmed',
              digest: result.digest || urlDigest,
            };
          }
        }
        if (kind === 'pay' && !result.digest && urlDigest) {
          result = { ...result, digest: urlDigest };
        }
      } catch {
        result = { status: urlStatus || 'unknown', digest: urlDigest };
      }
      // URL bereinigen, damit ein Reload nicht erneut auslöst.
      params.delete('ob_pay'); params.delete('ob_verify');
      params.delete('ob_status'); params.delete('ob_digest');
      const clean = window.location.pathname + (params.toString() ? `?${params}` : '') + window.location.hash;
      window.history.replaceState({}, '', clean);
      return { id, kind, ...result };
    }

    // ================= Identity / Verifizierung (Phase 1–2, siehe =================
    // ================= docs/IDENTITY_ARCHITECTURE.md) =============================
    //
    // HINWEIS: Läuft aktuell mit did:key + einem klar markierten Demo-Aussteller
    // (Selbstauskunft). On-Chain-DIDs, SD-JWT/BBS+-Zero-Knowledge und externe
    // eID-/KYC-Aussteller sind in Entwicklung und werden implementiert, sobald
    // das IOTA-Identity-Framework für Rebased bzw. die Aussteller veröffentlicht
    // sind. Demo-Nachweise werden auf Mainnet-Projekten serverseitig abgelehnt.

    /** Legt eine Verifizierungsanfrage an (z. B. Altersgate vor Content). */
    async createVerifyRequest({ policy }) {
      const res = await fetch(`${this.baseUrl}/api/verify/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: this.projectId || undefined, policy }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Fehler ${res.status}`);
      return data.id;
    }

    async getVerifyStatus(id) {
      const r = await fetch(`${this.baseUrl}/api/verify/request/${encodeURIComponent(id)}`);
      const s = await r.json();
      return { status: s.status };
    }

    /**
     * Fordert eine Policy-Verifizierung an (z. B. `{ policy: 'age18' }`).
     * Gleiche Popup/Redirect-Mechanik wie requestPayment.
     * @returns {Promise<{status: 'verified'|'rejected'|'expired'|'closed'}>}
     */
    async requestVerification(opts = {}) {
      const { mode = 'auto', returnUrl } = opts;
      const id = await this.createVerifyRequest(opts);

      if (mode === 'redirect') return this._redirect(id, returnUrl, 'verify');

      const popup = window.open(
        `${this.baseUrl}/?verify=${encodeURIComponent(id)}`,
        'orange-bar-verify',
        'width=430,height=740,menubar=no,toolbar=no'
      );
      if (!popup || popup.closed || typeof popup.closed === 'undefined') {
        if (mode === 'popup') throw new Error('Popup wurde blockiert – bitte Popups erlauben.');
        return this._redirect(id, returnUrl, 'verify');
      }

      return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('message', onMessage);
          clearInterval(poll);
          resolve(result);
        };
        const onMessage = (ev) => {
          if (ev.origin !== this.baseUrl) return;
          if (ev.data && ev.data.type === 'orange-bar:verify') {
            finish({ status: ev.data.status });
          }
        };
        window.addEventListener('message', onMessage);
        const poll = setInterval(async () => {
          try {
            const s = await this.getVerifyStatus(id);
            if (s.status && s.status !== 'pending') finish(s);
            else if (popup.closed) finish({ status: 'closed' });
          } catch { /* weiter versuchen */ }
        }, 1500);
      });
    }
  }

  global.OrangeBar = OrangeBar;
})(typeof window !== 'undefined' ? window : globalThis);
