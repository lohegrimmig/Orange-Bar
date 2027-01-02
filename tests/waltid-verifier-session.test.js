import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifierSessionSucceeded } from '../server/identity/waltid-verifier-client.js';

test('verifierSessionSucceeded: status verified', () => {
  assert.equal(verifierSessionSucceeded({ status: 'verified' }), true);
  assert.equal(verifierSessionSucceeded({ status: 'failed' }), false);
});

test('verifierSessionSucceeded: policy_results', () => {
  assert.equal(verifierSessionSucceeded({ policy_results: [{ success: true }] }), true);
  assert.equal(verifierSessionSucceeded({ policy_results: [{ success: false }] }), false);
});