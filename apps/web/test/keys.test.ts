// The keys one can choose (P10.2-6, Early-T34), without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS_STD, comboOf, isSingle, readKeys, refused } from '../src/shell/keys.ts';

const k = (key: string, code = '', held: Partial<Record<'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey', boolean>> = {}) => comboOf({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...held });

test('a press is named the same way on every keyboard', () => {
    assert.deepEqual([k('k', 'KeyK', { ctrlKey: true }), k('k', 'KeyK', { metaKey: true }), k('л', 'KeyK', { ctrlKey: true }), k('˚', 'KeyK', { altKey: true })], ['Mod+K', 'Mod+K', 'Mod+K', 'Alt+K']);
    assert.deepEqual([k('?', 'Slash', { shiftKey: true }), k('/', 'Slash'), k('K', 'KeyK', { shiftKey: true }), k('F9'), k(' ')], ['?', '/', 'Shift+K', 'F9', 'Space']);
    for (const held of ['Control', 'Shift', 'Alt', 'Meta', 'Dead', 'Process']) assert.equal(k(held), null);
    assert.deepEqual(['/', 'Shift+K', 'Mod+K', 'Alt+K'].map(isSingle), [true, true, false, false]);
});

test('what the browser or writing needs is refused, and so is a key that is taken', () => {
    for (const c of ['Mod+F', 'Mod+G', 'Mod+T', 'Mod+W', 'Mod+L', 'Mod+C', 'Mod+V', 'Mod+Z', 'Mod+Enter', 'Mod+Shift+T', 'Alt+ArrowLeft', 'Mod+Alt+Q', 'Enter', 'Shift+Enter', 'Escape', 'Tab', 'Space', 'F5', 'ArrowDown']) assert.ok(refused(c, 'write', KEYS_STD), c);
    for (const c of ['/', 'Mod+K', 'Mod+Shift+X', 'Alt+N', '?']) assert.equal(refused(c, 'find', KEYS_STD), null, c);
    assert.match(refused('Mod+K', 'write', KEYS_STD)!, /Find or do/);
});

test('kept keys are checked again when read: nothing reserved, nothing twice, none stays none', () => {
    assert.deepEqual(readKeys(null), KEYS_STD); assert.deepEqual(readKeys({ find: 'Mod+F', write: 7, other: 'x' }), KEYS_STD);
    assert.deepEqual(readKeys({ find: null, write: 'Mod+K' }), { ...KEYS_STD, find: null, write: 'Mod+K' });
    assert.deepEqual(readKeys({ write: '/', stop: '/' }), { ...KEYS_STD, write: '/' });
});
