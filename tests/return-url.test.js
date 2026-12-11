// Open-Redirect-Schutz für ?pay=…&return=… und ?verify=…&return=…
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.ORANGE_DB_PATH = join(mkdtempSync(join(tmpdir(), 'ob-ret-')), 'test.db');
process.env.ORANGE_MASTER_KEY = '4e'.repeat(32);
process.env.ORANGE_DISABLE_WATCHER = '1';
process.env.ORANGE_ORIGINS = 'https://wallet.example';
process.env.ORANGE_TRUSTED_APPS = 'https://mintlylab.com';

const { checkReturnUrl, returnUrlFields } = await import('../server/return-url.js');

const project = { allowed_origins: JSON.stringify(['https://spiel.example']) };
const openProject = { allowed_origins: '[]' };

describe('checkReturnUrl', () => {
  test('erlaubt: eigene Origin, vertraute Apps, Projekt-Origins', () => {
    assert.equal(checkReturnUrl('https://wallet.example/demo/game.html?x=1'), 'https://wallet.example/demo/game.html?x=1');
    assert.equal(checkReturnUrl('https://mintlylab.com/shop'), 'https://mintlylab.com/shop');
    assert.equal(checkReturnUrl('https://spiel.example/level/3#top', project), 'https://spiel.example/level/3#top');
  });

  test('abgelehnt: fremde Origins und Tricks', () => {
    const bad = [
      'https://boese.example/',
      'https://spiel.example/',                       // ohne Projekt nicht freigegeben
      'https://wallet.example.boese.example/',        // Suffix-Trick
      'https://boese.example/https://wallet.example', // Pfad-Trick
      'https://wallet.example@boese.example/',        // Userinfo-Trick
      'https://user:pw@wallet.example/',              // Zugangsdaten
      '//boese.example/',                              // protokollrelativ
      '/relativ',                                      // relativ
      'javascript:alert(1)',
      'data:text/html,hi',
      'http://wallet.example/',                        // anderes Schema = andere Origin
      'https://wallet.example:444/',                   // anderer Port
      '',
      'https://wallet.example/' + 'a'.repeat(3000),
    ];
    for (const u of bad) assert.equal(checkReturnUrl(u), null, u);
    assert.equal(checkReturnUrl(123), null);
  });

  test('Projekt mit leerer Allowlist gibt keine zusätzlichen Origins frei', () => {
    assert.equal(checkReturnUrl('https://boese.example/', openProject), null);
  });
});

describe('returnUrlFields (API-Antwort)', () => {
  test('ohne return: keine Felder', () => {
    assert.deepEqual(returnUrlFields({ query: {} }, null), {});
  });
  test('erlaubt → returnUrl', () => {
    assert.deepEqual(returnUrlFields({ query: { return: 'https://spiel.example/x' } }, project), { returnUrl: 'https://spiel.example/x' });
  });
  test('abgelehnt → returnUrl null + returnRejected', () => {
    assert.deepEqual(returnUrlFields({ query: { return: 'https://boese.example/' } }, project), { returnUrl: null, returnRejected: true });
  });
});

test('App nutzt return nie direkt aus der URL', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /ReturnUrl\s*=\s*params\.get\('return'\)/);
  assert.match(app, /payReturnUrl = trustedReturnUrl\(pr\)/);
  assert.match(app, /verifyReturnUrl = trustedReturnUrl\(vr\)/);
});
