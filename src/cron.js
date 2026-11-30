/**
 * Cron expression engine: parse, describe, compare and schedule standard
 * five-field cron expressions.
 *
 * Semantics follow Vixie cron, the cron shipped with most Linux distributions:
 * - Fields are minute, hour, day of month, month and day of week.
 * - Month accepts 1-12 or JAN-DEC. Day of week accepts 0-7 (0 and 7 are Sunday) or SUN-SAT.
 * - When both day of month and day of week are restricted, a day matches if EITHER matches,
 *   unless one of the two fields starts with "*" (e.g. "*\/2"); then BOTH must match.
 *
 * The module is pure (no DOM access), so it runs unchanged in the browser and in Node.
 */

/** Field positions within an expression. */
export const FIELD = Object.freeze({ MINUTE: 0, HOUR: 1, DAY_OF_MONTH: 2, MONTH: 3, DAY_OF_WEEK: 4 });

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * @typedef {object} FieldDef
 * @property {number} index      Position in the expression (see FIELD).
 * @property {string} label      Short name shown in the UI ("day of month").
 * @property {string} unit       Name used in descriptions ("day-of-month").
 * @property {number} min        Smallest allowed value.
 * @property {number} max        Largest value of the field's range.
 * @property {number} [maxInput] Largest value accepted as input, if different from max (7 = Sunday).
 * @property {string} [prefix]   Word put before a lone value in descriptions ("minute 5").
 * @property {string[]} [aliases]  Accepted names (JAN, MON, ...).
 * @property {number} [aliasOffset] Value of the first alias.
 * @property {(value: number) => string} [name] Display name of a value.
 */

/** @type {readonly FieldDef[]} */
export const FIELDS = Object.freeze([
  { index: 0, label: 'minute', unit: 'minute', min: 0, max: 59, prefix: 'minute' },
  { index: 1, label: 'hour', unit: 'hour', min: 0, max: 23, prefix: 'hour' },
  { index: 2, label: 'day of month', unit: 'day-of-month', min: 1, max: 31, prefix: 'day-of-month' },
  {
    index: 3, label: 'month', unit: 'month', min: 1, max: 12,
    aliases: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
    aliasOffset: 1,
    name: (value) => MONTH_NAMES[value - 1],
  },
  {
    index: 4, label: 'day of week', unit: 'day-of-week', min: 0, max: 6, maxInput: 7,
    aliases: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'],
    aliasOffset: 0,
    name: (value) => DAY_NAMES[value % 7],
  },
].map(Object.freeze));

const MACROS = Object.freeze({
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
});

/** How far ahead nextRuns() searches. Feb 29 on a given weekday can be years away. */
const SEARCH_YEARS = 8;
const WHOLE_NUMBER = /^\d+$/;

/**
 * @typedef {object} Part One comma-separated piece of a field.
 * @property {'any'|'step'|'range'|'offsetStep'|'single'} type
 * @property {number} start
 * @property {number} end
 * @property {number} step
 *
 * @typedef {object} Field
 * @property {FieldDef} def
 * @property {string} raw          The field as typed.
 * @property {Part[]} parts
 * @property {Set<number>} values  Every value the field matches (day of week normalized to 0-6).
 * @property {boolean} star        Starts with "*" — matters for the day-of-month/day-of-week rule.
 *
 * @typedef {object} ParseSuccess
 * @property {true} ok
 * @property {string} source
 * @property {Field[]} fields
 * @property {string} [macro]      Set when the input was a shortcut such as "@daily".
 *
 * @typedef {object} ParseFailure
 * @property {false} ok
 * @property {string} error        Human-readable explanation.
 * @property {number} field        Index of the offending field, or -1 if not field-specific.
 * @property {boolean} incomplete  True when the input simply has too few fields so far.
 * @property {string[]} missing    Labels of the missing fields (when incomplete).
 *
 * @typedef {ParseSuccess | ParseFailure} ParseResult
 */

class CronSyntaxError extends Error {
  /** @param {string} message @param {{ field?: number, missing?: string[] }} [details] */
  constructor(message, { field = -1, missing = [] } = {}) {
    super(message);
    this.name = 'CronSyntaxError';
    this.field = field;
    this.missing = missing;
  }
}

// ------------------------------------------------------------------ parsing

/** @param {string} text @param {FieldDef} def */
function parseValue(text, def) {
  const fail = (message) => new CronSyntaxError(message, { field: def.index });
  const max = def.maxInput ?? def.max;
  let value;

  if (WHOLE_NUMBER.test(text)) {
    value = Number(text);
  } else {
    const aliasIndex = def.aliases?.indexOf(text.toUpperCase()) ?? -1;
    if (aliasIndex === -1) {
      const hint = def.aliases ? ` Use ${def.min}–${max} or ${def.aliases[0]}–${def.aliases.at(-1)}.` : '';
      throw fail(`"${text}" is not a valid ${def.unit} value.${hint}`);
    }
    value = aliasIndex + def.aliasOffset;
  }

  if (value < def.min || value > max) {
    throw fail(`${value} is out of range for ${def.unit} (allowed: ${def.min}–${max}).`);
  }
  return value;
}

/** @param {string} piece @param {FieldDef} def @returns {Part} */
function parsePart(piece, def) {
  const fail = (message) => new CronSyntaxError(`"${piece}": ${message}`, { field: def.index });
  const [base, stepText, ...extra] = piece.split('/');
  if (extra.length > 0) throw fail('only one "/" is allowed.');

  const hasStep = stepText !== undefined;
  if (hasStep && (!WHOLE_NUMBER.test(stepText) || Number(stepText) < 1)) {
    throw fail('the step after "/" must be a whole number of at least 1.');
  }
  const step = hasStep ? Number(stepText) : 1;

  if (base === '*') {
    return { type: step > 1 ? 'step' : 'any', start: def.min, end: def.max, step };
  }

  const bounds = base.split('-');
  if (bounds.length > 2) throw fail('a range has exactly one "-".');
  if (bounds.length === 2) {
    const start = parseValue(bounds[0], def);
    const end = parseValue(bounds[1], def);
    if (start > end) throw fail(`range start ${start} is after its end ${end}.`);
    return { type: 'range', start, end, step };
  }

  const start = parseValue(base, def);
  return hasStep
    ? { type: 'offsetStep', start, end: def.max, step } // "5/15" means "5-max/15"
    : { type: 'single', start, end: start, step: 1 };
}

/** @param {string} raw @param {FieldDef} def @returns {Field} */
function parseField(raw, def) {
  const parts = raw.split(',').map((piece) => {
    if (piece === '') {
      throw new CronSyntaxError(`Empty value in the ${def.label} field (check your commas).`, { field: def.index });
    }
    return parsePart(piece, def);
  });

  const values = new Set();
  for (const { start, end, step } of parts) {
    for (let value = start; value <= end; value += step) {
      values.add(def.index === FIELD.DAY_OF_WEEK ? value % 7 : value);
    }
  }
  if (values.size === 0) {
    throw new CronSyntaxError(`The ${def.label} field "${raw}" matches no values.`, { field: def.index });
  }
  return { def, raw, parts, values, star: raw.startsWith('*') };
}

/** @param {string} text @returns {Field[]} */
function parseFields(text) {
  const tokens = text.split(/\s+/);
  if (tokens.length < FIELDS.length) {
    const missing = FIELDS.slice(tokens.length).map((def) => def.label);
    throw new CronSyntaxError(
      `Expected ${FIELDS.length} fields, got ${tokens.length}. Still missing: ${missing.join(', ')}.`,
      { field: tokens.length, missing },
    );
  }
  if (tokens.length > FIELDS.length) {
    throw new CronSyntaxError(
      `Too many fields: expected ${FIELDS.length}, got ${tokens.length}. Standard cron has no seconds or year field.`,
      { field: FIELDS.length },
    );
  }
  return tokens.map((token, i) => parseField(token, FIELDS[i]));
}

/**
 * Parse a cron expression or shortcut such as "@daily". Never throws for bad input.
 * @param {string} input
 * @returns {ParseResult}
 */
export function parse(input) {
  const source = String(input ?? '').trim();
  try {
    if (!source) throw new CronSyntaxError('Enter a cron expression.');
    if (!source.startsWith('@')) return { ok: true, source, fields: parseFields(source) };

    const macro = source.toLowerCase();
    if (macro === '@reboot') throw new CronSyntaxError('@reboot runs once at startup — it has no time schedule.');
    if (!Object.hasOwn(MACROS, macro)) {
      throw new CronSyntaxError(`Unknown shortcut "${source}". Known: ${Object.keys(MACROS).join(', ')}.`);
    }
    return { ok: true, source, macro, fields: parseFields(MACROS[macro]) };
  } catch (error) {
    if (!(error instanceof CronSyntaxError)) throw error;
    return {
      ok: false,
      error: error.message,
      field: error.field,
      incomplete: error.missing.length > 0,
      missing: error.missing,
    };
  }
}

// --------------------------------------------------------------- describing

function ordinal(n) {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const lastTwo = n % 100;
  return n + (suffixes[(lastTwo - 20) % 10] || suffixes[lastTwo] || suffixes[0]);
}

function joinList(items) {
  if (items.length <= 2) return items.join(' and ');
  return `${items.slice(0, -1).join(', ')}, and ${items.at(-1)}`;
}

const nameOf = (def, value) => (def.name ? def.name(value) : String(value));
const pad2 = (n) => String(n).padStart(2, '0');
const isSingle = (field) => field.parts.length === 1 && field.parts[0].type === 'single';
const isAny = (field) => field.parts.length === 1 && field.parts[0].type === 'any';

/** @param {Part} part @param {FieldDef} def */
function describePart(part, def) {
  const every = part.step > 1 ? `every ${ordinal(part.step)} ${def.unit}` : `every ${def.unit}`;
  switch (part.type) {
    case 'any':
    case 'step':
      return every;
    case 'range':
    case 'offsetStep':
      // A range over the whole field ("0-59/30") reads better as a plain step.
      if (part.start === def.min && part.end >= def.max) return every;
      return `${every} from ${nameOf(def, part.start)} through ${nameOf(def, part.end)}`;
    default:
      return nameOf(def, part.start);
  }
}

/** @param {Field} field */
function describeField({ def, parts }) {
  const texts = parts.map((part) => describePart(part, def));
  if (def.prefix && parts[0].type === 'single') texts[0] = `${def.prefix} ${texts[0]}`;
  return joinList(texts);
}

function describeTime(minute, hour) {
  if (isSingle(minute) && isSingle(hour)) {
    return `${pad2(hour.parts[0].start)}:${pad2(minute.parts[0].start)}`;
  }
  const minutes = describeField(minute);
  return isAny(hour) ? minutes : `${minutes} past ${describeField(hour)}`;
}

function describeDays(dayOfMonth, dayOfWeek) {
  const hasDayOfMonth = !isAny(dayOfMonth);
  let text = hasDayOfMonth ? ` on ${describeField(dayOfMonth)}` : '';
  if (!isAny(dayOfWeek)) {
    let joiner = ' on ';
    if (hasDayOfMonth) joiner = dayOfMonth.star || dayOfWeek.star ? " if it's on " : ' and on ';
    text += joiner + describeField(dayOfWeek);
  }
  return text;
}

/**
 * Describe an expression in plain English, e.g. "At 00:05 in August.".
 * @param {string | ParseResult} expression Text or an already parsed expression.
 * @returns {string | null} null if the expression is invalid.
 */
export function describe(expression) {
  const parsed = typeof expression === 'string' ? parse(expression) : expression;
  if (!parsed?.ok) return null;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = parsed.fields;
  const months = isAny(month) ? '' : ` in ${describeField(month)}`;
  return `At ${describeTime(minute, hour)}${describeDays(dayOfMonth, dayOfWeek)}${months}.`;
}

// ---------------------------------------------------------------- comparing

function sameSet(a, b) {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

/** Whether a calendar day matches, following the Vixie day-of-month/day-of-week rule. */
function dayMatches(fields, dayOfMonth, dayOfWeek) {
  const dom = fields[FIELD.DAY_OF_MONTH];
  const dow = fields[FIELD.DAY_OF_WEEK];
  if (dom.star || dow.star) return dom.values.has(dayOfMonth) && dow.values.has(dayOfWeek);
  return dom.values.has(dayOfMonth) || dow.values.has(dayOfWeek);
}

/** Every (day of month, day of week) pair occurs in real calendars, so checking all 31×7 is exact. */
function sameDays(a, b) {
  for (let dayOfMonth = 1; dayOfMonth <= 31; dayOfMonth++) {
    for (let dayOfWeek = 0; dayOfWeek <= 6; dayOfWeek++) {
      if (dayMatches(a.fields, dayOfMonth, dayOfWeek) !== dayMatches(b.fields, dayOfMonth, dayOfWeek)) return false;
    }
  }
  return true;
}

/**
 * Compare two valid expressions by meaning rather than text.
 * @param {ParseSuccess} a
 * @param {ParseSuccess} b
 * @returns {{ equal: boolean, fieldDiff: boolean[] }} fieldDiff[i] is true when field i behaves differently.
 */
export function compare(a, b) {
  const fieldDiff = a.fields.map((field, i) => !sameSet(field.values, b.fields[i].values));
  const daysEqual = sameDays(a, b);

  if (daysEqual) {
    fieldDiff[FIELD.DAY_OF_MONTH] = false;
    fieldDiff[FIELD.DAY_OF_WEEK] = false;
  } else if (!fieldDiff[FIELD.DAY_OF_MONTH] && !fieldDiff[FIELD.DAY_OF_WEEK]) {
    // Same values but a different matching rule ("*" vs explicit): both fields are involved.
    fieldDiff[FIELD.DAY_OF_MONTH] = true;
    fieldDiff[FIELD.DAY_OF_WEEK] = true;
  }

  const equal = daysEqual && !fieldDiff[FIELD.MINUTE] && !fieldDiff[FIELD.HOUR] && !fieldDiff[FIELD.MONTH];
  return { equal, fieldDiff };
}

// --------------------------------------------------------------- scheduling

/**
 * The next run times, in local time, strictly after `after`.
 * Skips whole months, days and hours that cannot match, so it stays fast for sparse schedules.
 * @param {ParseResult} parsed
 * @param {{ count?: number, after?: Date }} [options]
 * @returns {Date[]}
 */
export function nextRuns(parsed, { count = 5, after = new Date() } = {}) {
  if (!parsed?.ok) return [];
  const [minute, hour, , month] = parsed.fields;
  const runs = [];

  const cursor = new Date(after);
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  const limit = new Date(after);
  limit.setFullYear(limit.getFullYear() + SEARCH_YEARS);

  while (runs.length < count && cursor < limit) {
    if (!month.values.has(cursor.getMonth() + 1)) {
      cursor.setMonth(cursor.getMonth() + 1, 1);
      cursor.setHours(0, 0, 0, 0);
    } else if (!dayMatches(parsed.fields, cursor.getDate(), cursor.getDay())) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
    } else if (!hour.values.has(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
    } else if (!minute.values.has(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
    } else {
      runs.push(new Date(cursor));
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
    }
  }
  return runs;
}

// ------------------------------------------------------------------ editing

/**
 * Which field a text position falls in: 0-4, or -1 for shortcuts like "@daily".
 * Whitespace right after a field already belongs to the next field.
 * @param {string} text
 * @param {number} position
 */
export function fieldIndexAt(text, position) {
  if (text.trimStart().startsWith('@')) return -1;
  const before = text.slice(0, position).trimStart();
  if (before === '') return 0;
  return Math.min(before.split(/\s+/).length - 1, FIELDS.length - 1);
}
