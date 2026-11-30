import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeHtml, highlightExpression } from '../src/format.js';

test('escapeHtml() escapes all HTML-significant characters', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

test('highlightExpression() colors fields by position and keeps whitespace', () => {
  const html = highlightExpression('5  0 *');
  assert.equal(html, '<span class="tok tok-0">5</span>  <span class="tok tok-1">0</span> <span class="tok tok-2">*</span>');
});

test('highlightExpression() applies state marks', () => {
  const html = highlightExpression('5 0 * 8 *', { active: 1, invalid: 3, wrong: [true, false, false, false, false] });
  assert.match(html, /tok-0 is-wrong/);
  assert.match(html, /tok-1 is-active/);
  assert.match(html, /tok-3 is-invalid/);
});

test('highlightExpression() flags extra fields and escapes input', () => {
  assert.match(highlightExpression('1 2 3 4 5 6'), /tok-extra">6</);
  assert.doesNotMatch(highlightExpression('<b> * * * *'), /<b>/);
});

test('highlightExpression() treats shortcuts as one token', () => {
  assert.equal(highlightExpression('@daily'), '<span class="tok tok-macro">@daily</span>');
});
