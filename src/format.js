/**
 * Pure formatting helpers that turn data into display strings or HTML.
 * Everything inserted into HTML goes through escapeHtml().
 */
import { FIELDS } from './cron.js';

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/**
 * An expression as HTML with each field wrapped in a span colored by its position.
 * Whitespace is kept as-is so the result lines up character for character with the input.
 * @param {string} text
 * @param {{ active?: number, invalid?: number, wrong?: boolean[] | null }} [marks]
 *   active: field under the caret; invalid: field with a syntax error; wrong[i]: field i is incorrect.
 */
export function highlightExpression(text, { active = -1, invalid = -1, wrong = null } = {}) {
  if (text.trimStart().startsWith('@')) return `<span class="tok tok-macro">${escapeHtml(text)}</span>`;

  let fieldIndex = 0;
  return text
    .split(/(\s+)/)
    .map((piece) => {
      if (piece === '' || /^\s/.test(piece)) return piece;
      const index = fieldIndex++;
      if (index >= FIELDS.length) return `<span class="tok tok-extra">${escapeHtml(piece)}</span>`;

      const classes = ['tok', `tok-${index}`];
      if (index === active) classes.push('is-active');
      if (index === invalid) classes.push('is-invalid');
      if (wrong?.[index]) classes.push('is-wrong');
      return `<span class="${classes.join(' ')}">${escapeHtml(piece)}</span>`;
    })
    .join('');
}

const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** @param {Date} date e.g. "Mon, Aug 2, 2027, 00:05" in the viewer's locale. */
export const formatDateTime = (date) => dateTimeFormat.format(date);
