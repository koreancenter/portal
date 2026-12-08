import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSafeAppOrigin } from './security';

test('outbound links use only the configured or canonical origin', () => {
  assert.equal(resolveSafeAppOrigin(), 'https://portal.koreancenter.net');
  assert.equal(resolveSafeAppOrigin('https://portal.example.test/path'), 'https://portal.example.test');
  assert.equal(resolveSafeAppOrigin('https://user:password@attacker.example.test'), 'https://portal.koreancenter.net');
  assert.equal(resolveSafeAppOrigin('javascript:alert(1)'), 'https://portal.koreancenter.net');
});
