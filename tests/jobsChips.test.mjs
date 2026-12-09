// Jobs page profile chips. Run: npm run test:node
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capChips, chipText, chipTone } from '../src/lib/jobsChips.ts';

const p = (o) => ({ accountId: 'a', name: 'Ana', state: 'needs_tailor', score: null, file: null, tailoredJobId: null, appliedAt: null, ...o });
const NOW = Date.parse('2026-12-07T12:00:00Z');

test('chip text per state', () => {
  assert.equal(chipText(p({ name: 'Raj', state: 'fixed', score: 84 }), 80), 'Raj · Fixed 84');
  assert.equal(chipText(p({ name: 'Raj', state: 'low', score: 72 }), 80), 'Raj · fixed 72 < 80');
  assert.equal(chipText(p({ name: 'Raj', state: 'low' }), 80), 'Raj · low match');
  assert.equal(chipText(p({ state: 'tailored' }), 80), 'Ana ✓ tailored');
  assert.equal(chipText(p({ state: 'tailoring' }), 80), 'Ana · tailoring…');
  assert.equal(chipText(p({ state: 'needs_tailor' }), 80), 'Ana · needs tailoring');
  assert.equal(chipText(p({ state: 'not_eligible' }), 80), 'Ana · not eligible');
  assert.equal(chipText(p({ state: 'no_fit' }), 80), 'Ana · no fit');
});

test('applied wins over state and shows relative time', () => {
  const x = p({ state: 'tailored', appliedAt: '2026-12-07T10:00:00Z' });
  assert.equal(chipText(x, 80, NOW), '✓ Ana applied 2h ago');
  assert.equal(chipTone(x), 'applied');
});

test('tones', () => {
  assert.equal(chipTone(p({ state: 'fixed' })), 'fixed');
  assert.equal(chipTone(p({ state: 'low' })), 'fixed');
  assert.equal(chipTone(p({ state: 'tailored' })), 'tailored');
  assert.equal(chipTone(p({ state: 'tailoring' })), 'tailoring');
  assert.equal(chipTone(p({ state: 'needs_tailor' })), 'todo');
  assert.equal(chipTone(p({ state: 'not_eligible' })), 'muted');
  assert.equal(chipTone(p({ state: 'no_fit' })), 'muted');
});

test('capChips only caps past max + 1', () => {
  assert.deepEqual(capChips([1, 2, 3, 4]), { shown: [1, 2, 3, 4], more: 0 });
  assert.deepEqual(capChips([1, 2, 3, 4, 5]), { shown: [1, 2, 3], more: 2 });
});
