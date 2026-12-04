import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const sdkPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sdk', 'orange-bar-sdk.js');
const sdkSrc = readFileSync(sdkPath, 'utf8');

test('SDK exportiert openWalletLogin und checkLoginReturn', () => {
  assert.match(sdkSrc, /openWalletLogin\s*\(/);
  assert.match(sdkSrc, /checkLoginReturn\s*\(/);
  assert.match(sdkSrc, /app_login=1/);
  assert.match(sdkSrc, /ob_login/);
});