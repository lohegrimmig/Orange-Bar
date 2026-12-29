// Privater Schlüssel im Format der IOTA Wallet: Bech32 „iotaprivkey1…“ aus Flag (0x00 = Ed25519) || 32-Byte-Seed.
// Hex nehmen wir bewusst nicht an: Eine Adresse sieht genauso aus, und die kennt jeder.
const PREFIX = 'iotaprivkey';
const CHARS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if ((top >>> i) & 1) chk ^= g; });
  }
  return chk >>> 0;
}

const PREFIX_VALUES = [...[...PREFIX].map((c) => c.charCodeAt(0) >> 5), 0, ...[...PREFIX].map((c) => c.charCodeAt(0) & 31)];

function convertBits(data, from, to, pad) {
  let acc = 0, bits = 0;
  const out = [];
  for (const v of data) {
    acc = ((acc << from) | v) & 0xffff;
    bits += from;
    while (bits >= to) { bits -= to; out.push((acc >>> bits) & ((1 << to) - 1)); }
  }
  const rest = (acc << (to - bits)) & ((1 << to) - 1);
  if (pad) { if (bits) out.push(rest); } else if (bits >= from || rest) return null;
  return out;
}

/** 32-Byte-Seed → „iotaprivkey1…“ */
export function encodePrivateKey(seed) {
  const words = convertBits([0, ...seed], 8, 5, true);
  const chk = polymod([...PREFIX_VALUES, ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const sum = [0, 1, 2, 3, 4, 5].map((i) => (chk >>> (5 * (5 - i))) & 31);
  return `${PREFIX}1${[...words, ...sum].map((w) => CHARS[w]).join('')}`;
}

/** „iotaprivkey1…“ → 32-Byte-Seed. Fehler tragen einen i18n-Schlüssel in `key`. */
export function decodePrivateKey(text) {
  const fail = (key) => { throw Object.assign(new Error(key), { key }); };
  const s = String(text).trim();
  if (!s.startsWith(`${PREFIX}1`)) fail('key.badFormat');
  const words = [...s.slice(PREFIX.length + 1)].map((c) => CHARS.indexOf(c));
  if (words.includes(-1) || polymod([...PREFIX_VALUES, ...words]) !== 1) fail('key.badChecksum');
  const bytes = convertBits(words.slice(0, -6), 5, 8, false);
  if (bytes?.length !== 33) fail('key.badChecksum');
  if (bytes[0] !== 0) fail('key.badScheme');
  return new Uint8Array(bytes.slice(1));
}
