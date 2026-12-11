// App-Login v2: eigenes Secret pro App + Audience im HMAC (gegen Cross-App-Fälschung).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

const MASTER = '5a'.repeat(32);
process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-applogin-')), 'test.db');
process.env.ORANGE_MASTER_KEY = MASTER;
process.env.ORANGE_DISABLE_WATCHER = '1';

const lib = await import('../server/lib/mintlyShopLink.js');
const { mintLoginAttestation } = await import('../server/routes/external.js');
const { verifyOrangeBarLogin, orangeBarParamsFromUrl } = await import('../contrib/app-login-verify/verify.mjs');

const CARDFORGE = 'https://mintlylab.com';
const BRIDGE = 'https://bridge.example';
const SECRET_CF = 'cf-'.padEnd(64, 'c');
const SECRET_BR = 'br-'.padEnd(64, 'b');
const SHARED = 'shared-'.padEnd(64, 's');
const ADDRESS = '0x' + 'Ab'.repeat(32);

function env({ perApp = `${CARDFORGE}=${SECRET_CF},${BRIDGE}=${SECRET_BR}`, shared = SHARED, legacy } = {}) {
  if (perApp == null) delete process.env.ORANGE_APP_LOGIN_SECRETS; else process.env.ORANGE_APP_LOGIN_SECRETS = perApp;
  if (shared == null) delete process.env.ORANGE_MINTLY_LOGIN_SECRET; else process.env.ORANGE_MINTLY_LOGIN_SECRET = shared;
  if (legacy == null) delete process.env.ORANGE_APP_LOGIN_LEGACY; else process.env.ORANGE_APP_LOGIN_LEGACY = legacy;
  delete process.env.ORANGE_ILF_LOGIN_SECRET;
  delete process.env.ORANGE_APP_LOGIN_FRAGMENT;
}
const params = (url) => Object.fromEntries(new URL(url).searchParams);

describe('Konfiguration ORANGE_APP_LOGIN_SECRETS', () => {
  beforeEach(() => env());

  test('liest Origin → Secret', () => {
    const m = lib.appLoginSecretsFromEnv();
    assert.equal(m.get(CARDFORGE), SECRET_CF);
    assert.equal(m.get(BRIDGE), SECRET_BR);
  });

  test('Secrets mit "=" (base64) sind erlaubt', () => {
    env({ perApp: `${CARDFORGE}=${'A'.repeat(40)}==` });
    assert.equal(lib.appLoginSecretsFromEnv().get(CARDFORGE), `${'A'.repeat(40)}==`);
  });

  test('ungültige Einträge werden abgelehnt', () => {
    const bad = [
      [`${CARDFORGE}/login=${SECRET_CF}`, /reine Origin/],
      [`mintlylab.com=${SECRET_CF}`, /Format origin=secret/],
      [`${CARDFORGE}=kurz`, /zu kurz/],
      [`${CARDFORGE}=${MASTER}`, /ORANGE_MASTER_KEY/],
      [`${CARDFORGE}=${SECRET_CF},${BRIDGE}=${SECRET_CF}`, /dasselbe Secret/],
      [`${CARDFORGE}=${SECRET_CF},${CARDFORGE}=${SECRET_BR}`, /doppelt/],
      [`${CARDFORGE}=${SHARED}`, /Legacy-Secret/],
    ];
    for (const [value, re] of bad) {
      env({ perApp: value });
      assert.throws(() => lib.appLoginSecretsFromEnv(), re, value);
    }
  });
});

describe('Attestation v2', () => {
  beforeEach(() => env());

  test('App mit eigenem Secret bekommt v2 mit Audience', () => {
    const url = lib.buildAppLoginRedirect(`${CARDFORGE}/callback?x=1`, { address: ADDRESS, nonce: 'n1', exp: 2_000_000_000 });
    const p = params(url);
    assert.equal(p.ob_attest_v, '2');
    assert.equal(p.ob_aud, CARDFORGE);
    assert.equal(p.x, '1');
    const payload = ['orange-bar-app-login-v2', CARDFORGE, ADDRESS.toLowerCase(), 'n1', '2000000000'].join('\n');
    assert.equal(p.ob_attest, createHmac('sha256', SECRET_CF).update(payload).digest('hex'));
  });

  test('Upstream-Pfad (external.js) nutzt dieselbe Logik', () => {
    const r = mintLoginAttestation(ADDRESS, 'n2', `${BRIDGE}/login`);
    assert.equal(r.version, 2);
    assert.equal(r.audience, BRIDGE);
    const payload = ['orange-bar-app-login-v2', BRIDGE, ADDRESS.toLowerCase(), 'n2', r.exp].join('\n');
    assert.equal(r.attest, createHmac('sha256', SECRET_BR).update(payload).digest('hex'));
  });

  test('Referenz-Verifier akzeptiert v2 nur für die richtige App', () => {
    const p = params(lib.buildAppLoginRedirect(`${CARDFORGE}/cb`, { address: ADDRESS, nonce: 'n3', exp: 2_000_000_000 }));
    assert.deepEqual(
      verifyOrangeBarLogin(p, { appOrigin: CARDFORGE, secretV2: SECRET_CF }),
      { ok: true, version: 2, address: ADDRESS.toLowerCase(), nonce: 'n3' },
    );
    // Dieselbe Attestation bei einer anderen App einlösen → Audience falsch
    assert.equal(verifyOrangeBarLogin(p, { appOrigin: BRIDGE, secretV2: SECRET_BR }).error, 'falsche Audience');
  });

  test('kompromittierte App kann keine Logins für eine andere App fälschen', () => {
    // Angreifer kennt nur SECRET_BR und baut eine v2-Attestation für Cardforge.
    const payload = ['orange-bar-app-login-v2', CARDFORGE, ADDRESS.toLowerCase(), 'n4', '2000000000'].join('\n');
    const forged = {
      ob_login: '1', ob_address: ADDRESS, ob_nonce: 'n4', ob_exp: '2000000000', ob_attest_v: '2', ob_aud: CARDFORGE,
      ob_attest: createHmac('sha256', SECRET_BR).update(payload).digest('hex'),
    };
    assert.equal(verifyOrangeBarLogin(forged, { appOrigin: CARDFORGE, secretV2: SECRET_CF }).error, 'Signatur ungültig');
    // Downgrade auf v1 scheitert, sobald die App v1 nicht mehr annimmt.
    const v1 = { ...forged, ob_attest_v: undefined };
    assert.equal(verifyOrangeBarLogin(v1, { appOrigin: CARDFORGE, secretV2: SECRET_CF }).error, 'v1 nicht mehr akzeptiert');
  });

  test('abgelaufene Attestation wird abgelehnt', () => {
    const p = params(lib.buildAppLoginRedirect(`${CARDFORGE}/cb`, { address: ADDRESS, nonce: 'n5', exp: 1000 }));
    assert.equal(verifyOrangeBarLogin(p, { appOrigin: CARDFORGE, secretV2: SECRET_CF }).error, 'abgelaufen');
  });
});

describe('Übergang v1 → v2', () => {
  test('App ohne eigenes Secret bekommt weiter v1 (gemeinsames Secret, Format unverändert)', () => {
    env();
    const url = lib.buildAppLoginRedirect('https://ilf.example/cb', { address: ADDRESS, nonce: 'n6', exp: 2_000_000_000 });
    const p = params(url);
    assert.equal(p.ob_attest_v, undefined);
    assert.equal(p.ob_aud, undefined);
    assert.equal(p.ob_attest, createHmac('sha256', SHARED).update(`${ADDRESS.toLowerCase()}:n6:2000000000`).digest('hex'));
    // identisch zum bisherigen buildShopLinkRedirect → bestehende Apps laufen weiter
    assert.equal(url, lib.buildShopLinkRedirect('https://ilf.example/cb', ADDRESS, 'n6', 2_000_000_000, SHARED));
    assert.equal(verifyOrangeBarLogin(p, { appOrigin: 'https://ilf.example', secretV1: SHARED }).ok, true);
  });

  test('ORANGE_APP_LOGIN_LEGACY=0 sperrt Apps ohne eigenes Secret', () => {
    env({ legacy: '0' });
    assert.throws(
      () => lib.buildAppLoginRedirect('https://ilf.example/cb', { address: ADDRESS, nonce: 'n7', exp: 2_000_000_000 }),
      /kein eigenes Login-Secret/,
    );
    // Apps mit eigenem Secret funktionieren weiter
    assert.ok(lib.buildAppLoginRedirect(`${CARDFORGE}/cb`, { address: ADDRESS, nonce: 'n8', exp: 2_000_000_000 }));
  });

  test('appLoginStatus listet Apps je Verfahren', () => {
    env();
    const s = lib.appLoginStatus([CARDFORGE, `${BRIDGE}/`, 'https://ilf.example']);
    assert.deepEqual(s.perApp, [CARDFORGE, BRIDGE]);
    assert.deepEqual(s.legacy, ['https://ilf.example']);
    assert.equal(s.legacyAllowed, true);
  });
});

test('Python-Referenz-Verifier rechnet byte-identisch (falls python3 vorhanden)', (t) => {
  let py = null;
  for (const cmd of ['python3', 'python']) {
    try { execFileSync(cmd, ['--version'], { stdio: 'ignore' }); py = cmd; break; } catch { /* nächster */ }
  }
  if (!py) return t.skip('kein Python installiert');
  env();
  const p = params(lib.buildAppLoginRedirect(`${CARDFORGE}/cb`, { address: ADDRESS, nonce: 'n9', exp: 2_000_000_000 }));
  const script = `
import json, sys
sys.path.insert(0, sys.argv[1])
from verify import verify_orange_bar_login
p = json.loads(sys.argv[2])
print(json.dumps([
  verify_orange_bar_login(p, "${CARDFORGE}/irgendwas", secret_v2=sys.argv[3]),
  verify_orange_bar_login(p, "${BRIDGE}", secret_v2=sys.argv[4]),
]))`;
  const out = JSON.parse(execFileSync(py, ['-I', '-c', script,
    join(process.cwd(), 'contrib', 'app-login-verify'), JSON.stringify(p), SECRET_CF, SECRET_BR]).toString());
  assert.equal(out[0].ok, true, JSON.stringify(out[0]));
  assert.equal(out[0].version, 2);
  assert.equal(out[1].error, 'falsche Audience');
});

describe('Fragment-Modus (ORANGE_APP_LOGIN_FRAGMENT)', () => {
  test('Parameter landen im #-Teil, Query bleibt unverändert', () => {
    env();
    process.env.ORANGE_APP_LOGIN_FRAGMENT = `${CARDFORGE}`;
    const url = new URL(lib.buildAppLoginRedirect(`${CARDFORGE}/cb?keep=1`, { address: ADDRESS, nonce: 'f1', exp: 2_000_000_000 }));
    assert.equal(url.search, '?keep=1');
    assert.equal(url.searchParams.get('ob_attest'), null, 'Attest nicht in der Query');
    const p = orangeBarParamsFromUrl(url.href);
    assert.equal(p.ob_aud, CARDFORGE);
    assert.equal(verifyOrangeBarLogin(p, { appOrigin: CARDFORGE, secretV2: SECRET_CF }).ok, true);
    // andere Apps unverändert in der Query
    const other = new URL(lib.buildAppLoginRedirect(`${BRIDGE}/cb`, { address: ADDRESS, nonce: 'f2', exp: 2_000_000_000 }));
    assert.equal(other.hash, '');
    assert.ok(other.searchParams.get('ob_attest'));
  });

  test('Upstream-Pfad (external.js) und vorhandenes Fragment', () => {
    env();
    process.env.ORANGE_APP_LOGIN_FRAGMENT = `${BRIDGE}/`;
    const url = new URL(lib.setLoginParams(new URL(`${BRIDGE}/app#/login`), { ob_login: '1', ob_address: ADDRESS }).href);
    assert.equal(url.hash, `#/login&ob_login=1&ob_address=${ADDRESS}`);
  });

  test('Python-Helfer liest Query und Fragment', (t) => {
    let py = null;
    for (const cmd of ['python3', 'python']) {
      try { execFileSync(cmd, ['--version'], { stdio: 'ignore' }); py = cmd; break; } catch { /* nächster */ }
    }
    if (!py) return t.skip('kein Python installiert');
    const out = execFileSync(py, ['-I', '-c', `
import json, sys
sys.path.insert(0, sys.argv[1])
from verify import params_from_url
print(json.dumps(params_from_url("https://a.example/cb?ob_login=1&x=2#ob_nonce=n&ob_exp=5")))`,
    join(process.cwd(), 'contrib', 'app-login-verify')]).toString();
    assert.deepEqual(JSON.parse(out), { ob_login: '1', ob_nonce: 'n', ob_exp: '5' });
  });
});
