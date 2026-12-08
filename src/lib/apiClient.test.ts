import test from 'node:test';
import assert from 'node:assert/strict';
import { apiClient } from './apiClient';

test('group management and email use the Cloudflare request contracts', async () => {
  const originalFetch = globalThis.fetch;
  const requests: { path: string; options?: RequestInit }[] = [];
  globalThis.fetch = async (input, options) => {
    requests.push({ path: String(input), options });
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await apiClient.saveGroup({
      code: 'HQ', name: 'HQ', visibilityMode: 'custom', visibleMemberIds: ['member-1'],
    });
    await apiClient.setGroupMembership('HQ', 'member-1', 'approver');
    const email = { channel: 'email' as const, target: 'recipient@example.test', pdfBase64: 'must-not-send' };
    await apiClient.dispatchDocument('doc-1', email);
    assert.deepEqual(JSON.parse(String(requests[0].options?.body)), {
      code: 'HQ', name: 'HQ', visibilityMode: 'custom', visibleMemberIds: ['member-1'],
    });
    assert.equal(requests[1].path, '/api/groups/HQ/members/member-1');
    assert.equal(requests[1].options?.method, 'PUT');
    assert.deepEqual(JSON.parse(String(requests[1].options?.body)), { groupRole: 'approver' });
    assert.deepEqual(JSON.parse(String(requests[2].options?.body)), {
      channel: 'email', target: 'recipient@example.test',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
