import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeClock, seqIds } from '@cn2/testkit';
import { Id } from '@cn2/contracts';

test('the fake clock only moves when told', () => {
    const c = fakeClock();
    assert.equal(c.now().toISOString(), '2026-01-01T09:00:00.000Z');
    c.advance(60_000);
    assert.equal(c.now().toISOString(), '2026-01-01T09:01:00.000Z');
});
test('sequential ids are valid uuids and distinct', () => {
    const ids = seqIds();
    const a = ids.next(), b = ids.next();
    assert.notEqual(a, b);
    assert.ok(Id.safeParse(a).success && Id.safeParse(b).success);
});
