import assert from 'node:assert/strict';
import { describe as group, test } from 'node:test';
import { compare, describe, fieldIndexAt, nextRuns, parse } from '../src/cron.js';

group('describe()', () => {
  const cases = {
    '5 0 * 8 *': 'At 00:05 in August.',
    '* * * * *': 'At every minute.',
    '*/5 * * * *': 'At every 5th minute.',
    '0 * * * *': 'At minute 0.',
    '15 14 1 * *': 'At 14:15 on day-of-month 1.',
    '0 22 * * 1-5': 'At 22:00 on every day-of-week from Monday through Friday.',
    '23 0-20/2 * * *': 'At minute 23 past every 2nd hour from 0 through 20.',
    '5 4 * * sun': 'At 04:05 on Sunday.',
    '0 0,12 1 */2 *': 'At minute 0 past hour 0 and 12 on day-of-month 1 in every 2nd month.',
    '0 4 8-14 * *': 'At 04:00 on every day-of-month from 8 through 14.',
    '0 0 1,15 * 3': 'At 00:00 on day-of-month 1 and 15 and on Wednesday.',
    '* 4 * * *': 'At every minute past hour 4.',
    '0,15,30,45 * * * *': 'At minute 0, 15, 30, and 45.',
    '5/15 * * * *': 'At every 15th minute from 5 through 59.',
    '0-59/30 23 * * *': 'At every 30th minute past hour 23.',
    '0 0 */2 * 1': "At 00:00 on every 2nd day-of-month if it's on Monday.",
    '0 9 * 1-3 *': 'At 09:00 in every month from January through March.',
    '0 9 * * 5-7': 'At 09:00 on every day-of-week from Friday through Sunday.',
    '@daily': 'At 00:00.',
  };

  for (const [expression, text] of Object.entries(cases)) {
    test(expression, () => assert.equal(describe(expression), text));
  }

  test('returns null for invalid input', () => {
    assert.equal(describe('not cron'), null);
  });
});

group('parse()', () => {
  test('accepts names case-insensitively and normalizes Sunday', () => {
    const result = parse('0 0 * jan-Mar 7');
    assert.equal(result.ok, true);
    assert.deepEqual([...result.fields[3].values], [1, 2, 3]);
    assert.deepEqual([...result.fields[4].values], [0]);
  });

  test('expands shortcuts and remembers them', () => {
    const result = parse('@weekly');
    assert.equal(result.ok, true);
    assert.equal(result.macro, '@weekly');
  });

  const invalid = {
    '': -1,
    '* * * * * *': 5,
    '60 * * * *': 0,
    '* 24 * * *': 1,
    '* * 0 * *': 2,
    '* * * 13 *': 3,
    '* * * * 8': 4,
    '5-1 * * * *': 0,
    '*/0 * * * *': 0,
    '1/2/3 * * * *': 0,
    '1,,2 * * * *': 0,
    '* * * FOO *': 3,
    '@sometimes': -1,
    '@reboot': -1,
  };

  for (const [expression, field] of Object.entries(invalid)) {
    test(`rejects "${expression}" at field ${field}`, () => {
      const result = parse(expression);
      assert.equal(result.ok, false);
      assert.equal(result.field, field);
      assert.equal(typeof result.error, 'string');
    });
  }

  test('marks too-short input as incomplete and lists what is missing', () => {
    const result = parse('0 9');
    assert.equal(result.ok, false);
    assert.equal(result.incomplete, true);
    assert.deepEqual(result.missing, ['day of month', 'month', 'day of week']);
  });
});

group('compare()', () => {
  const equivalent = [
    ['0 9-17 * * 1-5', '0 9,10,11,12,13,14,15,16,17 * * MON-FRI'],
    ['0 0 * * 0', '0 0 * * 7'],
    ['0 0 * * 0', '@weekly'],
    ['*/15 * * * *', '0,15,30,45 * * * *'],
    ['*/15 * * * *', '0-59/15 * * * *'],
    ['5 0 * 8 *', '5 0 * aug *'],
    ['* * * * *', '* * 1-31 * 0-6'], // OR of two full sets is every day
  ];
  for (const [a, b] of equivalent) {
    test(`${a} == ${b}`, () => assert.equal(compare(parse(a), parse(b)).equal, true));
  }

  const different = [
    ['5 0 * 8 *', '0 5 * 8 *'],
    ['0 0 1 * 1', '0 0 */31 * 1'], // OR vs AND day semantics
    ['0 0 * * 1-5', '0 0 * * 0-5'],
  ];
  for (const [a, b] of different) {
    test(`${a} != ${b}`, () => assert.equal(compare(parse(a), parse(b)).equal, false));
  }

  test('reports which fields differ', () => {
    const { fieldDiff } = compare(parse('0 5 * 8 *'), parse('5 0 * 8 *'));
    assert.deepEqual(fieldDiff, [true, true, false, false, false]);
  });
});

group('nextRuns()', () => {
  const after = new Date(2026, 10, 30, 14, 39); // Mon 30 Nov 2026, 14:39 local time
  const parts = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()];

  test('finds runs months ahead', () => {
    const runs = nextRuns(parse('5 0 * 8 *'), { count: 2, after });
    assert.deepEqual(runs.map(parts), [[2027, 8, 1, 0, 5], [2027, 8, 2, 0, 5]]);
  });

  test('respects weekdays', () => {
    const runs = nextRuns(parse('0 22 * * 1-5'), { count: 3, after });
    assert.deepEqual(runs.map((date) => date.getDay()), [1, 2, 3]);
  });

  test('returns nothing for invalid input', () => {
    assert.deepEqual(nextRuns(parse('nope')), []);
  });
});

group('fieldIndexAt()', () => {
  test('maps text positions to fields', () => {
    assert.equal(fieldIndexAt('', 0), 0);
    assert.equal(fieldIndexAt('5 0 * 8 *', 0), 0);
    assert.equal(fieldIndexAt('5 0 * 8 *', 2), 1);
    assert.equal(fieldIndexAt('5 0 * 8 *', 9), 4);
    assert.equal(fieldIndexAt('5 0 ', 4), 2); // trailing space starts the next field
  });

  test('returns -1 for shortcuts', () => {
    assert.equal(fieldIndexAt('@daily', 3), -1);
  });
});
