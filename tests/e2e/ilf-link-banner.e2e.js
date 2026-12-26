// Handy-Regression: „Zurück zu <App>“ muss sichtbar sein und den Tipp
// annehmen, ohne zuerst „Senden“ zu öffnen. Der Button lag früher in
// #pane-send (display:none) — iOS hat den Tipp danach oft verschluckt.
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '../../public');

function findChrome() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const candidates = [
    '/opt/pw-browsers/chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('Chromium nicht gefunden – CHROMIUM_PATH setzen.');
  return found;
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const api = 'https://game.example/api/shop/orange-bar/link/abc123';
const ret = 'https://game.example/delegation/egg-cave';
const redirect = `${ret}?ob_login=1&ob_address=0xabc`;

let completeCalls = [];

function startServer(loggedIn) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      res.setHeader('Content-Type', 'application/json');
      if (url.pathname === '/api/auth/me') {
        res.end(JSON.stringify(loggedIn
          ? { user: { id: 1, username: 'handy', network: 'testnet' }, address: '0x' + 'ab'.repeat(32), networks: ['testnet'] }
          : { user: null }));
        return;
      }
      if (url.pathname === '/api/ilf/shop-link/complete') {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        completeCalls.push(body);
        res.end(JSON.stringify({ redirect: body.return === ret ? redirect : `${body.return}?ob_login=1&n=${completeCalls.length}` }));
        return;
      }
      if (url.pathname === '/api/wallet/summary') {
        res.end(JSON.stringify({ balance: null, networkError: 'offline' }));
        return;
      }
      if (url.pathname === '/api/wallet/activity') {
        res.end(JSON.stringify({ items: [] }));
        return;
      }
      if (url.pathname === '/api/auth/credentials') {
        res.end(JSON.stringify({ credentials: [] }));
        return;
      }
      res.end('{}');
      return;
    }
    const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
    try {
      const body = await readFile(join(root, rel));
      res.setHeader('Content-Type', mime[extname(rel)] || 'application/octet-stream');
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end('missing');
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function open(loggedIn, target = { api, ret }, clock = false) {
  completeCalls = [];
  const server = await startServer(loggedIn);
  const { port } = server.address();
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  });
  const qs = `/?app_login=1&api=${encodeURIComponent(target.api)}&return=${encodeURIComponent(target.ret)}`;
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => localStorage.setItem('ob_lang', 'de'));
  if (clock) await page.clock.install();
  await page.goto(`http://127.0.0.1:${port}${qs}`, { waitUntil: 'domcontentloaded' });
  return { server, browser, page };
}

const failures = [];
function check(name, cond) {
  if (!cond) failures.push(name);
  console.log(`${cond ? 'ok' : 'FAIL'} ${name}`);
}

const loggedOut = await open(false);
try {
  await loggedOut.page.waitForSelector('#ilf-link-banner:not(.hidden) #btn-ilf-shop-link');
  const probe = await loggedOut.page.evaluate(() => {
    const btn = document.querySelector('#btn-ilf-shop-link');
    const rect = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      inSendPane: document.querySelector('#pane-send').contains(btn),
      sendHidden: document.querySelector('#pane-send').classList.contains('hidden'),
      authVisible: !document.querySelector('#view-auth').classList.contains('hidden'),
      text: btn.textContent,
      hitId: hit?.id || hit?.closest('button')?.id || null,
      width: rect.width,
      height: rect.height,
    };
  });
  check('Banner liegt nicht im versteckten Senden-Pane', probe.inSendPane === false && probe.sendHidden);
  check('Button nennt Life Forms', probe.text === 'Zurück zu IOTA Life Forms');
  check('Anmelde-Ansicht ist sichtbar', probe.authVisible);
  check('Tipp trifft den Button', probe.hitId === 'btn-ilf-shop-link' && probe.width > 40 && probe.height > 40);
  await loggedOut.page.tap('#btn-ilf-shop-link');
  await loggedOut.page.waitForFunction(() => document.querySelector('#ilf-link-msg')?.textContent.includes('anmelden'));
  check('Fehler erscheint im Banner, nicht nur auf der versteckten Anmeldung', true);
} finally {
  await loggedOut.browser.close();
  await new Promise((resolve) => loggedOut.server.close(resolve));
}

const loggedIn = await open(true);
try {
  await loggedIn.page.waitForSelector('#ilf-link-go', { timeout: 8000 });
  const probe = await loggedIn.page.evaluate(() => {
    const link = document.querySelector('#ilf-link-go');
    const rect = link.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return {
      href: link.getAttribute('href'),
      inSendPane: document.querySelector('#pane-send').contains(link),
      sendHidden: document.querySelector('#pane-send').classList.contains('hidden'),
      hitId: hit?.id || null,
      width: rect.width,
      height: rect.height,
    };
  });
  check('Nach Login ist der Abschluss ein echter Link', probe.href === redirect);
  check('Link ist ohne „Senden“ sichtbar und trifft den Tipp', probe.sendHidden && !probe.inSendPane && probe.hitId === 'ilf-link-go' && probe.height > 40);
  await loggedIn.page.route('https://game.example/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><title>spiel</title>',
  }));
  await Promise.all([
    loggedIn.page.waitForURL(/game\.example/),
    loggedIn.page.tap('#ilf-link-go'),
  ]);
  check('Tipp auf den Link öffnet das Spiel', loggedIn.page.url().startsWith(ret));
} finally {
  await loggedIn.browser.close();
  await new Promise((resolve) => loggedIn.server.close(resolve));
}

// Life Forms: ein alter Rückkehr-Link wird neu geholt.
const stale = await open(true, { api, ret: `${ret}-2` }, true);
try {
  await stale.page.waitForSelector('#ilf-link-go');
  await stale.page.route('https://game.example/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html', body: '<!doctype html><title>spiel</title>',
  }));
  await stale.page.clock.fastForward(91_000);
  await stale.page.waitForSelector('#btn-ilf-shop-link');
  check('Abgelaufener Link verschwindet', (await stale.page.$('#ilf-link-go')) === null);
  await Promise.all([stale.page.waitForURL(/game\.example/), stale.page.tap('#btn-ilf-shop-link')]);
  check('Rückkehr mit frischer Bestätigung', stale.page.url() === `${ret}-2?ob_login=1&n=2`);
} finally {
  await stale.browser.close();
  await new Promise((resolve) => stale.server.close(resolve));
}

// Andere App: eigener Name, kein ILF-Text, Guthaben verdeckt.
const bridge = { api: 'https://iotabridge.mintlylab.com/api', ret: 'https://iotabridge.mintlylab.com/login' };
const other = await open(true, bridge);
try {
  await other.page.waitForSelector('#app-login-banner:not(.hidden) #btn-app-login');
  check('Button nennt die Ursprungs-App', (await other.page.textContent('#btn-app-login')) === 'Zurück zu IOTA Event Bridge');
  check('Kein ILF-Text bei anderen Apps', !/ILF|Life Forms|Spiel/.test(await other.page.textContent('#app-login-banner')));
  check('Guthaben ist verdeckt', !(await other.page.isVisible('.balance-hero')));
  await other.page.tap('#btn-app-login-cancel');
  check('Abbrechen zeigt die Wallet wieder', await other.page.isVisible('.balance-hero'));
} finally {
  await other.browser.close();
  await new Promise((resolve) => other.server.close(resolve));
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
