// End-to-End-Tests auf emulierten Mobilgeräten (iPhone & Android) mit
// virtuellem Passkey-Authenticator (CDP WebAuthn, User-Verification an –
// entspricht Face ID / Fingerabdruck).
//
// Aufruf:  npm run test:e2e
// Optional: CHROMIUM_PATH=/pfad/zu/chrome  SCREENSHOT_DIR=./shots
//
// Hinweis: Die Emulation nutzt Chromium mit iPhone-/Android-Viewport & -UserAgent.
// Echte Safari-/WebKit-Läufe brauchen einen Mac oder ein installiertes
// Playwright-WebKit ("npx playwright install webkit").
import { createRequire } from 'node:module';
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { createHmac } from 'node:crypto';
import { chromium } from 'playwright-core';
import { Transaction } from '@iota/iota-sdk/transactions';
import { verifyPersonalMessageSignature, verifyTransactionSignature } from '@iota/iota-sdk/verify';
import { Ed25519Keypair } from '@iota/iota-sdk/keypairs/ed25519';
import { decodeIotaPrivateKey } from '@iota/iota-sdk/cryptography';
import { totpCode } from '../../server/totp.js';
// Dieselben Übersetzungen wie die App verwenden statt harter Teiltexte –
// robust gegen Sprachwechsel (App startet standardmäßig auf Englisch).
import { t } from '../../public/i18n.js';

// ---------- Konfiguration ----------
const PORT = 18787 + Math.floor(Math.random() * 1000);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SCREENSHOT_DIR || '';
// E2E nutzt standardmäßig Custodial, weil der virtuelle WebAuthn-Authenticator oft kein PRF hat.
// Non-Custodial-Logik wird in tests/wallet-mode.test.js geprüft. OB_E2E_CUSTODIAL=0 erzwingt Non-Custodial-E2E.
// Modus: Standard custodial; Non-Custodial per `--non-custodial` (plattformunabhängig,
// auch PowerShell) oder OB_E2E_CUSTODIAL=0.
const E2E_CUSTODIAL = process.env.OB_E2E_CUSTODIAL !== '0' && !process.argv.includes('--non-custodial');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const DEVICES = {
  iphone: {
    name: 'iPhone 14 Pro (emuliert)',
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  android: {
    name: 'Pixel 7 (emuliert)',
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2.6,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
};

function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const localAppData = process.env.LOCALAPPDATA || '';
  const candidates = [
    '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
    // Windows (Chrome oder Edge – beide Chromium mit CDP-WebAuthn)
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    localAppData && join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ].filter(Boolean);
  for (const c of candidates) if (existsSync(c)) return c;
  if (process.platform === 'win32') throw new Error('Chrome/Edge nicht gefunden – CHROMIUM_PATH setzen.');
  try {
    const glob = execSync('ls -d /opt/pw-browsers/chromium-*/chrome-linux/chrome 2>/dev/null | head -1')
      .toString().trim();
    if (glob) return glob;
  } catch { /* weiter */ }
  throw new Error('Chromium nicht gefunden – CHROMIUM_PATH setzen.');
}

// ---------- Mini-Testrunner ----------
let passed = 0, failed = 0;
const results = [];
async function check(name, fn) {
  try {
    await fn();
    passed++;
    results.push(`  ✔ ${name}`);
    console.log(`  ✔ ${name}`);
  } catch (err) {
    failed++;
    results.push(`  ✘ ${name}: ${err.message}`);
    console.error(`  ✘ ${name}\n    → ${err.message}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

// ---------- Zwei fremde Apps: eine freigegeben, eine nicht ----------
const LOGIN_SECRET = 'e2e-login-secret-'.padEnd(40, 'x');
const OWNER_MESSAGE = 'ilf.action.sign.v1 e2e';
async function startApp(html = '<!doctype html><title>App</title>') {
  const calls = [];
  const app = { html, calls };
  const srv = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (pathname !== '/favicon.ico') calls.push(pathname);
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (pathname === '/.well-known/orange-bar.txt') return res.end(app.proof || '');
    if (!pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'text/html');
      return res.end(app.html);
    }
    res.setHeader('Content-Type', 'application/json');
    if (pathname === '/api/auth/wallet/challenge') return res.end(JSON.stringify({ challenge: 'Login N1', nonce: 'N1' }));
    if (pathname.startsWith('/api/mints/sign-payload/')) {
      return res.end(JSON.stringify({ txBytesFull: Buffer.from('tx von der App').toString('base64'), cardId: 'c1' }));
    }
    if (pathname.startsWith('/api/shop/orange-bar/owner-sign/')) {
      return res.end(JSON.stringify({ message_b64: Buffer.from(OWNER_MESSAGE).toString('base64') }));
    }
    res.statusCode = 404;
    return res.end('{}');
  });
  await new Promise((ok) => { srv.listen(0, 'localhost', ok); });
  return Object.assign(app, { origin: `http://localhost:${srv.address().port}`, close: () => srv.close() });
}
const friendApp = await startApp();
const evilApp = await startApp();
// Fremdes Spiel: nutzt nur SDK + eigenes Projekt, steht in keiner Server-Einstellung.
const strangerGame = await startApp(`<!doctype html><title>Spiel</title><script src="${BASE}/sdk/orange-bar-sdk.js"></script>`);

// ---------- Server starten ----------
const dataDir = mkdtempSync(join(tmpdir(), 'ob-e2e-'));
const server = spawn(process.execPath, ['server/index.js'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    ORANGE_DB_PATH: join(dataDir, 'e2e.db'),
    ORANGE_MASTER_KEY: 'ab'.repeat(32),
    ORANGE_ORIGINS: BASE,
    ORANGE_RP_ID: 'localhost',
    ORANGE_TRUSTED_APPS: `http://localhost:5173,${friendApp.origin}`,
    ORANGE_MINTLY_LOGIN_SECRET: LOGIN_SECRET,
    ORANGE_DISABLE_WATCHER: '1', // Balance-Watcher im Test aus (kein Netz)
    ORANGE_CUSTODIAL_MODE: E2E_CUSTODIAL ? '1' : '0',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));

await new Promise((resolve, reject) => {
  const t0 = Date.now();
  (async function poll() {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return resolve();
    } catch { /* noch nicht bereit */ }
    if (Date.now() - t0 > 15000) return reject(new Error('Server startet nicht.'));
    setTimeout(poll, 250);
  })();
});
console.log(`Server läuft auf ${BASE}\n`);

// ---------- Browser-Hilfen ----------
const cspViolations = [];
const browser = await chromium.launch({ executablePath: findChromium(), headless: true });

async function newDevice(device) {
  const context = await browser.newContext({ ...device, baseURL: BASE });
  const page = await context.newPage();
  // CSP-Verstöße über den ganzen Lauf sammeln (Abschluss-Check unten).
  page.on('console', (msg) => {
    if (/Content Security Policy/i.test(msg.text())) cspViolations.push(`${page.url()}: ${msg.text()}`);
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2', transport: 'internal',
      hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true,
      // PRF (hmac-secret): ohne das kann der Non-Custodial-Modus kein Wallet anlegen.
      hasPrf: true,
    },
  });
  return { context, page, cdp };
}

const shot = (page, name) => (SHOTS ? page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false }) : null);

async function registerUser(page, username) {
  await page.goto('/');
  await page.waitForSelector('#view-auth:not(.hidden)');
  await page.fill('#username', username);
  await page.click('#btn-register');
  await page.waitForSelector('#view-wallet:not(.hidden)', { timeout: 15000 });
}

// =========================================================================
console.log(`— ${DEVICES.iphone.name} —`);
const ios = await newDevice(DEVICES.iphone);
{
  const { page } = ios;

  await check('Onboarding rendert (Hero, Features, Passkey-Button)', async () => {
    await page.goto('/');
    await page.waitForSelector('#view-auth:not(.hidden)');
    assert(await page.isVisible('.hero-logo'), 'Hero-Logo fehlt');
    assert((await page.$$('.feature')).length === 3, 'Feature-Karten fehlen');
    await shot(page, 'iphone-01-onboarding');
  });

  await check('Kein horizontales Scrollen auf iPhone-Viewport', async () => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert(overflow <= 0, `Seite ${overflow}px zu breit`);
  });

  await check('PWA: Manifest, Icons, iOS-Meta-Tags, Service Worker', async () => {
    const m = await (await fetch(`${BASE}/manifest.webmanifest`)).json();
    assert(m.display === 'standalone', 'display muss standalone sein');
    assert(m.icons.length >= 3, 'Icons fehlen im Manifest');
    for (const meta of ['apple-mobile-web-app-capable', 'apple-mobile-web-app-title']) {
      assert(await page.$(`meta[name="${meta}"]`), `${meta} fehlt`);
    }
    assert(await page.$('link[rel="apple-touch-icon"]'), 'apple-touch-icon fehlt');
    assert((await fetch(`${BASE}/icons/icon-180.png`)).ok, 'icon-180.png fehlt');
    assert((await fetch(`${BASE}/sw.js`)).ok, 'Service Worker fehlt');
    const viewport = await page.getAttribute('meta[name="viewport"]', 'content');
    assert(viewport.includes('viewport-fit=cover'), 'viewport-fit=cover fehlt (iPhone-Notch)');
  });

  await check('Registrierung mit Passkey (Face-ID-Äquivalent) → Wallet', async () => {
    await registerUser(page, 'admin-ios');
    const addr = await page.textContent('#receive-address');
    assert(/^0x[0-9a-f]{64}$/.test(addr), `ungültige Adresse: ${addr}`);
    await shot(page, 'iphone-02-wallet-home');
  });

  await check('Erster registrierter Nutzer wird NICHT automatisch Admin', async () => {
    const me = await page.evaluate(async () => (await fetch('/api/auth/me')).json());
    assert(me.user && me.user.username === 'admin-ios', `unerwartete /me-Antwort: ${JSON.stringify(me)}`);
    assert(me.user.isAdmin === false, 'erster Nutzer ist Admin geworden');
  });

  await check('Fußzeile unter „Mehr“ zeigt die aktuelle Version', async () => {
    const { version } = createRequire(import.meta.url)('../../package.json');
    await page.click('.nav-btn[data-goto="settings"]');
    await page.waitForFunction((v) => document.querySelector('#legal-footer-settings')?.innerText.includes(`v${v}`), version);
    await page.locator('#legal-footer-settings').scrollIntoViewIfNeeded();
    await shot(page, 'version');
  });

  await check('Barkeeper: Projekt mit eigener Gas Station anlegen', async () => {
    await page.click('.nav-btn[data-goto="settings"]');
    await page.waitForSelector('#pane-settings:not(.hidden)');
    await page.click('#btn-new-project');
    await page.waitForSelector('#new-project-form:not(.hidden)');
    await page.fill('#np-name', 'Mein Spiel');
    // Nur diese Wallet-Origin erlauben, damit die spätere Origin-Prüfung greift.
    await page.fill('#np-origins', BASE);
    let secretShown = '';
    page.once('dialog', (d) => { secretShown = d.message(); d.accept(); });
    await page.click('#btn-create-project');
    await page.waitForFunction(() => document.querySelectorAll('#project-list .project').length === 1,
      { timeout: 15000 });
    assert(/obk_/.test(secretShown), 'Secret wurde nicht (einmalig) angezeigt');
    const station = await page.textContent('#project-list .p-station');
    assert(/^0x[0-9a-f]{64}$/.test(station), `ungültige Station-Adresse: ${station}`);
    // Projekt-ID fürs spätere Origin-/Limit-Testen merken.
    ios.projectId = (await page.textContent('#project-list .p-id')).trim();
    await shot(page, 'iphone-03-barkeeper');
  });

  await check('Barkeeper: Pro-Nutzer-Limit auf 0 setzen & speichern', async () => {
    await page.fill('#project-list .p-max', '0');
    await page.fill('#project-list .p-gas', '0.05');
    await page.click('#project-list .p-save');
    await page.waitForFunction(() =>
      /✅|Saved|Gespeichert/.test(document.querySelector('#project-list .p-msg')?.textContent || ''));
  });

  await check('Sicherheit: Pay-Request von fremder Origin wird abgelehnt (403)', async () => {
    // Node-Request: hier lässt sich der Origin-Header setzen (im Browser nicht).
    const bad = await fetch(`${BASE}/api/pay/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': 'https://evil.example' },
      body: JSON.stringify({ to: '0x' + 'ab'.repeat(32), amountNanos: '1000', projectId: ios.projectId }),
    });
    assert(bad.status === 403, `fremde Origin sollte 403 sein, war ${bad.status}`);
    const good = await fetch(`${BASE}/api/pay/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Origin': BASE },
      body: JSON.stringify({ to: '0x' + 'ab'.repeat(32), amountNanos: '1000', projectId: ios.projectId }),
    });
    assert(good.status === 200, `erlaubte Origin sollte 200 sein, war ${good.status}`);
  });

  await check('Sicherheit: Pro-Nutzer-Gas-Limit 0 → claim-gas liefert 429', async () => {
    // Zahlungsanfrage fürs Projekt anlegen (same-origin, erlaubt), dann claim.
    const payId = await page.evaluate(async (pid) => {
      const r = await fetch('/api/pay/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: '0x' + 'ab'.repeat(32), amountNanos: '1000', projectId: pid }),
      });
      return (await r.json()).id;
    }, ios.projectId);
    const status = await page.evaluate(async (id) => {
      const r = await fetch('/api/projects/claim-gas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payRequestId: id }),
      });
      return r.status;
    }, payId);
    assert(status === 429, `Erwartet 429 (Limit), war ${status}`);
  });

  await check('Netzwerk-Umschalter: testnet → devnet → mainnet (mit Warnung)', async () => {
    await page.click('#net-pill');
    await page.waitForSelector('#sheet-network:not(.hidden)');
    await shot(page, 'iphone-04-network-sheet');
    await page.click('.net-opt[data-net="devnet"]');
    await page.waitForFunction(() => document.querySelector('#net-label').textContent === 'devnet');

    let dialogText = '';
    page.once('dialog', (d) => { dialogText = d.message(); d.accept(); });
    await page.click('#net-pill');
    await page.click('.net-opt[data-net="mainnet"]');
    await page.waitForFunction(() => document.querySelector('#net-label').textContent === 'mainnet');
    assert(dialogText === t('net.mainnetWarning'), `Mainnet-Warnung fehlt oder falscher Text: ${dialogText}`);

    // zurück auf testnet für die weiteren Tests
    await page.click('#net-pill');
    await page.click('.net-opt[data-net="testnet"]');
    await page.waitForFunction(() => document.querySelector('#net-label').textContent === 'testnet');
  });

  await check('Empfangen: QR-Code der eigenen Adresse wird gerendert', async () => {
    await page.click('.nav-btn[data-goto="receive"]');
    await page.waitForSelector('#pane-receive:not(.hidden)');
    assert(await page.$('#receive-qr svg'), 'QR-SVG fehlt');
    await shot(page, 'iphone-05-receive-qr');
  });

  await check('Senden: Passkey-Bestätigung läuft bis zur Netzwerk-Ausführung', async () => {
    await page.click('.nav-btn[data-goto="send"]');
    await page.fill('#send-to', '0x' + 'ab'.repeat(32));
    await page.fill('#send-amount', '0.001');
    await page.click('#btn-send');
    await page.waitForFunction(
      ([confirming, sending, building, checking, submitting]) => {
        const txt = document.querySelector('#send-msg')?.textContent || '';
        return txt && ![confirming, sending, building, checking, submitting].some((x) => txt.includes(x));
      },
      [t('send.confirming'), t('send.sending'), t('sc.building'), t('pay.check'), t('sc.submitting')],
      { timeout: 30000 }
    );
    const msg = await page.textContent('#send-msg');
    // Ohne Internet endet der Flow mit Netzwerkfehler; mit Internet und leerem
    // Test-Wallet mit "zu wenig Guthaben" (Non-Custodial: schon beim Bauen der Tx),
    // mit Guthaben mit dem Erfolgstext.
    assert(
      msg.includes(t('send.sentDigest')) || msg.includes(t('send.insufficient'))
        || /fehlgeschlagen|failed|Guthaben|balance/i.test(msg),
      `Unerwartet: ${msg}`
    );
  });

  await check('2FA einrichten: QR + Secret, Code aktiviert die Funktion', async () => {
    await page.click('.nav-btn[data-goto="settings"]');
    await page.check('#totp-toggle');
    await page.waitForSelector('#totp-setup:not(.hidden)');
    assert(await page.$('#totp-qr svg'), '2FA-QR fehlt');
    const secret = (await page.textContent('#totp-secret')).trim();
    assert(/^[A-Z2-7]{16,}$/.test(secret), 'Secret unlesbar');
    await shot(page, 'iphone-06-2fa-setup');
    ios.totpSetupStep = Math.floor(Date.now() / 30000);
    ios.totpSetupCode = totpCode(secret, ios.totpSetupStep);
    await page.fill('#totp-code', ios.totpSetupCode);
    await page.click('#btn-totp-enable');
    await page.waitForFunction(
      (needle) => (document.querySelector('#totp-msg')?.textContent || '').includes(needle),
      t('totp.nowActive'),
      { timeout: 15000 }
    );
    ios.totpSecret = secret;
  });

  await check('Login verlangt 2FA-Code; falscher und wiederverwendeter Code werden abgelehnt', async () => {
    await page.click('#btn-logout');
    await page.waitForSelector('#view-auth:not(.hidden)');
    await page.fill('#username', 'admin-ios');
    await page.click('#btn-login');
    await page.waitForSelector('#totp-login:not(.hidden)', { timeout: 15000 });
    await shot(page, 'iphone-07-2fa-login');

    await page.fill('#totp-login-code', '000000');
    await page.click('#btn-totp-login');
    await page.waitForFunction(() =>
      document.querySelector('#totp-login-msg')?.textContent.includes('Falscher Code'));

    // Replay-Schutz: Der eben zur Einrichtung benutzte Code gilt kein zweites Mal.
    await page.fill('#totp-login-code', ios.totpSetupCode);
    await page.click('#btn-totp-login');
    await page.waitForFunction(() =>
      document.querySelector('#totp-login-msg')?.textContent.includes('Falscher Code'));

    // Code des nächsten Zeitschritts (innerhalb der ±1-Toleranz) wird angenommen.
    await page.fill('#totp-login-code', totpCode(ios.totpSecret, ios.totpSetupStep + 1));
    await page.click('#btn-totp-login');
    await page.waitForSelector('#view-wallet:not(.hidden)', { timeout: 15000 });
  });

  await check('Geräte-Liste zeigt genau einen Passkey nach Registrierung', async () => {
    await page.click('.nav-btn[data-goto="settings"]');
    await page.waitForSelector('#pane-settings:not(.hidden)');
    await page.waitForFunction(() => document.querySelectorAll('#cred-list .cred-item').length === 1);
  });

  await check('Letzten Passkey entfernen wird serverseitig verweigert (400)', async () => {
    const result = await page.evaluate(async () => {
      const list = await (await fetch('/api/auth/credentials')).json();
      const id = list.credentials[0].id;
      const r = await fetch(`/api/auth/credentials/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return { status: r.status, body: await r.json() };
    });
    assert(result.status === 400, `Erwartet 400, war ${result.status}`);
    assert(/letzte Passkey/i.test(result.body.error), `Falsche Meldung: ${result.body.error}`);
  });

  let usb;
  await check('Zweites Gerät hinzufügen → Liste zeigt zwei Passkeys', async () => {
    // Zweiter virtueller Authenticator = Backup-Gerät/Sicherheitsschlüssel.
    // Chromium erlaubt nur EINEN internen Authenticator, daher 'usb'.
    usb = await ios.cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2', transport: 'usb',
        hasResidentKey: true, hasUserVerification: true,
        isUserVerified: true, automaticPresenceSimulation: true,
        hasPrf: true, // verbleibt nach dem Entfernen-Test als einziger Passkey
      },
    });
    page.once('dialog', (d) => d.accept('iPad')); // Name-Prompt
    await page.click('#btn-add-passkey');
    await page.waitForFunction(() => document.querySelectorAll('#cred-list .cred-item').length === 2,
      { timeout: 15000 });
    await shot(page, 'iphone-09-devices');
  });

  if (!E2E_CUSTODIAL) {
    const readyIds = () => page.evaluate(async () => (await (await fetch('/api/auth/credentials')).json())
      .credentials.filter((c) => c.walletReady).map((c) => c.id));
    const message = (key) => page.waitForFunction((m) => document.querySelector('#cred-msg').textContent === m, t(key), { timeout: 10000 });
    // Der virtuelle USB-Passkey bricht Abfragen für das andere Gerät sofort ab, statt zu warten. Dann hilft: keine Berührung.
    const usbTouch = (enabled) => ios.cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId: usb.authenticatorId, enabled });
    /** Adresse und Schlüssel, die ein bestimmter Passkey öffnet. */
    const openWith = (id) => page.evaluate(async (cred) => {
      const { getPrfOutput, unwrapSeed } = await import('/prf.js');
      const { addressFromSeed } = await import('/iota-sign.js');
      const { encodePrivateKey } = await import('/wallet-key.js');
      const { keys } = await (await fetch('/api/wallet/custody')).json();
      const seed = await unwrapSeed(keys.find((k) => k.credential_id === cred).wrapped, (await getPrfOutput([cred])).prf);
      return { address: await addressFromSeed(seed), key: encodePrivateKey(seed) };
    }, id);
    let ids, own;

    await check('Zweites Gerät: abgelehnte Abfrage lässt sich fortsetzen, danach öffnet es dasselbe Wallet', async () => {
      await message('cred.enrollMore');
      assert((await readyIds()).length === 1, 'zu früh freigeschaltet');
      await page.locator('#cred-list').scrollIntoViewIfNeeded();
      await shot(page, 'device-locked');
      await usbTouch(false);
      await page.click('.cred-enroll');
      await message('cred.enrolled');
      ids = await readyIds();
      assert(ids.length === 2, `freigeschaltet: ${ids.length}`);
      own = await openWith(ids[0]);
      await usbTouch(true);
      const second = await openWith(ids[1]);
      assert(own.address === await page.textContent('#receive-address') && second.key === own.key, 'anderes Wallet');
    });

    await check('Älteres zweites Gerät: einziger Wallet-Passkey bleibt, Freischalten mit privatem Schlüssel', async () => {
      // Zustand vor v1.7.1 nachstellen: Passkey ist da, sein Wallet-Schlüssel fehlt.
      const { default: Database } = await import('better-sqlite3');
      const file = new Database(join(dataDir, 'e2e.db'));
      file.prepare('DELETE FROM self_custody_keys WHERE credential_id = ?').run(ids[1]);
      file.close();
      await page.click('.nav-btn[data-goto="settings"]');
      await page.waitForSelector('.cred-enroll');
      page.once('dialog', (d) => d.accept());
      await page.click('#cred-list .cred-item:not(:has(.cred-enroll)) .cred-del');
      await page.waitForFunction(() => /Nur dieser Passkey/.test(document.querySelector('#cred-msg').textContent));
      await page.click('#enroll-key summary');
      await page.fill('#enroll-key-input', new Ed25519Keypair().getSecretKey());
      await page.click('.cred-enroll');
      await message('cred.wrongKey');
      await page.fill('#enroll-key-input', own.key);
      await page.click('.cred-enroll');
      await message('cred.enrolled');
      assert((await openWith(ids[1])).key === own.key, 'anderes Wallet');
      assert(await page.inputValue('#enroll-key-input') === '', 'Schlüssel steht noch im Feld');
    });
  }

  await check('Eines von zwei Geräten entfernen → Liste zeigt wieder eines', async () => {
    page.once('dialog', (d) => d.accept()); // confirm()
    await page.click('#cred-list .cred-item .cred-del');
    await page.waitForFunction(() => document.querySelectorAll('#cred-list .cred-item').length === 1,
      { timeout: 15000 });
  });
}

// ---------- Fremdes Spiel: Login über ein Projekt, ohne Server-Eintrag ----------
console.log('\n— Fremdes Spiel —');
{
  const { project, secret } = await ios.page.evaluate(async (origin) => (await fetch('/api/projects', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Mintly Lab', allowedOrigins: [origin] }),
  })).json(), strangerGame.origin);
  const redeem = (body) => fetch(`${BASE}/api/app-login/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: project.id, secret, ...body }),
  });
  const { page } = await newDevice(DEVICES.iphone);
  page.setDefaultTimeout(10000);
  const strangerPay = [];
  page.on('request', (r) => {
    const m = /\/api\/pay\/request\/([0-9a-f-]{36})/.exec(r.url());
    if (m) strangerPay.push(m);
  });
  const startLogin = async () => {
    await page.goto(`${strangerGame.origin}/spiel?level=3`);
    await page.evaluate(([base, projectId]) => { new window.OrangeBar(base, { projectId }).login(); }, [BASE, project.id]);
    await page.waitForURL((u) => u.origin === BASE);
  };
  const backInGame = async () => {
    await page.waitForURL((u) => u.origin === strangerGame.origin);
    return page.evaluate((base) => new window.OrangeBar(base).checkLogin(), BASE);
  };

  await check('Neuer Spieler: Wallet anlegen, bestätigen, angemeldet zurück im Spiel', async () => {
    await startLogin();
    await page.waitForSelector('#view-auth:not(.hidden)');
    await page.fill('#username', 'fremdspieler');
    await page.click('#btn-register');
    await page.waitForSelector('#btn-app-login');
    const text = await page.textContent('#app-login-banner');
    assert(text.includes(new URL(strangerGame.origin).host), 'geprüfte Adresse fehlt');
    await page.waitForTimeout(500);
    assert(new URL(page.url()).origin === BASE, 'Passkey ohne Tipp gestartet');
    await shot(page, 'iphone-11-fremdes-spiel');
    const { address } = await page.evaluate(async () => (await fetch('/api/auth/me')).json());
    await page.click('#btn-app-login');
    const back = await backInGame();
    assert(back?.code, JSON.stringify(back));
    assert(page.url() === `${strangerGame.origin}/spiel?level=3`, `URL nicht aufgeräumt: ${page.url()}`);
    assert((await redeem({ code: back.code, secret: 'falsch' })).status === 401, 'falsches Secret akzeptiert');
    const ok = await redeem({ code: back.code });
    assert(ok.status === 200 && (await ok.json()).address === address, 'falsche Adresse');
    assert((await redeem({ code: back.code })).status === 400, 'Code zweimal benutzbar');
  });

  await check('Ablehnen führt ohne Anmeldung zurück ins Spiel', async () => {
    await startLogin();
    await page.click('#btn-app-login-cancel');
    const back = await backInGame();
    assert(back?.error === 'cancelled' && !back.code, JSON.stringify(back));
  });

  await check('Sicherheit: untergeschobener Login-Link wird vom SDK verworfen', async () => {
    await page.goto(`${strangerGame.origin}/?ob_login=1&ob_code=fremd&ob_state=${'x'.repeat(32)}`);
    const back = await page.evaluate((base) => new window.OrangeBar(base).checkLogin(), BASE);
    assert(back?.error === 'state', JSON.stringify(back));
  });

  await check('Sicherheit: nicht eingetragene Adresse bekommt keinen Login-Button', async () => {
    await page.goto(`${BASE}/?${new URLSearchParams({
      app_login: '1', project: project.id, return: `${evilApp.origin}/`, state: 'x'.repeat(32),
    })}`);
    await page.waitForSelector('#btn-app-login-cancel');
    assert((await page.$('#btn-app-login')) === null, 'Login-Button angezeigt');
    await page.click('#btn-app-login-cancel');
    await page.waitForTimeout(300);
    assert(new URL(page.url()).origin === BASE, `weitergeleitet nach ${page.url()}`);
  });
  await check('Anleitung: kopierter Code meldet Spieler an und startet eine Zahlung', async () => {
    const shop = '0x' + 'cd'.repeat(32);
    await ios.page.goto('/');
    await ios.page.waitForSelector('#view-wallet:not(.hidden)');
    await ios.page.click('.nav-btn[data-goto="settings"]');
    await ios.page.click(`a.p-code[href$="${project.id}"]`);
    await ios.page.waitForSelector('[data-code="pay"] pre');
    await ios.page.fill('#address', shop);
    await shot(ios.page, 'iphone-12-einbinden');
    const code = await ios.page.evaluate(() => Object.fromEntries(
      [...document.querySelectorAll('[data-code]')].map((b) => [b.dataset.code, b.querySelector('pre').textContent])));
    const overflow = await ios.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `Anleitung ${overflow}px zu breit`);
    await ios.page.goto('/');

    // Die Server-Teile laufen mit einem Mini-Express, die Seiten-Teile im Spiel.
    const routes = {};
    new Function('app', 'express', 'process', `${code.loginServer}\n${code.payServer}`)(
      { post: (path, _json, fn) => { routes[path] = fn; } }, { json: () => null }, { env: { ORANGE_BAR_SECRET: secret } });
    const call = async (path, body) => {
      const out = { status: 200, session: {} };
      await routes[path]({ body, session: out.session }, { sendStatus: (n) => { out.status = n; }, json: () => {} });
      return out;
    };
    let login = null;
    strangerGame.html = `<!doctype html>${code.base}${code.login}${code.pay}`;
    await page.route(`${strangerGame.origin}/orange-login`, async (route) => {
      login = await call('/orange-login', route.request().postDataJSON());
      return route.fulfill({ status: login.status, body: '{}' });
    });
    await page.goto(`${strangerGame.origin}/laden`);
    await page.click('#ob-login');
    await page.click('#btn-app-login');
    await page.waitForURL((u) => u.origin === strangerGame.origin);
    for (let i = 0; i < 50 && !login; i++) await page.waitForTimeout(100);
    const { address } = await (await page.context().request.get(`${BASE}/api/auth/me`)).json();
    assert(login?.status === 200 && login.session.wallet === address, JSON.stringify(login));

    await page.waitForSelector('#ob-buy');
    await page.click('#ob-buy');
    await page.waitForURL((u) => u.origin === BASE);
    await page.waitForFunction((to) => document.querySelector('#send-to')?.value === to, shop);
    const [, payId] = strangerPay.at(-1);
    assert((await call('/orange-paid', { id: payId })).status === 402, 'unbezahlte Ware herausgegeben');
    // Status wie nach einer echten Zahlung – ohne Netzwerk nur so prüfbar.
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (...a) => {
      const body = await (await realFetch(...a)).json();
      return Response.json({ ...body, status: 'confirmed' });
    };
    try {
      assert((await call('/orange-paid', { id: payId })).status === 200, 'bezahlte Ware verweigert');
      assert((await call('/orange-paid', { id: payId })).status === 402, 'Zahlung zweimal eingelöst');
    } finally { globalThis.fetch = realFetch; }
  });

  await check('App-Liste: Spiel trägt sich selbst ein, andere sehen und melden es', async () => {
    await ios.page.goto('/');
    await ios.page.click('.nav-btn[data-goto="settings"]');
    const card = ios.page.locator('.project', { hasText: project.id });
    await page.goto(`${BASE}/`);
    await page.click('.nav-btn[data-goto="apps"]');
    await page.waitForSelector('#apps-list > *');
    assert(await page.locator('.app-card').count() === 0, 'ohne Häkchen ist etwas in der Liste');
    assert(!(await card.locator('.l-on').isChecked()), 'Häkchen ist nicht standardmäßig aus');
    assert(await card.locator('.l-form').isHidden(), 'Formular ohne Häkchen sichtbar');
    await card.locator('.l-on').click();
    await card.locator('.p-listing').scrollIntoViewIfNeeded();
    await shot(ios.page, 'haekchen');
    const outside = await card.evaluate((c) => [...c.querySelectorAll('button')]
      .filter((b) => b.getBoundingClientRect().right > c.getBoundingClientRect().right).map((b) => b.textContent));
    assert(!outside.length, `Knöpfe ragen aus der Karte: ${outside}`);
    await ios.page.waitForFunction((id) => [...document.querySelectorAll('.project')]
      .find((e) => e.textContent.includes(id))?.querySelector('.l-url').value, project.id);
    await card.locator('.l-desc').fill('<b>Bestes</b> Spiel');
    await card.locator('.l-save').click();
    await card.locator('.l-msg', { hasText: 'orange-bar.txt' }).waitFor();
    strangerGame.proof = `${project.id}\n`;
    await card.locator('.l-save').click();
    await card.locator('.l-msg', { hasText: '✅' }).waitFor();

    await page.goto(`${BASE}/`);
    await page.click('.nav-btn[data-goto="apps"]');
    const app = page.locator('.app-card', { hasText: new URL(strangerGame.origin).host });
    await app.waitFor();
    await shot(page, 'iphone-13-apps');
    assert((await app.textContent()).includes('<b>Bestes</b> Spiel'), 'Beschreibung als HTML gerendert');
    assert((await app.locator('a.app-open').getAttribute('href')) === `${strangerGame.origin}/`, 'falscher Link');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `App-Liste ${overflow}px zu breit`);
    await app.locator('button').click();
    await page.waitForFunction((txt) => document.querySelector('#toast')?.textContent === txt, t('apps.reported'));

    await card.locator('.l-on').click();
    await card.locator('.l-msg', { hasText: t('apps.nowSecret') }).waitFor();
    await page.click('.nav-btn[data-goto="home"]');
    await page.click('.nav-btn[data-goto="apps"]');
    await app.waitFor({ state: 'detached' });
  });

  await page.context().close();
  // Spätere Tests arbeiten mit dem ersten Projekt des Kontos.
  await ios.page.evaluate((id) => fetch(`/api/projects/${id}`, { method: 'DELETE' }), project.id);
}

// Konto für „Andere Apps“ – hier angelegt, weil später das Rate-Limit greift.
// ---------- Schlüssel mit der IOTA Wallet teilen ----------
if (!E2E_CUSTODIAL) {
  const { context, page } = await newDevice(DEVICES.android);
  const pair = new Ed25519Keypair();
  const sent = [];
  page.on('request', (r) => sent.push(r.url() + (r.postData() || '')));
  page.on('dialog', (d) => d.accept());

  await check('Import: falscher Schlüssel legt kein Konto an, richtiger ergibt dieselbe Adresse', async () => {
    await page.goto('/');
    await page.fill('#username', 'importiert');
    await page.click('#import-key summary');
    await page.fill('#import-key-input', pair.toIotaAddress());
    await page.click('#btn-register');
    await page.waitForFunction((m) => document.querySelector('#auth-msg').textContent === m, t('key.badFormat'));
    assert(!sent.some((r) => r.includes('/register/options')), 'Konto trotz falschem Schlüssel begonnen');
    await page.fill('#import-key-input', pair.getSecretKey());
    await page.waitForFunction((a) => document.querySelector('#import-key-msg').textContent.includes(a), pair.toIotaAddress());
    await shot(page, 'key-import');
    await page.click('#btn-register');
    await page.waitForSelector('#view-wallet:not(.hidden)', { timeout: 15000 });
    assert(await page.textContent('#receive-address') === pair.toIotaAddress(), 'andere Adresse');
    assert(await page.inputValue('#import-key-input') === '', 'Schlüssel steht noch im Feld');
  });

  await check('Export: Schlüssel erscheint nach Passkey, passt zum SDK und ging nie an den Server', async () => {
    await page.click('.tab[data-goto="settings"], [data-goto="settings"]');
    await page.waitForSelector('#btn-export-key');
    await page.click('#btn-export-key');
    await page.waitForSelector('#export-key-box:not(.hidden)');
    assert(await page.textContent('#export-key-value') === pair.getSecretKey(), 'falscher Schlüssel');
    await page.locator('#export-key').scrollIntoViewIfNeeded();
    await shot(page, 'key-export');
    await page.click('#btn-export-key-hide');
    assert(await page.textContent('#export-key-value') === '', 'Schlüssel bleibt stehen');
    const seed = decodeIotaPrivateKey(pair.getSecretKey()).secretKey;
    const forms = [pair.getSecretKey(), Buffer.from(seed).toString('hex'), Buffer.from(seed).toString('base64')];
    assert(!sent.some((r) => forms.some((f) => r.includes(f) || r.includes(encodeURIComponent(f)))), 'Schlüssel an den Server geschickt');
  });
  await context.close();

  await check('Import: schon vergebenes Wallet wird verständlich abgelehnt', async () => {
    const second = await newDevice(DEVICES.android);
    await second.page.goto('/');
    await second.page.fill('#username', 'importiert2');
    await second.page.click('#import-key summary');
    await second.page.fill('#import-key-input', pair.getSecretKey());
    await second.page.click('#btn-register');
    await second.page.waitForFunction(() => /schon ein Konto/.test(document.querySelector('#auth-msg').textContent));
    // Feld leeren und noch einmal bestätigen: Das Konto bekommt ein eigenes Wallet.
    await second.page.fill('#import-key-input', '');
    await second.page.click('#btn-wallet-setup');
    await second.page.waitForSelector('#view-wallet:not(.hidden)', { timeout: 15000 });
    assert(await second.page.textContent('#receive-address') !== pair.toIotaAddress(), 'fremde Adresse');
    await second.context.close();
  });

  await check('PC ohne PRF: Hinweis auf die IOTA Wallet, kein Import; am Handy kein Hinweis', async () => {
    for (const [device, hint] of [[{ viewport: { width: 1200, height: 900 } }, true], [DEVICES.android, false]]) {
      const pc = await browser.newContext({ ...device, baseURL: BASE });
      await pc.addInitScript(() => { PublicKeyCredential.getClientCapabilities = async () => ({ 'extension:prf': false }); });
      const p = await pc.newPage();
      await p.goto('/');
      await p.waitForSelector('.prf-status--no');
      assert(await p.isVisible('#iota-wallet-hint a') === hint, `Hinweis falsch (PC: ${hint})`);
      assert(!await p.isVisible('#import-key'), 'Import trotz fehlendem PRF');
      if (hint) { await p.locator('#iota-wallet-hint').scrollIntoViewIfNeeded(); await shot(p, 'pc-hint'); }
      await pc.close();
    }
  });
}

const appUser = E2E_CUSTODIAL ? null : await newDevice(DEVICES.iphone);
if (appUser) await registerUser(appUser.page, 'appnutzer');

// ---------- App-Zugang im Popup (?connect_app=1) ----------
if (!E2E_CUSTODIAL) {
  const { context, page } = await newDevice(DEVICES.iphone);
  // Fenster offen lassen: Der virtuelle Passkey hängt am Fenster, die nächste Anfrage nutzt es wieder.
  await context.addInitScript(() => { window.close = () => {}; });
  let popup;
  /** Stellt eine Anfrage wie die App; das Ergebnis liegt danach in window.answer. */
  const ask = async (method, params = {}) => {
    const opened = popup ? null : context.waitForEvent('page');
    await page.evaluate(([base, m, p]) => {
      window.answer = null;
      window.onmessage = (ev) => {
        if (ev.origin !== base) return;
        if (ev.data.type === 'orange-bar:ready') ev.source.postMessage({ type: 'orange-bar:request', id: 'r1', method: m, params: p }, base);
        if (ev.data.type === 'orange-bar:response') window.answer = ev.data;
      };
      window.open(`${base}/?connect_app=1&t=${Math.random()}`, 'orange-bar');
    }, [BASE, method, params]);
    if (opened) popup = await opened;
  };
  const answer = async () => (await page.waitForFunction(() => window.answer, null, { timeout: 10000 })).jsonValue();
  const confirm = async () => {
    await popup.waitForSelector('#app-request-ok:not([disabled])', { timeout: 10000 });
    await popup.click('#app-request-ok');
  };
  let address;

  await check('App-Zugang: neues Konto im Popup anlegen, dann Adresse freigeben', async () => {
    await page.goto(friendApp.origin);
    await ask('connect');
    const cdp = await context.newCDPSession(popup);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
      isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true,
    } });
    const host = new URL(friendApp.origin).host;
    await popup.waitForFunction((h) => document.querySelector('#auth-msg')?.textContent.includes(h), host);
    await popup.fill('#username', 'popup-nutzer');
    await popup.click('#btn-register');
    await popup.waitForSelector('#sheet-app:not(.hidden)', { timeout: 15000 });
    assert((await popup.textContent('#app-request-title')).includes(host), 'App wird nicht genannt');
    await shot(popup, 'app-connect');
    await confirm();
    address = (await answer()).result.address;
    assert(address === await popup.textContent('#receive-address'), 'falsche Adresse');
  });

  await check('App-Zugang: Transaktion wird gezeigt und gültig unterschrieben', async () => {
    const tx = new Transaction();
    tx.moveCall({ target: `0x${'1'.repeat(64)}::pool::place_bet` });
    tx.setSender(address);
    tx.setGasPrice(1000);
    tx.setGasBudget(5_000_000);
    tx.setGasPayment([{ objectId: `0x${'c'.repeat(64)}`, version: '3', digest: '1'.repeat(32) }]);
    const bytes = await tx.build();
    // Kein Netz im Test; die echte Prüfung steht in tests/tx-inspect.test.js.
    await popup.route('**/api/wallet/tx/inspect', (r) => r.fulfill({ json: {
      calls: ['0x1::pool::place_bet'], transfers: false, sponsored: false, gasNanos: '1500000',
      changes: [{ coinType: '0x2::iota::IOTA', amount: '-1500000' }], objectsLost: [],
    } }));
    await ask('signTransaction', { address, network: 'testnet', txBytesB64: Buffer.from(bytes).toString('base64') });
    await popup.waitForSelector('#app-request-ok:not([disabled])');
    const shown = await popup.textContent('#app-request-body');
    assert(shown.includes('pool::place_bet') && shown.includes('-0,0015 IOTA'), `Vorschau: ${shown}`);
    assert(await popup.locator('#app-request-body ul').count() === 1, 'Vorschau erscheint mehrfach');
    await shot(popup, 'app-sign');
    await confirm();
    const key = await verifyTransactionSignature(bytes, (await answer()).result.signatureB64);
    assert(key.toIotaAddress() === address, 'Unterschrift gehört nicht zur Wallet');
  });

  await check('App-Zugang: Text unterschreiben; Nachrichten der Wallet selbst sind gesperrt', async () => {
    const b64 = (s) => Buffer.from(s).toString('base64');
    await ask('signMessage', { address, messageB64: b64('Hallo Runde') });
    await confirm();
    const key = await verifyPersonalMessageSignature(new TextEncoder().encode('Hallo Runde'), (await answer()).result.signatureB64);
    assert(key.toIotaAddress() === address, 'Unterschrift gehört nicht zur Wallet');
    await ask('signMessage', { address, messageB64: b64('Orange-Bar x402 payment\nnonce:1') });
    await popup.waitForFunction((m) => document.querySelector('#app-request-msg')?.textContent === m, t('conn.badMessage'));
    assert(await popup.isDisabled('#app-request-ok'), 'Bestätigen ist möglich');
    await popup.click('#app-request-cancel');
    assert((await answer()).error.code === 'rejected', 'Ablehnen kommt nicht an');
  });

  await check('Sicherheit: App-Zugang für nicht freigegebene App wird abgelehnt', async () => {
    await page.goto(evilApp.origin);
    await ask('connect');
    assert((await answer()).error.code === 'untrusted', 'fremde App wurde bedient');
  });

  // Installierte Wallet auf Android: kein window.opener, Anfrage im Fragment, Rückkehr per Weiterleitung.
  const linked = (app, method, params) => `/?connect_app=1#ob=${Buffer.from(JSON.stringify({
    id: 'r2', method, params, returnUrl: `${app.origin}/runde?x=1`,
  })).toString('base64url')}`;
  const cdpUser = appUser.page;

  await check('App-Zugang ohne Popup: Anfrage wird gezeigt und führt zurück zur App', async () => {
    await cdpUser.goto(linked(friendApp, 'connect'));
    await cdpUser.waitForSelector('#app-request-ok:not([disabled])');
    const own = await cdpUser.textContent('#receive-address');
    // Zweite Anfrage an die schon offene Wallet: Es ändert sich nur das Fragment.
    const message = Buffer.from('Grüße').toString('base64');
    await cdpUser.evaluate((u) => { location.href = u; }, linked(friendApp, 'signMessage', { address: own, messageB64: message }));
    await cdpUser.waitForSelector('.conn-message');
    await cdpUser.click('#app-request-ok');
    await cdpUser.waitForURL((u) => u.origin === friendApp.origin);
    const u = new URL(cdpUser.url());
    assert(u.pathname + u.search === '/runde?x=1', `falsche Seite: ${u}`);
    const { id, result } = JSON.parse(Buffer.from(u.hash.replace('#ob_response=', ''), 'base64url'));
    const key = await verifyPersonalMessageSignature(new TextEncoder().encode('Grüße'), result.signatureB64);
    assert(id === 'r2' && key.toIotaAddress() === own, 'falsche Antwort');
  });

  await check('Sicherheit: ohne Popup keine Weiterleitung zu nicht freigegebener App', async () => {
    await cdpUser.goto(linked(evilApp, 'connect'));
    await cdpUser.waitForFunction((m) => document.querySelector('#app-request-msg')?.textContent === m, t('app.untrusted'));
    assert(!await cdpUser.isVisible('#app-request-ok'), 'Bestätigen ist möglich');
    await cdpUser.click('#app-request-cancel');
    assert(new URL(cdpUser.url()).origin === BASE, 'weitergeleitet');
  });
  await context.close();
}

// =========================================================================
console.log(`\n— ${DEVICES.android.name} —`);
const android = await newDevice(DEVICES.android);
{
  const { page } = android;

  await check('Registrierung zweiter Nutzer auf Android (Fingerprint-Äquivalent)', async () => {
    await registerUser(page, 'spieler-android');
    await shot(page, 'android-01-wallet-home');
  });

  await check('Zweiter Nutzer sieht KEINE fremden Projekte (Mandanten-Trennung)', async () => {
    await page.click('.nav-btn[data-goto="settings"]');
    await page.waitForSelector('#pane-settings:not(.hidden)');
    // Barkeeper-Karte ist für alle da, aber die Projektliste ist leer –
    // das Projekt des iPhone-Nutzers darf hier nicht auftauchen.
    await page.waitForFunction(() => document.querySelector('#project-list') !== null);
    const count = await page.evaluate(async () => (await (await fetch('/api/projects')).json()).projects.length);
    assert(count === 0, `fremde Projekte sichtbar: ${count}`);
  });

  await check('Kein horizontales Scrollen auf Android-Viewport', async () => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    assert(overflow <= 0, `Seite ${overflow}px zu breit`);
  });

  await check('i18n: Sprachwechsel ändert die sichtbaren Texte (DE↔EN↔AR-RTL)', async () => {
    await page.selectOption('#lang-select', 'de');
    assert((await page.textContent('.nav-btn[data-goto="send"] span')) === 'Senden', 'DE fehlgeschlagen');
    await page.selectOption('#lang-select', 'en');
    assert((await page.textContent('.nav-btn[data-goto="send"] span')) === 'Send', 'EN fehlgeschlagen');
    // Arabisch schaltet auf RTL um.
    await page.selectOption('#lang-select', 'ar');
    assert((await page.getAttribute('html', 'dir')) === 'rtl', 'RTL nicht gesetzt');
    await page.selectOption('#lang-select', 'en'); // zurück für weitere Checks
    await shot(page, 'android-04-i18n');
  });

  await check('In-Game-Zahlungsanfrage füllt das Sendeformular (mit Banner)', async () => {
    const pr = await page.evaluate(async (addr) => {
      const r = await fetch('/api/pay/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: addr, amountNanos: '1500000000', memo: 'Schwert des Feuers' }),
      });
      return r.json();
    }, '0x' + 'cd'.repeat(32));
    await page.goto(`/?pay=${pr.id}`);
    await page.waitForSelector('#pay-banner:not(.hidden)');
    assert((await page.inputValue('#send-amount')) === '1.5', 'Betrag nicht vorausgefüllt');
    assert((await page.inputValue('#send-to')).startsWith('0xcd'), 'Adresse nicht vorausgefüllt');
    await shot(page, 'android-02-pay-request');
  });

  await check('Redirect-Modus: Ablehnen leitet mit ob_status zurück zum Spiel', async () => {
    const pr = await page.evaluate(async (addr) => {
      const r = await fetch('/api/pay/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: addr, amountNanos: '500000000', memo: 'Trank' }),
      });
      return r.json();
    }, '0x' + 'ef'.repeat(32));
    const ret = `${BASE}/demo/game.html`;
    await page.goto(`/?pay=${pr.id}&return=${encodeURIComponent(ret)}`);
    await page.waitForSelector('#btn-pay-reject');
    await page.click('#btn-pay-reject');
    // Erwartung: Rückleitung auf die Spielseite mit ob_pay & ob_status=rejected,
    // die checkReturn() dann liest und aus der URL entfernt.
    await page.waitForURL(/\/demo\/game\.html/, { timeout: 10000 });
    await page.waitForFunction(() =>
      document.querySelector('#status')?.textContent.includes('rejected'), { timeout: 10000 });
    const url = page.url();
    assert(!/ob_pay=/.test(url), `checkReturn hat URL nicht bereinigt: ${url}`);
    await shot(page, 'android-03-redirect-return');
  });

  await check('Kein Open Redirect: fremdes return-Ziel wird ignoriert', async () => {
    const mk = () => page.evaluate(async (addr) => {
      const r = await fetch('/api/pay/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: addr, amountNanos: '100000000', memo: 'Phish' }),
      });
      return r.json();
    }, '0x' + 'ab'.repeat(32));
    const evil = 'https://boese.example/login';
    // 1) Bereits abgelehnte Anfrage: früher sofortige Weiterleitung ohne Klick.
    const done = await mk();
    await page.evaluate((id) => fetch(`/api/pay/request/${id}/reject`, { method: 'POST' }), done.id);
    await page.goto(`/?pay=${done.id}&return=${encodeURIComponent(evil)}`);
    await page.waitForTimeout(1500);
    assert(new URL(page.url()).origin === BASE, `weitergeleitet nach ${page.url()}`);
    // 2) Offene Anfrage ablehnen: kein Zurück-Button, keine Weiterleitung.
    const open = await mk();
    await page.goto(`/?pay=${open.id}&return=${encodeURIComponent(evil)}`);
    await page.waitForSelector('#btn-pay-reject');
    assert(!(await page.$('#btn-pay-back-app')), 'Zurück-Button für fremdes Ziel angezeigt');
    await page.click('#btn-pay-reject');
    await page.waitForTimeout(2500);
    assert(new URL(page.url()).origin === BASE, `weitergeleitet nach ${page.url()}`);
    // 3) Server meldet das Ziel als abgelehnt.
    const r = await page.evaluate(async ([id, ret]) =>
      (await fetch(`/api/pay/request/${id}?return=${encodeURIComponent(ret)}`)).json(), [open.id, evil]);
    assert(r.returnUrl === null && r.returnRejected === true, JSON.stringify(r));
    await page.goto(`${BASE}/demo/game.html`); // Folge-Test erwartet die Spielseite
  });

  await check('SDK checkReturn() liefert null ohne ob_pay-Parameter', async () => {
    const r = await page.evaluate(async () => {
      const ob = new OrangeBar(location.origin);
      return ob.checkReturn();
    });
    assert(r === null, `Erwartet null, war ${JSON.stringify(r)}`);
  });

}

// =========================================================================
console.log('\n— Barkeeper: Gas-Bezug & Protokoll (iPhone) —');
{
  const { page } = ios;
  await check('Limit auf 1 setzen → claim versucht Auszahlung & wird protokolliert', async () => {
    // goto('settings') löst im Hintergrund ein loadProjects() aus, das die
    // Projektkarte NEU rendert (ersetzt das DOM). Erst nach Abschluss dieses
    // Re-Renders interagieren (erkennbar am aktualisierten loadedAt-Zeitstempel),
    // sonst könnte ein spät eintreffendes Re-Render das gerade ausgefüllte
    // Formular überschreiben.
    const before = await page.getAttribute('#project-list', 'data-loaded-at').catch(() => null);
    await page.click('.nav-btn[data-goto="settings"]');
    await page.waitForFunction(
      (prev) => document.querySelector('#project-list')?.dataset.loadedAt &&
        document.querySelector('#project-list').dataset.loadedAt !== prev,
      before,
      { timeout: 15000 }
    );
    await page.waitForSelector('#project-list .p-max');
    await page.fill('#project-list .p-max', '1');
    await page.click('#project-list .p-save');
    // Auf die tatsächlich persistierte Änderung warten (nicht auf die Toast-Meldung,
    // die von einer früheren Speicherung bereits denselben Text zeigen könnte).
    await page.waitForFunction(
      (pid) => fetch('/api/projects').then((r) => r.json()).then(
        (d) => d.projects.find((p) => p.id === pid)?.maxGrantsPerUser === 1
      ),
      ios.projectId,
      { timeout: 15000 }
    );

    // Zahlungsanfrage fürs Projekt + Gas beziehen. Ohne Internet endet die
    // On-Chain-Auszahlung mit 502, der Versuch wird aber protokolliert.
    const payId = await page.evaluate(async (pid) => {
      const r = await fetch('/api/pay/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: '0x' + 'ab'.repeat(32), amountNanos: '1000', projectId: pid }),
      });
      return (await r.json()).id;
    }, ios.projectId);
    const claimStatus = await page.evaluate(async (id) => {
      const r = await fetch('/api/projects/claim-gas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payRequestId: id }),
      });
      return r.status;
    }, payId);
    assert([200, 502].includes(claimStatus), `Claim-Status unerwartet: ${claimStatus}`);

    const grants = await page.evaluate(async (pid) =>
      (await (await fetch(`/api/projects/${pid}/grants`)).json()).grants, ios.projectId);
    assert(grants.length >= 1, 'Kein Gas-Bezug protokolliert');
    await shot(page, 'iphone-08-barkeeper-log');
  });
}

// =========================================================================
console.log('\n— Härtetests (API) —');
{
  await check('Rate-Limit greift auf Auth-Endpunkten (429)', async () => {
    let limited = false;
    for (let i = 0; i < 40; i++) {
      const r = await fetch(`${BASE}/api/auth/login/options`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      if (r.status === 429) { limited = true; break; }
    }
    assert(limited, 'Kein 429 nach 40 Versuchen');
  });

  await check('Wallet-API ohne Session liefert 401', async () => {
    const r = await fetch(`${BASE}/api/wallet/summary`);
    assert(r.status === 401, `Erwartet 401, war ${r.status}`);
  });

  await check('Ungültige Zieladresse wird abgelehnt (400)', async () => {
    // Custodial: Server bereitet vor (tx/prepare); Non-Custodial: Server baut nur Bytes (tx/build).
    const path = E2E_CUSTODIAL ? '/api/wallet/tx/prepare' : '/api/wallet/tx/build';
    const r = await ios.page.evaluate(async (p) => (await fetch(p, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'iota', to: 'nicht-hex', amountNanos: '1' }),
    })).status, path);
    assert(r === 400, `Erwartet 400, war ${r}`);
  });

  await check('Push: VAPID-Key öffentlich, subscribe erfordert Session', async () => {
    const vapid = await ios.page.evaluate(async () => (await fetch('/api/push/vapid')).json());
    assert(/^[A-Za-z0-9_-]{80,90}$/.test(vapid.publicKey), 'VAPID-Key fehlt/ungültig');
    // Ohne Session (frischer fetch aus Node) muss subscribe 401 liefern.
    const r = await fetch(`${BASE}/api/push/subscribe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    assert(r.status === 401, `Erwartet 401, war ${r.status}`);
  });

  await check('Push: Toggle in den Einstellungen sichtbar', async () => {
    await ios.page.click('.nav-btn[data-goto="settings"]');
    await ios.page.waitForSelector('#push-toggle');
    assert(await ios.page.$('#push-toggle'), 'Push-Toggle fehlt');
  });
}

// =========================================================================
if (!E2E_CUSTODIAL) {
console.log('\n— Wallet-Modus (Non-Custodial Standard) —');
{
  const { page } = ios;
  const cfg = await page.evaluate(async () => (await fetch('/api/config')).json());
  await check('Standard ist Non-Custodial (custodialMode=false)', async () => {
    assert(cfg.custodialMode === false, `custodialMode sollte false sein, war ${cfg.custodialMode}`);
    assert(cfg.walletMode === 'non-custodial', `walletMode sollte non-custodial sein`);
  });

  await check('Custody-Status ist Self-Custody (PRF-first)', async () => {
    const c = await page.evaluate(async () => (await fetch('/api/wallet/custody')).json());
    assert(c.selfCustody === true, 'sollte self-custody sein');
    assert(c.custodialMode === false, 'custodialMode sollte false sein');
    assert(Array.isArray(c.keys) && c.keys.length >= 1, 'wrapped key fehlt');
  });

  await check('Custodial-Endpunkte sind gesperrt (tx/prepare → 403)', async () => {
    const st = await page.evaluate(async () => (await fetch('/api/wallet/tx/prepare', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'iota', to: '0x' + 'ab'.repeat(32), amountNanos: '1000' }),
    })).status);
    assert(st === 403, `tx/prepare erwartet 403, war ${st}`);
  });

  // Seed-Export ist an den Server-Schlüssel gebunden: Self-Custody-Wallet → 409,
  // gar kein Wallet (virtueller Authenticator ohne PRF) → 404. (Altkonten aus
  // der Custodial-Zeit dürfen dagegen auch im Non-Custodial-Modus migrieren.)
  await check('Seed-Export ohne Server-Schlüssel gesperrt (409/404)', async () => {
    const st = await page.evaluate(async () => (await fetch('/api/wallet/custody/export/options', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).status);
    assert(st === 409 || st === 404, `export/options erwartet 409/404, war ${st}`);
  });
}
} else {
console.log('\n— Wallet-Modus (Custodial E2E) —');
{
  const { page } = ios;
  await check('E2E läuft im Custodial-Modus (custodialMode=true)', async () => {
    const cfg = await page.evaluate(async () => (await fetch('/api/config')).json());
    assert(cfg.custodialMode === true, 'custodialMode sollte true sein');
  });
  await check('Custody-Status ist anfangs custodial (self=false)', async () => {
    const c = await page.evaluate(async () => (await fetch('/api/wallet/custody')).json());
    assert(c.selfCustody === false, 'sollte custodial sein');
  });
}
}

// =========================================================================
console.log('\n— Self-Custody (WebAuthn-PRF) —');
{
  const { page } = ios;

  if (E2E_CUSTODIAL) {
  await check('tx/build ohne Self-Custody → 400', async () => {
    const b = await page.evaluate(async () => (await fetch('/api/wallet/tx/build', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: '0x' + 'ab'.repeat(32), amountNanos: '1000' }),
    })).status);
    assert(b === 400, `tx/build erwartet 400, war ${b}`);
  });
  }

  const prfWorks = await page.evaluate(async () => {
    try {
      // Nur die Passkeys dieses Kontos anbieten: der virtuelle Authenticator hält
      // nach den Geräte-Tests mehrere discoverable Credentials, ohne allowCredentials
      // würde Chrome eine Kontoauswahl zeigen und get() hängt bzw. bricht ab.
      const { credentials } = await (await fetch('/api/wallet/custody')).json();
      const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const cred = await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          userVerification: 'required',
          allowCredentials: credentials.map((c) => ({ type: 'public-key', id: b64u(c.id) })),
          extensions: { prf: { eval: { first: new TextEncoder().encode('probe') } } },
        },
      });
      return !!cred.getClientExtensionResults?.().prf?.results?.first;
    } catch { return false; }
  });

  if (!prfWorks) {
    console.log('  ⚠ übersprungen: virtueller Authenticator ohne PRF-Unterstützung');
  } else if (E2E_CUSTODIAL) {
    await check('Self-Custody-Aktivierung ohne Passkey-Ticket gesperrt (403)', async () => {
      const r = await page.evaluate(async () => {
        const { credentials } = await (await fetch('/api/wallet/custody')).json();
        const res = await fetch('/api/wallet/custody/enable', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credentialId: credentials[0].id, wrapped: btoa('x'.repeat(60)) }),
        });
        return { status: res.status, code: (await res.json()).code };
      });
      assert(r.status === 403 && r.code === 'custody-ticket', JSON.stringify(r));
      const c = await page.evaluate(async () => (await fetch('/api/wallet/custody')).json());
      assert(c.selfCustody === false, 'Server-Schlüssel wurde trotzdem gelöscht');
    });

    await check('Self-Custody per PRF aktivieren (Custodial → Self-Custody)', async () => {
      page.once('dialog', (d) => d.accept());
      await page.click('.nav-btn[data-goto="settings"]');
      await page.check('#sc-toggle');
      await page.waitForFunction(() =>
        /aktiviert|enabled/i.test(document.querySelector('#sc-msg')?.textContent || ''), { timeout: 20000 });
      const c = await page.evaluate(async () => (await fetch('/api/wallet/custody')).json());
      assert(c.selfCustody === true, 'selfCustody sollte true sein');
      assert(c.keys.length >= 1, 'kein wrapped key gespeichert');
      await shot(page, 'iphone-10-self-custody');
    });
  } else {
    await check('Self-Custody-Toggle ist im Non-Custodial-Modus ausgeblendet', async () => {
      await page.click('.nav-btn[data-goto="settings"]');
      const hidden = await page.evaluate(() => {
        const row = document.querySelector('#sc-toggle')?.closest('.toggle-row');
        return row?.classList.contains('hidden') ?? false;
      });
      assert(hidden, 'Self-Custody-Toggle sollte im Non-Custodial-Modus versteckt sein');
    });
  }
}

// ---------- Andere Apps: Anmeldung, Mint, Signatur ----------
console.log('\n— Andere Apps —');
{
  // Eigenes Konto: Dem ersten wurde oben ein Passkey (samt verpacktem Seed) entfernt.
  // Im Custodial-Lauf ist nur das erste Konto auf Self-Custody umgestellt.
  const { page } = appUser || ios;
  page.setDefaultTimeout(10000);
  const q = (params) => `/?${new URLSearchParams(params)}`;
  const { address } = await page.evaluate(async () => (await fetch('/api/auth/me')).json());
  const submitted = [];
  await page.route('**/api/wallet/tx/submit', (route) => {
    submitted.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, digest: 'D1', status: 'success' }) });
  });
  const waitForApp = () => page.waitForURL((u) => u.origin === friendApp.origin, { timeout: 10000 });

  await check('NFT über „Senden“: Burn nur mit Rückfrage, Häkchen gilt nie für ein anderes NFT', async () => {
    const BURN = '0x' + '0'.repeat(64);
    const friend = '0x' + 'ab'.repeat(32);
    let nfts = ['Drache', 'Schild'].map((name, i) => ({ objectId: '0x' + String(i + 1).repeat(64), type: '0x2::spiel::Item', display: { name } }));
    const built = [];
    await page.route('**/api/wallet/nfts*', (r) => r.fulfill({ json: { objects: nfts, nextCursor: null } }));
    await page.route('**/api/wallet/tx/build', (r) => {
      const body = r.request().postDataJSON();
      built.push(body);
      nfts = nfts.filter((n) => n.objectId !== body.objectId);
      return r.fulfill({ json: { txBytesB64: Buffer.alloc(64, 7).toString('base64'), tx: { kind: 'nft', ...body } } });
    });
    await page.goto('/');
    await page.click('.nav-btn[data-goto="send"]');
    await page.click('#send-kind-seg [data-kind="nft"]');
    const tile = (name) => page.locator('#send-nft-list .nft', { hasText: name });
    await page.click('#btn-send-nft');
    assert((await page.textContent('#send-msg')) === t('nft.pickFirst'), 'Senden ohne Auswahl möglich');

    await tile('Drache').click();
    assert(!(await page.textContent('#send-msg')), 'alter Hinweis bleibt nach der Auswahl stehen');
    await page.fill('#send-nft-to', friend);
    await page.check('#send-nft-burn');
    assert((await page.inputValue('#send-nft-to')) === BURN && await page.isVisible('#send-nft-burn-warn'), 'Burn-Adresse oder Warnung fehlt');
    await shot(page, 'nft-senden');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `Senden ${overflow}px zu breit`);
    await tile('Schild').click();
    assert(!(await page.isChecked('#send-nft-burn')) && (await page.inputValue('#send-nft-to')) === friend, 'Häkchen gilt für anderes NFT');

    await page.fill('#send-nft-to', BURN); // von Hand eingetragen
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); void d.dismiss(); });
    await page.click('#btn-send-nft');
    assert(asked.includes('Schild') && !built.length, `ohne Rückfrage gesendet: ${asked}`);
    page.once('dialog', (d) => void d.accept());
    await page.click('#btn-send-nft');
    await page.locator('#send-msg', { hasText: t('nft.sentDigest') }).waitFor();
    assert(built[0].to === BURN && built[0].objectId === '0x' + '2'.repeat(64), JSON.stringify(built));
    await tile('Schild').waitFor({ state: 'detached' });

    await tile('Drache').click();
    await page.fill('#send-nft-to', friend);
    await page.click('#btn-send-nft');
    await page.locator('#send-nft-list', { hasText: t('nft.none') }).waitFor();
    assert(built[1].to === friend, 'normales Senden falsch');

    // Zahlungsanfrage einer App: kein Umschalten auf NFT.
    await page.evaluate(() => document.querySelector('#pay-banner').classList.remove('hidden'));
    assert(await page.isHidden('#send-kind-seg') && await page.isHidden('#send-nft-block') && await page.isVisible('#btn-send'), 'NFT bei Zahlungsanfrage wählbar');
    await page.unroute('**/api/wallet/nfts*');
    await page.unroute('**/api/wallet/tx/build');
    submitted.length = 0;
  });

  await check('Mehrere NFTs vernichten: nur sichtbare, nur nach Rückfrage, Startseite zeigt alle Seiten', async () => {
    const pkg = (c) => '0x' + c.repeat(64);
    const nft = (i, name, p) => ({ objectId: '0x' + i.toString(16).padStart(64, 'b'), type: `${pkg(p)}::figuren::CreatureNFT`, display: { name }, collectionHint: 'Figuren' });
    let old = Array.from({ length: 50 }, (_, i) => nft(i, `Alt ${i}`, 'c'));
    const fresh = [nft(100, 'Neu A', 'd'), nft(101, 'Neu B', 'd')];
    const path = E2E_CUSTODIAL && await page.evaluate(async () => !(await (await fetch('/api/wallet/custody')).json()).selfCustody)
      ? '**/api/wallet/tx/prepare' : '**/api/wallet/tx/build';
    const built = [];
    await page.route('**/api/wallet/nfts*', (r) => r.fulfill({ json: r.request().url().includes('cursor=')
      ? { objects: fresh, nextCursor: null } : { objects: old, nextCursor: 'seite2' } }));
    await page.route(path, (r) => {
      const body = r.request().postDataJSON();
      built.push(body);
      old = old.filter((n) => !body.objectIds.includes(n.objectId));
      return r.fulfill({ json: { txBytesB64: Buffer.alloc(64, 7).toString('base64'), tx: { kind: 'burn', ...body } } });
    });
    await page.goto('/');
    await page.locator('#home-creature-row .creature-chip', { hasText: 'Neu B' }).waitFor();

    await page.click('.nav-btn[data-goto="nfts"]');
    await page.click('#btn-nft-pick');
    const chip = (name) => page.locator('#nft-list .creature-chip', { has: page.getByText(name, { exact: true }) });
    await chip('Neu A').click();
    assert(await page.isHidden('#nft-send-form'), 'Senden-Formular im Markier-Modus sichtbar');
    const labels = await page.locator('#nft-collection option').allTextContents();
    assert(new Set(labels).size === 3, `Sammlungen nicht unterscheidbar: ${labels}`);
    await page.selectOption('#nft-collection', `${pkg('c')}::figuren`);
    assert(await page.isDisabled('#btn-nft-pick-burn'), 'ausgeblendetes NFT bleibt markiert');
    await page.click('#btn-nft-pick-all');
    await chip('Alt 7').click(); // wieder abwählen
    assert(await page.locator('#nft-list .pick').count() === 49, 'falsche Markierung');
    await page.locator('#nft-list .creature-chip').last().scrollIntoViewIfNeeded();
    const covered = await page.evaluate(() => {
      const b = document.querySelector('#nft-pick-count').getBoundingClientRect();
      return !document.elementFromPoint(b.left + 5, b.top + 3)?.closest('#nft-pick-bar');
    });
    assert(!covered, 'Markier-Leiste liegt unter der Kopfzeile');
    await shot(page, 'nft-mehrere');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(overflow <= 0, `NFTs ${overflow}px zu breit`);

    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); void d.dismiss(); });
    await page.click('#btn-nft-pick-burn');
    assert(asked.includes('49') && !built.length, `ohne Rückfrage vernichtet: ${asked}`);
    page.once('dialog', (d) => void d.accept());
    await page.click('#btn-nft-pick-burn');
    await page.locator('#nft-msg', { hasText: '49' }).waitFor();
    const keep = [7, 100, 101].map((i) => nft(i, '', 'c').objectId);
    assert(built.length === 1 && built[0].objectIds.length === 49 && !built[0].to && !built[0].objectIds.some((id) => keep.includes(id)), JSON.stringify(built).slice(0, 300));
    await chip('Alt 8').waitFor({ state: 'detached' });
    await page.selectOption('#nft-collection', '');
    assert(await chip('Alt 7').isVisible() && await chip('Neu A').isVisible(), 'behaltene NFTs fehlen');
    await page.unroute('**/api/wallet/nfts*');
    await page.unroute(path);
    submitted.length = 0;
  });

  await check('App-Login: Passkey bestätigen und angemeldet zurück zur App', async () => {
    await page.goto(q({ app_login: '1', api: `${friendApp.origin}/api`, return: `${friendApp.origin}/spiel` }));
    await waitForApp();
    const u = new URL(page.url());
    assert(u.pathname === '/spiel' && u.searchParams.get('ob_login') === '1', page.url());
    assert(u.searchParams.get('ob_address') === address, 'falsche Adresse');
    if (E2E_CUSTODIAL && u.searchParams.get('ob_signature')) return;
    const expected = createHmac('sha256', LOGIN_SECRET)
      .update(`${address.toLowerCase()}:N1:${u.searchParams.get('ob_exp')}`).digest('hex');
    assert(u.searchParams.get('ob_attest') === expected, 'Bestätigung ungültig');
  });

  await check('Mint: Transaktion der freigegebenen App wird signiert, Seed bleibt im RAM', async () => {
    await page.goto(q({ mint_sign: '1', token: 'T1', api: `${friendApp.origin}/api`, card_id: 'c1', return: `${friendApp.origin}/karten` }));
    await waitForApp();
    const u = new URL(page.url());
    assert(u.searchParams.get('ob_status') === 'confirmed', page.url());
    assert(submitted.length === 1 && Buffer.from(submitted[0].txBytesB64, 'base64').toString() === 'tx von der App', 'falsche Transaktion');
    await page.goto('/');
    const keys = await page.evaluate(() => Object.keys(sessionStorage).concat(Object.keys(localStorage)));
    assert(!keys.some((k) => /unlock/.test(k)), `Seed-Speicher gefunden: ${keys}`);
  });

  await check('Sicherheit: Transaktion direkt im Link wird nie signiert', async () => {
    submitted.length = 0;
    const tx = encodeURIComponent(Buffer.from('boese tx').toString('base64'));
    await page.goto('about:blank');
    await page.goto(`${q({ mint_sign: '1', card_id: 'c1', return: `${evilApp.origin}/` })}#tx=${tx}`);
    await page.waitForSelector('#toast:not(.hidden)');
    await page.waitForTimeout(1000);
    assert(submitted.length === 0, 'Transaktion wurde signiert');
    assert(new URL(page.url()).origin === BASE, `weitergeleitet nach ${page.url()}`);
  });

  for (const [name, params] of [
    ['mint_sign', { mint_sign: '1', token: 'T' }], ['mint_batch', { mint_batch: '1', batch: 'B' }],
    ['burn_sign', { burn_sign: '1', token: 'T', nft_id: '0x1' }], ['burn_batch', { burn_batch: '1', batch: 'B' }],
    ['void_sign', { void_sign: '1', token: 'T', nft_id: '0x1' }],
  ]) {
    await check(`Sicherheit: ${name} von nicht freigegebener App wird abgelehnt`, async () => {
      submitted.length = 0; evilApp.calls.length = 0;
      await page.goto(q({ ...params, card_id: 'c1', api: `${evilApp.origin}/api`, return: `${evilApp.origin}/` }));
      await page.waitForFunction((txt) => document.querySelector('#toast')?.textContent === txt, t('app.untrusted'));
      await page.waitForTimeout(300);
      assert(!submitted.length && !evilApp.calls.length, 'fremde App wurde benutzt');
      assert(new URL(page.url()).origin === BASE, `weitergeleitet nach ${page.url()}`);
    });
  }

  const ownerSign = (engine) => q({
    ilf_owner_sign: 'S1', engine, return: `${engine}/ei`, ilf_owner_sign_exp: '1', ilf_owner_sign_attest: 'a',
  });
  await check('Life Forms: Owner-Signatur geht gültig zurück ans Spiel', async () => {
    await page.goto(ownerSign(friendApp.origin));
    await page.click('#btn-ilf-owner-sign-run');
    await waitForApp();
    const signature = new URL(page.url()).searchParams.get('ob_owner_signature');
    const key = await verifyPersonalMessageSignature(new TextEncoder().encode(OWNER_MESSAGE), signature);
    assert(key.toIotaAddress() === address, 'Signatur gehört nicht zur Wallet');
  });

  await check('Sicherheit: Owner-Signatur für nicht freigegebene Engine wird abgelehnt', async () => {
    evilApp.calls.length = 0;
    await page.goto(ownerSign(evilApp.origin));
    await page.click('#btn-ilf-owner-sign-run');
    await page.waitForFunction((txt) => document.querySelector('#send-msg')?.textContent === txt, t('app.untrusted'));
    assert(!evilApp.calls.length && new URL(page.url()).origin === BASE, 'fremde Engine wurde benutzt');
  });
}

// ---------- Security-Header ----------
await check('Security-Header gesetzt (CSP, Frame-Schutz, nosniff, no-store für API)', async () => {
  const page = (await newDevice(DEVICES.iphone)).page;
  const res = await page.goto('/');
  const h = res.headers();
  assert(/script-src 'self'(;|$)/.test(h['content-security-policy'] || ''), `CSP fehlt/zu offen: ${h['content-security-policy']}`);
  assert(/frame-ancestors 'none'/.test(h['content-security-policy']), 'frame-ancestors fehlt');
  assert(h['x-frame-options'] === 'DENY', 'X-Frame-Options fehlt');
  assert(h['x-content-type-options'] === 'nosniff', 'nosniff fehlt');
  assert(!h['cross-origin-opener-policy'], 'COOP würde den Popup-Modus (window.opener) brechen');
  const api = await page.evaluate(async () => (await fetch('/api/config')).headers.get('cache-control'));
  assert(api === 'no-store', `API Cache-Control: ${api}`);
  // Inline-Skript wird blockiert (Schutz bei künftigen XSS-Lücken)
  const blocked = await page.evaluate(() => new Promise((resolve) => {
    window.__cspProbe = false;
    document.addEventListener('securitypolicyviolation', () => resolve(window.__cspProbe === false), { once: true });
    const sc = document.createElement('script');
    sc.textContent = 'window.__cspProbe = true';
    document.body.appendChild(sc);
    setTimeout(() => resolve(false), 2000);
  }));
  assert(blocked, 'Inline-Skript wurde nicht blockiert');
  // Gegenprobe: Die Konsolen-Erkennung muss den erwarteten Verstoß gesehen haben,
  // sonst wäre der Check „Keine CSP-Verstöße“ wertlos.
  for (let i = 0; i < 20 && !cspViolations.length; i++) await page.waitForTimeout(100);
  assert(cspViolations.length > 0, 'CSP-Verstöße werden in der Konsole nicht erkannt');
  cspViolations.length = 0; // erwarteter Verstoß der Probe
  await page.goto('/demo/game.html');
  await page.waitForFunction(() => typeof window.OrangeBar === 'function');
  await page.goto('/legal/impressum');
  await page.context().close();
});

await check('Keine CSP-Verstöße im gesamten Lauf', async () => {
  assert(cspViolations.length === 0, `CSP-Verstöße:\n${cspViolations.slice(0, 5).join('\n')}`);
});

// ---------- Abschluss ----------
await browser.close();
server.kill();
friendApp.close();
evilApp.close();
strangerGame.close();

console.log(`\n${'='.repeat(52)}\nE2E-Ergebnis: ${passed} bestanden, ${failed} fehlgeschlagen`);
process.exit(failed ? 1 : 0);
