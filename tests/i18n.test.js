// Deutsch und Spanisch sind vollständig: gleiche Schlüssel, Platzhalter und Tags wie Englisch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const { STR } = await import('../public/i18n.js');
const marks = (s) => (s.match(/\{\w+\}|<[^>]+>/g) || []).sort();

for (const lang of ['de', 'es']) {
  test(`${lang}: alle Texte vorhanden, Platzhalter stimmen`, () => {
    assert.deepEqual(Object.keys(STR.en).filter((k) => !STR[lang][k]), []);
    for (const k of Object.keys(STR.en)) assert.deepEqual(marks(STR[lang][k]), marks(STR.en[k]), k);
  });
}

test('index.html: kein fest eingebauter Text ohne Übersetzung', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
    .replace(/<!--[\s\S]*?-->|<(script|style)[\s\S]*?<\/\1>/g, '');
  const fixed = new Set(['Orange-Bar', 'testnet', 'devnet', 'mainnet', 'IOTA', 'NFT', 'Beta', 'Demo', '&nbsp;']); // Namen
  const loose = [...html.matchAll(/<(\w+)([^>]*)>([^<]*\p{L}{2}[^<]*)/gu)]
    .filter(([, , attrs, text]) => !/data-i18n(-opt)?=/.test(attrs) && !fixed.has(text.trim()))
    .map(([, , , text]) => text.trim());
  assert.deepEqual(loose, []);
});

test('index.html: jeder genannte Schlüssel existiert', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(keys.filter((k) => !STR.en[k]), []);
});
