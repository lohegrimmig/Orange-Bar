// Deutsch und Spanisch sind vollständig: gleiche Schlüssel, Platzhalter und Tags wie Englisch.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const { STR } = await import('../public/i18n.js');
const marks = (s) => (s.match(/\{\w+\}|<[^>]+>/g) || []).sort();

for (const lang of ['de', 'es']) {
  test(`${lang}: alle Texte vorhanden, Platzhalter stimmen`, () => {
    assert.deepEqual(Object.keys(STR.en).filter((k) => !STR[lang][k]), []);
    for (const k of Object.keys(STR.en)) assert.deepEqual(marks(STR[lang][k]), marks(STR.en[k]), k);
  });
}
