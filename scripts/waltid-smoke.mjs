#!/usr/bin/env node
/** Schnellcheck: erreichen Issuer2/Verifier2 die konfigurierten URLs? */
const issuer = (process.env.ORANGE_WALTID_ISSUER_URL || '').replace(/\/+$/, '');
const verifier = (process.env.ORANGE_WALTID_VERIFIER_URL || '').replace(/\/+$/, '');

async function ping(name, url, path) {
  if (!url) {
    console.log(`[skip] ${name}: URL nicht gesetzt`);
    return 0;
  }
  try {
    const res = await fetch(`${url}${path}`, { headers: { Accept: 'application/json' } });
    console.log(`${res.ok ? '✓' : '✗'} ${name} ${url}${path} → ${res.status}`);
    return res.ok ? 0 : 1;
  } catch (err) {
    console.log(`✗ ${name} ${url}${path} → ${err.message}`);
    return 1;
  }
}

let code = 0;
code += await ping('Issuer2', issuer, '/.well-known/openid-credential-issuer/openid4vci');
if (verifier) {
  const res = await fetch(`${verifier}/verification-session/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dcqlQuery: { credentials: [{ id: 'cred1', format: 'jwt_vc_json' }] } }),
  }).catch((e) => ({ ok: false, status: e.message }));
  if (res.ok) console.log(`✓ Verifier2 ${verifier}/verification-session/create → ${res.status}`);
  else console.log(`✗ Verifier2 ${verifier} → ${res.status || res}`);
  if (!res.ok) code = 1;
}
process.exit(code);