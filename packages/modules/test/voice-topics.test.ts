import test from 'node:test';
import assert from 'node:assert/strict';
import { mentionsTopic } from '../src/prompt.ts';

test('voice topics require complete words and literal phrases', () => {
    for (const [text, topic] of [['happy apparently happens', 'app'], ['profile', 'file'], ['entitled', 'title'], ['rename it', 'name it'], ['\u00e9app', 'app'], ['app2', 'app'], ['abc', '.*'], ['file_name', 'file']] as const)
        assert.equal(mentionsTopic(text, topic), false, text);
    for (const [text, topic] of [['An APP!', 'app'], ['Name  it?', 'name it'], ['(C++)', 'c++'], ['caf\u00e9!', 'cafe\u0301'], ['file.', 'file']] as const)
        assert.equal(mentionsTopic(text, topic), true, text);
});
