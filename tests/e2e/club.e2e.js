// Browser-E2E der Aussteller-Seite (/verein.html) im Non-Custodial-Modus: echter Passkey-Schlüssel
// per PRF, echte Unterschriften; nur die Blockchain ist eine Attrappe (tests/helpers/fake-chain.js).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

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

const PORT = 21000 + Math.floor(Math.random() * 1000);
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SCREENSHOT_DIR || '';
const dataDir = mkdtempSync(join(tmpdir(), 'ob-club-e2e-'));
const server = spawn(process.execPath, ['--import', './tests/helpers/fake-chain.js', 'server/index.js'], {
  env: {
    ...process.env, PORT: String(PORT), ORANGE_DB_PATH: join(dataDir, 'e2e.db'), ORANGE_MASTER_KEY: 'ab'.repeat(32),
    ORANGE_ORIGINS: BASE, ORANGE_RP_ID: 'localhost', ORANGE_DISABLE_WATCHER: '1', ORANGE_CUSTODIAL_MODE: '0',
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let browser; let failed = 0;
const check = async (name, fn) => {
  if (failed) return; // Schritte bauen aufeinander auf
  try { await fn(); console.log(`  ✔ ${name}`); } catch (err) { failed++; console.error(`  ✘ ${name}\n    → ${err.message}`); }
};
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const problems = [];

async function device() {
  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, baseURL: BASE, locale: 'de-DE' });
  await context.addInitScript(() => { if (!localStorage.getItem('ob_lang')) localStorage.setItem('ob_lang', 'de'); });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true,
  } });
  return page;
}
const register = async (page, name) => {
  await page.waitForSelector('#view-auth:not(.hidden)');
  await page.fill('#username', name);
  await page.click('#btn-register');
};
const has = (page, sel, text) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, text]);
const shot = (page, name) => SHOTS && page.evaluate(() => scrollTo(0, 0)).then(() => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }));

try {
  for (let i = 0; ; i++) {
    if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 60) throw new Error('Server startet nicht.');
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: findChromium(), headless: true });
  const club = await device(); const anna = await device(); const ben = await device();
  let link;

  await check('Abgemeldet: Anmeldung führt zurück zur Vereinsseite', async () => {
    await club.goto('/verein.html');
    await club.click('#btn-login');
    await register(club, 'sv-test');
    await club.waitForURL('**/verein.html');
    await club.waitForSelector('#v-setup:not(.hidden)');
    await shot(club, 'verein-einrichten');
  });
  await check('Verein mit Passkey einrichten', async () => {
    await club.fill('#club-name', 'SV <b>Test</b>');
    await club.click('#setup-form button');
    await club.waitForSelector('#v-club:not(.hidden)');
    await has(club, '#msg', 'eingerichtet');
    assert(await club.textContent('#club-title') === 'SV <b>Test</b>', 'Name falsch oder als HTML eingefügt');
    assert(await club.$('#join-qr svg'), 'QR-Code fehlt');
    link = await club.textContent('#join-link');
  });
  await check('Mitglieder fragen über den Link an (auch als neue Nutzer)', async () => {
    for (const [page, user, label] of [[anna, 'anna-e2e', 'Anna Muster'], [ben, 'ben-e2e', '<img src=x onerror=alert(1)>']]) {
      await page.goto(link);
      await page.click('#btn-login');
      await register(page, user);
      await page.waitForURL('**/verein.html?join=*');
      await has(page, '#join-name', 'SV <b>Test</b>');
      await page.fill('#join-label', label);
      if (page === anna) await shot(anna, 'verein-beitreten');
      await page.click('#join-form button');
      await has(page, '#join-state', 'Anfrage gesendet');
    }
  });
  await check('Alle annehmen: eine Passkey-Bestätigung, Nachweise in den Wallets', async () => {
    await club.reload();
    await has(club, '#requests', 'Anna Muster');
    await shot(club, 'verein-anfragen');
    await club.click('#btn-all');
    await has(club, '#msg', 'Ausgestellt: 2');
    assert((await club.$$('#members img')).length === 0, 'Name als HTML eingefügt');
    await anna.reload();
    await has(anna, '#join-state', 'liegt in deiner Wallet');
  });
  await check('Verlängern', async () => {
    await club.selectOption('#months', '24');
    await club.click('#members .cred-item:has-text("Anna Muster") [data-action=renew]');
    await has(club, '#msg', 'Ausgestellt: 1');
  });
  await check('Sperren wirkt beim Mitglied, andere bleiben gültig', async () => {
    await club.click('#members .cred-item:has-text("Anna Muster") [data-action=revoke]');
    await has(club, '#msg', 'Nachweis gesperrt');
    await shot(club, 'verein-mitglieder');
    await anna.reload();
    await has(anna, '#join-state', 'gesperrt');
    await ben.reload();
    await has(ben, '#join-state', 'liegt in deiner Wallet');
  });
  await check('Einstieg in der Wallet, Englisch, kein Überlauf, keine Skript-/CSP-Fehler', async () => {
    assert(await club.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Seite zu breit');
    await club.click('#lang');
    await has(club, '#v-club', 'Invite members');
    await club.goto('/');
    await club.waitForSelector('#view-wallet:not(.hidden)');
    assert(await club.$('#pane-settings a[href="/verein.html"], #view-wallet a[href="/verein.html"]'), 'Link fehlt');
    assert(!problems.length, problems.join(' | '));
  });
} catch (err) { failed++; console.error(err); } finally {
  await browser?.close();
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(failed ? 'Vereins-E2E: fehlgeschlagen' : 'Vereins-E2E: bestanden');
process.exit(failed ? 1 : 0);
