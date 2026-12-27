// P06.2: the engine's own choices about time, checked across a whole week (parity scenarios compare them with v1 by kind,
// since each engine chooses from its own record keys).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { when } from '../src/index.ts';

test('P06.2 a reply comes in waking hours from a person and in office hours from a business, at least 40 minutes on', () => {
    for (let m = 0; m < 7 * 24 * 60; m += 7) {
        const since = when.addMinutes('2026-01-05T00:00:00', m);
        for (const kind of ['person', 'business'] as const) {
            for (const k of ['a', 'b', 'c', 'd']) {
                const at = when.replyTime(since, `${k}|${since}|${kind}`, kind);
                const d = new Date(Date.parse(`${at}Z`)), h = d.getUTCHours() + d.getUTCMinutes() / 60, day = d.getUTCDay();
                assert.ok(when.diffMinutes(since, at) >= 40, `${kind} ${since}: ${at} is too soon`);
                if (kind === 'person') assert.ok(h >= 8 && h < 23, `${since}: ${at} is outside waking hours`);
                else assert.ok(day >= 1 && day <= 5 && h >= 9 && h < 17, `${since}: ${at} is outside office hours`);
                assert.equal(when.replyTime(since, `${k}|${since}|${kind}`, kind), at, 'the same inputs give the same time');
            }
        }
    }
});

test('P06.2 times: real dates only, times of day mean the next time the clock reaches them, and recurring dates parse as v1 read them', () => {
    assert.equal(when.stamp('2026-02-28 23:59'), '2026-02-28T23:59:00');
    assert.equal(when.stamp('2026-02-29T10:00'), null);
    assert.equal(when.stamp('2026-01-01T24:00'), '2026-01-02T00:00:00');
    assert.equal(when.clockTarget('2026-01-01T15:00:00', '3 pm'), '2026-01-01T15:00:00');
    assert.equal(when.clockTarget('2026-01-01T15:00:00', '9:00'), '2026-01-02T09:00:00');
    assert.equal(when.clockTarget('2026-01-01T15:00:00', '13 pm'), null);
    assert.deepEqual(when.parseWhen('fri-mon'), { every: 'week', days: [0, 1, 5, 6] });
    assert.deepEqual(when.parseWhen('last sun of oct'), { every: 'year', nth: -1, day: 0, month: 9 });
    assert.deepEqual(when.parseWhen('12-31..01-01'), { every: 'year', from: '12-31', to: '01-01' });
    assert.equal(when.parseWhen('fifth fri'), null);
});
