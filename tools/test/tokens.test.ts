import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OUT, wanted } from '../gen-tokens.ts';

test('the web app\'s colours and sizes are the design\'s (else: node tools/gen-tokens.ts --write)', () => assert.equal(readFileSync(OUT, 'utf8'), wanted()));
