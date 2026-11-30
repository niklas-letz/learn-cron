import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, parse } from '../src/cron.js';
import { LEVELS, createQuestionGenerator } from '../src/generator.js';

/** Deterministic PRNG (mulberry32) so failures are reproducible. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

for (const level of LEVELS) {
  test(`${level}: every question is valid and described consistently`, () => {
    const generator = createQuestionGenerator({ random: seeded(42) });
    for (let i = 0; i < 300; i++) {
      const { expression, description } = generator.next(level);
      assert.equal(parse(expression).ok, true, expression);
      assert.equal(description, describe(expression));
      assert.match(description, /^At .+\.$/);
      assert.doesNotMatch(description, /undefined|NaN/, expression);
    }
  });
}

test('easy questions restrict at most one day field', () => {
  const generator = createQuestionGenerator({ random: seeded(7) });
  for (let i = 0; i < 200; i++) {
    const [, , dayOfMonth, month, dayOfWeek] = generator.next('easy').expression.split(' ');
    assert.ok([dayOfMonth, month, dayOfWeek].filter((token) => token !== '*').length <= 1);
  }
});

test('the same seed produces the same questions', () => {
  const run = () => {
    const generator = createQuestionGenerator({ random: seeded(123) });
    return Array.from({ length: 20 }, () => generator.next('hard').expression);
  };
  assert.deepEqual(run(), run());
});

test('recent questions are not repeated', () => {
  const generator = createQuestionGenerator({ random: seeded(9), memory: 30 });
  const expressions = Array.from({ length: 30 }, () => generator.next('medium').expression);
  assert.equal(new Set(expressions).size, expressions.length);
});
