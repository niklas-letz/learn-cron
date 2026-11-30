/**
 * Random quiz questions at three difficulty levels.
 *
 * A question is a canonical cron expression plus its English description. Answers are graded
 * by meaning, so any equivalent expression is accepted — the expression here is just one of them.
 */
import { describe, parse } from './cron.js';

export const LEVELS = Object.freeze(['easy', 'medium', 'hard']);

const FIELD_KEYS = ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'];
const MAX_ATTEMPTS = 200;
const DEFAULT_EXPRESSION = '5 0 * 8 *';

/**
 * Value pools per field. Day of month stays within 1-28 so every question is valid in every month.
 * `common` values appear more often because they are what real crontabs use.
 */
const SPECS = {
  minute: { min: 0, max: 59, common: [0, 5, 10, 15, 20, 30, 45], steps: [2, 5, 10, 15, 20, 30], ranges: ['0-29', '30-59', '0-14', '45-59'] },
  hour: { min: 0, max: 23, common: [0, 1, 4, 6, 8, 9, 12, 17, 18, 22], steps: [2, 3, 4, 6, 12], ranges: ['9-17', '8-18', '0-6', '22-23', '1-5'] },
  dayOfMonth: { min: 1, max: 28, common: [1, 1, 15, 10, 20], steps: [2, 3, 5, 7, 10], ranges: ['1-7', '1-15', '15-28', '8-14'] },
  month: { min: 1, max: 12, common: [1, 3, 6, 8, 12], steps: [2, 3, 4, 6], ranges: ['1-3', '6-8', '4-9', '10-12'] },
  dayOfWeek: { min: 0, max: 6, common: [0, 1, 5, 6], steps: [], ranges: ['1-5', '1-5', '0-4', '1-3', '3-5'] },
};

/**
 * Relative weight of each token kind per field, plus constraints on the day fields.
 * - maxDayFields: how many of day of month / month / day of week may be restricted at once.
 * - allowBothDayFields: whether day of month and day of week may both be set (the OR rule).
 */
const PROFILES = {
  easy: {
    minute: { single: 8, star: 1, step: 2 },
    hour: { single: 6, star: 3 },
    dayOfMonth: { star: 8, single: 1 },
    month: { star: 8, single: 1 },
    dayOfWeek: { star: 7, single: 2 },
    maxDayFields: 1,
    allowBothDayFields: false,
  },
  medium: {
    minute: { single: 6, step: 2, list: 1, range: 1 },
    hour: { single: 5, star: 2, step: 2, range: 2, list: 1 },
    dayOfMonth: { star: 6, single: 2, list: 1, range: 1, step: 1 },
    month: { star: 6, single: 2, list: 1, range: 1, step: 1 },
    dayOfWeek: { star: 5, single: 2, range: 2, list: 1 },
    maxDayFields: 2,
    allowBothDayFields: false,
  },
  hard: {
    minute: { single: 3, step: 2, list: 2, range: 2, rangeStep: 2, offsetStep: 1 },
    hour: { single: 3, star: 1, step: 2, range: 2, list: 2, rangeStep: 2 },
    dayOfMonth: { star: 4, single: 2, list: 2, range: 2, step: 1, rangeStep: 1 },
    month: { star: 4, single: 2, list: 2, range: 2, step: 1, offsetStep: 1 },
    dayOfWeek: { star: 4, single: 2, range: 2, list: 2 },
    maxDayFields: 3,
    allowBothDayFields: true,
  },
};

const integersBetween = (min, max) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** Builders for each kind of field token, e.g. "5", "*\/15", "1-5", "0-20/5". */
const TOKEN_MAKERS = {
  star: () => '*',
  single: (spec, rng) => String(rng.chance(0.6) ? rng.pick(spec.common) : rng.int(spec.min, spec.max)),
  step: (spec, rng) => `*/${rng.pick(spec.steps)}`,
  list: (spec, rng) => {
    const pool = rng.chance(0.5) ? [...new Set(spec.common)] : integersBetween(spec.min, spec.max);
    return rng.sample(pool, rng.int(2, 3)).sort((a, b) => a - b).join(',');
  },
  range: (spec, rng) => {
    if (rng.chance(0.5)) return rng.pick(spec.ranges);
    const start = rng.int(spec.min, spec.max - 1);
    return `${start}-${rng.int(start + 1, spec.max)}`;
  },
  rangeStep: (spec, rng) => {
    const step = rng.pick(spec.steps);
    const start = rng.int(spec.min, Math.max(spec.min, spec.max - step * 2));
    const end = rng.int(Math.min(start + step * 2, spec.max), spec.max);
    return `${start}-${end}/${step}`;
  },
  offsetStep: (spec, rng) => {
    const step = rng.pick(spec.steps.filter((n) => n > 1));
    return `${spec.min + rng.int(1, step - 1)}/${step}`;
  },
};

/** Small helpers over a random() function returning numbers in [0, 1). */
function createRng(random) {
  const int = (min, max) => min + Math.floor(random() * (max - min + 1));
  return {
    int,
    chance: (probability) => random() < probability,
    pick: (items) => items[int(0, items.length - 1)],
    sample(items, count) {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = int(0, i);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy.slice(0, count);
    },
    weighted(weights) {
      const entries = Object.entries(weights);
      let remaining = random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
      for (const [key, weight] of entries) {
        remaining -= weight;
        if (remaining < 0) return key;
      }
      return entries.at(-1)[0];
    },
  };
}

/** Whether a candidate respects the profile's day-field rules. */
function fitsProfile(tokens, profile) {
  const [, , dayOfMonth, month, dayOfWeek] = tokens;
  const restrictedDays = [dayOfMonth, month, dayOfWeek].filter((token) => token !== '*').length;
  if (restrictedDays > profile.maxDayFields) return false;
  if (dayOfMonth !== '*' && dayOfWeek !== '*') {
    // A "*"-prefixed day of month switches cron to AND semantics — too obscure for a quiz.
    return profile.allowBothDayFields && !dayOfMonth.startsWith('*');
  }
  return true;
}

/**
 * @param {{ random?: () => number, memory?: number }} [options]
 *   random: source of randomness (inject a seeded one for reproducible tests).
 *   memory: how many recent expressions to avoid repeating.
 */
export function createQuestionGenerator({ random = Math.random, memory = 30 } = {}) {
  const rng = createRng(random);
  const recent = [];

  function candidate(profile) {
    const tokens = FIELD_KEYS.map((key) => TOKEN_MAKERS[rng.weighted(profile[key])](SPECS[key], rng));
    return fitsProfile(tokens, profile) ? tokens.join(' ') : null;
  }

  function remember(expression) {
    recent.push(expression);
    if (recent.length > memory) recent.shift();
  }

  return {
    /**
     * @param {'easy'|'medium'|'hard'} [level]
     * @returns {{ expression: string, description: string }}
     */
    next(level = 'easy') {
      const profile = PROFILES[level] ?? PROFILES.easy;
      let fallback = DEFAULT_EXPRESSION;
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const expression = candidate(profile);
        if (!expression || !parse(expression).ok) continue;
        fallback = expression;
        if (recent.includes(expression)) continue;
        remember(expression);
        return { expression, description: describe(expression) };
      }
      return { expression: fallback, description: describe(fallback) };
    },
  };
}
