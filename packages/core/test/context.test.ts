import { test } from 'node:test';
import assert from 'node:assert/strict';
import { narrow, type Context } from '@cn2/core';

const base: Context = Object.freeze<Context>({
    accountId: '00000000-0000-4000-8000-000000000001', worldId: null, campaignId: null, branchId: null, actorId: null,
    principal: { kind: 'account', id: '00000000-0000-4000-8000-000000000001' }, authEpoch: 1, baseRevision: null,
    now: new Date('2026-01-01T09:00:00Z'), traceId: 't1', signal: new AbortController().signal,
});

test('narrow fixes a branch and revision, keeps the principal and trace, and returns a frozen copy', () => {
    const c = narrow(base, { branchId: '00000000-0000-4000-8000-000000000002', baseRevision: 'r1' });
    assert.equal(c.branchId, '00000000-0000-4000-8000-000000000002');
    assert.equal(c.baseRevision, 'r1');
    assert.equal(c.traceId, 't1');
    assert.equal(base.branchId, null);
    assert.ok(Object.isFrozen(c));
});
