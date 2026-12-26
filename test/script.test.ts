import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK_SIZE, chunkText, isSpeed } from '../src/extension/script';
import { convertText } from '../src/extension/layout';

test('chunks end at line breaks', () => {
  assert.deepEqual(chunkText('ab\ncd\n\nef'), ['ab\n', 'cd\n', '\n', 'ef']);
});

test('long lines are split', () => {
  const line = 'x'.repeat(CHUNK_SIZE * 2 + 5);
  const chunks = chunkText(line);
  assert.equal(chunks.length, 3);
  assert.equal(chunks.join(''), line);
  assert.ok(chunks.every(c => [...c].length <= CHUNK_SIZE));
});

test('chunks never split a character', () => {
  const s = '😀'.repeat(40);
  const chunks = chunkText(s, 7);
  assert.equal(chunks.join(''), s);
  assert.ok(chunks.every(c => !/[\uD800-\uDBFF]$/.test(c)));
});

test('joined chunks equal the input', () => {
  const s = 'Get-ChildItem C:\\ | Where-Object { $_.Length -gt 1MB }\n' + 'a'.repeat(100) + '\nend';
  assert.equal(chunkText(s).join(''), s);
});

test('conversion keeps line breaks and tabs', () => {
  assert.equal(convertText('yz\n\tzy', 'de'), 'zy\n\tyz');
});

test('speed names', () => {
  assert.ok(isSpeed('slow'));
  for (const v of ['toString', '__proto__', '', null, 1]) assert.ok(!isSpeed(v), String(v));
});
