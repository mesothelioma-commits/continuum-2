// The look of the three voices and the account's choices, without a browser (P10.4-1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, checked, joined, patchOf } from '../src/shell/prefs.ts';
import { VOICES_STD, contrast, readVoices, varsOf } from '../src/shell/voices.ts';

test('only what was chosen for a voice sets anything, and only for that voice', () => {
    assert.ok(varsOf(VOICES_STD).every(([, v]) => v === null));
    const set = varsOf({ ...VOICES_STD, speech: { color: '#112233', size: 125, italic: false } }).filter(([, v]) => v !== null);
    assert.deepEqual(set, [['--speech-size', 'calc(var(--size) * 1.25)'], ['--speech-color', '#112233'], ['--speech-style', 'normal']]);
});
test('anything odd is as if it had not been chosen, and the rest stays', () => {
    assert.deepEqual(readVoices({ speech: { font: 'constructor', size: 7, color: 'red;}*{', italic: 'yes', bold: true }, action: 4 }), { narration: {}, speech: { bold: true }, action: {} });
    const p = checked({ theme: 'Nothing', strip: ['people', 'x'], pins: 'x', voices: null, leading: 2 } as never);
    assert.deepEqual([p.theme, p.pins, p.voices, p.leading], [DEFAULTS.theme, DEFAULTS.pins, VOICES_STD, 2]);
});
test('contrast is WCAG\'s', () => { assert.equal(contrast('#000000', '#ffffff'), 21); assert.ok(Math.abs(contrast('#777777', '#ffffff') - 4.48) < 0.01); });
test('the account\'s word counts over this device\'s, what was not sent yet over both, and what is this device\'s stays', () => {
    const here = { ...DEFAULTS, theme: 'Light' as const, leading: 2, size: 26, left: true };
    const p = joined(here, { theme: 'AMOLED' }, { marks: true, theme: 'Contrast' });
    assert.deepEqual([p.theme, p.leading, p.marks, p.size, p.left], ['Light', DEFAULTS.leading, true, 26, true]);
    assert.deepEqual(joined(here, { size: 14, left: false }, {}).size, 26, 'the server cannot set what is the device\'s');
    assert.deepEqual(patchOf({ marks: DEFAULTS.marks, leading: 2 }), { marks: null, leading: 2 });
});
