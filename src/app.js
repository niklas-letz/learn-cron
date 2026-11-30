/**
 * Quiz controller: connects the page to the cron engine and the question generator.
 *
 * Flow: a question is "open" until it is solved or its answer is revealed. Typing re-renders the
 * expression preview at most once per animation frame; checking grades the answer by meaning.
 */
import { FIELDS, compare, describe, fieldIndexAt, nextRuns, parse } from './cron.js';
import { $, $$, play, setPressed } from './dom.js';
import { escapeHtml, formatDateTime, highlightExpression } from './format.js';
import { LEVELS, createQuestionGenerator } from './generator.js';
import { storage } from './storage.js';
import { initThemeSwitch } from './theme.js';

const HISTORY_LIMIT = 12;
const RUN_PREVIEW_COUNT = 3;
const LONG_PROMPT = 55;
const LONGER_PROMPT = 110;
const EXPRESSION_FONT = { regular: 42, compact: 30, min: 14 };
const FEEDBACK_ICONS = { success: '✓', wrong: '!', error: '×', reveal: '→' };
const compactLayout = matchMedia('(max-width: 640px)');

const ui = {
  prompt: $('#prompt'),
  questionNumber: $('#question-number'),
  expression: $('#expression'),
  mirror: $('#mirror'),
  answer: $('#answer'),
  fieldLabels: $$('#field-labels [data-field]'),
  referenceRows: $$('#ref-fields [data-field]'),
  translation: $('#translation'),
  hints: $('#hints'),
  feedback: $('#feedback'),
  checkButton: $('#btn-check'),
  hintButton: $('#btn-hint'),
  revealButton: $('#btn-reveal'),
  nextButton: $('#btn-next'),
  levelGroup: $('#level-group'),
  levelButtons: $$('[data-level]'),
  liveToggle: $('#live-toggle'),
  solved: $('#stat-solved'),
  streak: $('#stat-streak'),
  best: $('#stat-best'),
  historyCard: $('#history-card'),
  historyList: $('#history'),
  themeButtons: $$('[data-theme-choice]'),
};

const generator = createQuestionGenerator();
const savedLevel = storage.get('level', 'easy');

const state = {
  level: LEVELS.includes(savedLevel) ? savedLevel : 'easy',
  liveTranslation: storage.get('live', true) !== false,
  stats: { solved: 0, seen: 0, streak: 0, best: Number(storage.get('best', 0)) || 0 },
  questionNumber: 0,
  /** @type {Question} */
  question: null,
  /** @type {{ solved: boolean, description: string, expression: string }[]} */
  history: [],
};

/**
 * @typedef {object} Question
 * @property {string} expression   One correct answer.
 * @property {string} description  The prompt shown to the player.
 * @property {import('./cron.js').ParseSuccess} parsed
 * @property {number} attempts
 * @property {number} hintsUsed
 * @property {'open'|'solved'|'revealed'} status
 * @property {boolean[] | null} wrongFields  Fields that differ from the answer after a wrong check.
 */

const isOpen = (question) => question.status === 'open';

// ------------------------------------------------------------ parse cache

let cachedText = null;
let cachedResult = null;

/** Parse the current input once per distinct text; null for an empty input. */
function parseInput(text) {
  if (text !== cachedText) {
    cachedText = text;
    cachedResult = text.trim() ? parse(text) : null;
  }
  return cachedResult;
}

// ------------------------------------------------------------ input rendering

let renderFrame = 0;
let mirrorHtml = '';
let expressionFontSize = 0;

/** Coalesce input, caret and focus events into one render per animation frame. */
function scheduleInputRender() {
  if (!renderFrame) {
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      renderInput();
    });
  }
}

/**
 * Shrink the expression font so long answers never scroll inside the input.
 * The font is monospaced, so width scales linearly with size: one measurement is enough.
 */
function fitExpression() {
  const text = ui.mirror.firstElementChild;
  if (!text) return;
  const base = compactLayout.matches ? EXPRESSION_FONT.compact : EXPRESSION_FONT.regular;
  const style = getComputedStyle(ui.mirror);
  const available = ui.mirror.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 4;
  const widthAtBase = text.getBoundingClientRect().width * (base / (expressionFontSize || base));
  const size = widthAtBase > available
    ? Math.max(EXPRESSION_FONT.min, Math.floor((base * available) / widthAtBase))
    : base;

  if (size !== expressionFontSize) {
    expressionFontSize = size;
    ui.expression.style.setProperty('--expr-size', `${size}px`);
  }
}

function renderTranslation(parsed) {
  const { question } = state;
  let text = '';
  let tone = '';

  if (state.liveTranslation && isOpen(question) && !question.wrongFields) {
    if (!parsed) {
      [text, tone] = ['Type five fields separated by spaces.', 'muted'];
    } else if (parsed.incomplete) {
      const count = parsed.missing.length;
      [text, tone] = [`${count} more field${count === 1 ? '' : 's'} to go: ${parsed.missing.join(', ')}`, 'muted'];
    } else if (!parsed.ok) {
      [text, tone] = [parsed.error, 'error'];
    } else {
      text = `“${describe(parsed)}”`;
    }
  }

  ui.translation.textContent = text;
  ui.translation.dataset.tone = tone;
}

/** Update the colored preview, field highlights and live translation for the current input. */
function renderInput() {
  const { question } = state;
  const text = ui.answer.value;
  const parsed = parseInput(text);
  const hasFocus = document.activeElement === ui.answer;
  const active = hasFocus && isOpen(question) ? fieldIndexAt(text, ui.answer.selectionStart ?? text.length) : -1;
  const invalid = parsed && !parsed.ok && !parsed.incomplete ? parsed.field : -1;
  const wrong = question.wrongFields;

  const html = `<span class="mirror-text">${highlightExpression(text, { active, invalid, wrong })}</span>`;
  if (html !== mirrorHtml) {
    mirrorHtml = html;
    ui.mirror.innerHTML = html;
    fitExpression();
  }
  ui.mirror.scrollLeft = ui.answer.scrollLeft;

  ui.fieldLabels.forEach((label, i) => {
    label.classList.toggle('is-active', i === active);
    label.classList.toggle('is-invalid', i === invalid);
    label.classList.toggle('is-wrong', Boolean(wrong?.[i]));
  });
  ui.referenceRows.forEach((row, i) => row.classList.toggle('is-active', i === active));

  ui.expression.classList.toggle('is-correct', question.status === 'solved');
  ui.expression.classList.toggle('is-revealed', question.status === 'revealed');
  ui.expression.classList.toggle('is-wrong', isOpen(question) && Boolean(wrong));

  renderTranslation(parsed);
}

// ------------------------------------------------------------ other rendering

function renderStats(bumped = []) {
  const { solved, seen, streak, best } = state.stats;
  ui.solved.textContent = `${solved}/${seen}`;
  ui.streak.textContent = String(streak);
  ui.best.textContent = String(best);
  for (const element of bumped) play(element, 'bump');
}

function renderLevel() {
  setPressed(ui.levelButtons, (button) => button.dataset.level === state.level);
  ui.levelGroup.style.setProperty('--seg-index', String(LEVELS.indexOf(state.level)));
}

function renderButtons() {
  const open = isOpen(state.question);
  ui.checkButton.hidden = !open;
  ui.hintButton.hidden = !open;
  ui.revealButton.hidden = !open;
  ui.nextButton.hidden = open;
  ui.hintButton.disabled = state.question.hintsUsed >= maxHints(state.question);
  ui.answer.readOnly = !open;
}

function renderPrompt() {
  const { description } = state.question;
  ui.questionNumber.textContent = `Question ${state.questionNumber}`;
  ui.prompt.innerHTML = `<span class="quote">“</span>${escapeHtml(description)}<span class="quote">”</span>`;
  ui.prompt.classList.toggle('is-long', description.length > LONG_PROMPT && description.length <= LONGER_PROMPT);
  ui.prompt.classList.toggle('is-longer', description.length > LONGER_PROMPT);
  play(ui.prompt, 'rise');
}

const expressionCode = (expression) => `<code class="expr-code">${highlightExpression(expression)}</code>`;

function runsHtml(parsed, title) {
  const runs = nextRuns(parsed, { count: RUN_PREVIEW_COUNT });
  if (runs.length === 0) return '';
  const items = runs
    .map((date) => `<li><time datetime="${date.toISOString()}">${escapeHtml(formatDateTime(date))}</time></li>`)
    .join('');
  return `<div class="runs"><p class="runs-title">${escapeHtml(title)}</p><ul>${items}</ul></div>`;
}

/** @param {'success'|'wrong'|'error'|'reveal'} kind @param {string} bodyHtml */
function showFeedback(kind, bodyHtml) {
  ui.feedback.dataset.kind = kind;
  ui.feedback.innerHTML = `<div class="fb-icon" aria-hidden="true">${FEEDBACK_ICONS[kind]}</div><div class="fb-body">${bodyHtml}</div>`;
  ui.feedback.hidden = false;
}

function hideFeedback() {
  ui.feedback.hidden = true;
  ui.feedback.replaceChildren();
  delete ui.feedback.dataset.kind;
}

function renderHistory() {
  ui.historyCard.hidden = state.history.length === 0;
  ui.historyList.innerHTML = state.history
    .map(({ solved, description, expression }) => `
      <li class="${solved ? 'is-solved' : 'is-missed'}">
        <span class="mark" aria-label="${solved ? 'solved' : 'missed'}">${solved ? '✓' : '✗'}</span>
        <span class="h-desc">${escapeHtml(description)}</span>
        ${expressionCode(expression)}
      </li>`)
    .join('');
}

// ------------------------------------------------------------ quiz flow

function startQuestion() {
  // Count a question only once the previous one is finished; switching difficulty on an open
  // question replaces it instead.
  if (!state.question || !isOpen(state.question)) state.questionNumber++;

  const { expression, description } = generator.next(state.level);
  state.question = {
    expression,
    description,
    parsed: parse(expression),
    attempts: 0,
    hintsUsed: 0,
    status: 'open',
    wrongFields: null,
  };

  ui.answer.value = '';
  ui.hints.replaceChildren();
  hideFeedback();
  renderPrompt();
  renderButtons();
  ui.answer.focus();
  scheduleInputRender();
}

/** @param {'solved'|'revealed'} status */
function finishQuestion(status) {
  const { question, stats } = state;
  question.status = status;
  question.wrongFields = null;
  stats.seen++;
  if (status === 'solved') stats.solved++;

  state.history.unshift({ solved: status === 'solved', description: question.description, expression: question.expression });
  state.history.length = Math.min(state.history.length, HISTORY_LIMIT);

  renderHistory();
  renderButtons();
  ui.answer.focus();
  scheduleInputRender();
}

function updateStreak(cleanSolve) {
  const { stats } = state;
  stats.streak = cleanSolve ? stats.streak + 1 : 0;
  const isNewBest = stats.streak > stats.best;
  if (isNewBest) {
    stats.best = stats.streak;
    storage.set('best', stats.best);
  }
  return isNewBest;
}

function handleCorrect(input) {
  const { question } = state;
  const cleanSolve = question.attempts === 1 && question.hintsUsed === 0;
  const isNewBest = updateStreak(cleanSolve);

  const typedDifferently = input.split(/\s+/).join(' ') !== question.expression;
  const alternative = typedDifferently ? `<p class="fb-muted">Also written as ${expressionCode(question.expression)}</p>` : '';
  const reason = question.hintsUsed > 0 ? 'Hints used' : `Solved on try ${question.attempts}`;
  const note = cleanSolve ? '' : `<p class="fb-muted">${reason} — the streak starts over.</p>`;

  showFeedback('success', `<p class="fb-title">Correct!</p>${alternative}${note}${runsHtml(question.parsed, 'Next runs')}`);
  finishQuestion('solved');

  const bumped = cleanSolve ? [ui.solved, ui.streak] : [ui.solved];
  if (isNewBest) bumped.push(ui.best);
  renderStats(bumped);
}

function handleWrong(parsed, fieldDiff) {
  state.question.wrongFields = fieldDiff;
  updateStreak(false);
  renderStats();

  const fields = FIELDS.filter((_, i) => fieldDiff[i]).map((def) => `<strong>${def.label}</strong>`);
  const fieldList = fields.length > 2 ? `${fields.slice(0, -1).join(', ')} and ${fields.at(-1)}` : fields.join(' and ');
  showFeedback('wrong', `
    <p class="fb-title">Not quite — yours means</p>
    <p class="fb-quote">“${escapeHtml(describe(parsed))}”</p>
    <p class="fb-muted">Take another look at the ${fieldList} field${fields.length === 1 ? '' : 's'}.</p>
    ${runsHtml(parsed, 'Yours would run')}`);

  play(ui.expression, 'shake');
  scheduleInputRender();
}

function checkAnswer() {
  const { question } = state;
  if (!isOpen(question)) {
    startQuestion();
    return;
  }

  const input = ui.answer.value.trim();
  const parsed = parse(input);
  if (!parsed.ok) {
    play(ui.expression, 'shake');
    showFeedback('error', `<p class="fb-title">That isn't valid cron yet</p><p>${escapeHtml(parsed.error)}</p>`);
    return;
  }

  question.attempts++;
  const { equal, fieldDiff } = compare(parsed, question.parsed);
  if (equal) handleCorrect(input);
  else handleWrong(parsed, fieldDiff);
}

/** One hint listing the "*" fields, then one per restricted field. */
const restrictedFields = (question) => question.expression.split(' ').flatMap((token, i) => (token === '*' ? [] : [i]));
const maxHints = (question) => 1 + restrictedFields(question).length;

function showHint() {
  const { question } = state;
  if (!isOpen(question) || question.hintsUsed >= maxHints(question)) return;

  const tokens = question.expression.split(' ');
  let html;
  if (question.hintsUsed === 0) {
    const starFields = FIELDS.filter((_, i) => tokens[i] === '*').map((def) => `<strong>${def.label}</strong>`);
    html = starFields.length > 0
      ? `These fields are just <code>*</code>: ${starFields.join(', ')}.`
      : 'Every field needs a value — none of them is <code>*</code>.';
  } else {
    const index = restrictedFields(question)[question.hintsUsed - 1];
    html = `The <strong>${FIELDS[index].label}</strong> field is <code class="tok tok-${index}">${escapeHtml(tokens[index])}</code>.`;
  }

  question.hintsUsed++;
  ui.hints.insertAdjacentHTML('beforeend', `<li><span>${html}</span></li>`);
  renderButtons();
  ui.answer.focus();
}

function revealAnswer() {
  const { question } = state;
  if (!isOpen(question)) return;

  ui.answer.value = question.expression;
  updateStreak(false);
  showFeedback('reveal', `<p class="fb-title">The answer is ${expressionCode(question.expression)}</p>${runsHtml(question.parsed, 'Next runs')}`);
  finishQuestion('revealed');
  renderStats();
}

function setLevel(level) {
  if (level === state.level) return;
  state.level = level;
  storage.set('level', level);
  renderLevel();
  startQuestion();
}

// ------------------------------------------------------------ events

function bindEvents() {
  ui.answer.addEventListener('input', () => {
    state.question.wrongFields = null;
    if (ui.feedback.dataset.kind === 'error') hideFeedback();
    scheduleInputRender();
  });
  // Caret moves and focus changes only affect which field is highlighted.
  for (const type of ['keyup', 'pointerup', 'focus', 'blur']) ui.answer.addEventListener(type, scheduleInputRender);
  ui.answer.addEventListener('scroll', () => { ui.mirror.scrollLeft = ui.answer.scrollLeft; }, { passive: true });
  ui.answer.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    checkAnswer();
  });

  // Enter anywhere (outside buttons, which handle it themselves) moves on after a question ends.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || isOpen(state.question)) return;
    if (event.target === ui.answer || event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    startQuestion();
  });

  ui.checkButton.addEventListener('click', checkAnswer);
  ui.hintButton.addEventListener('click', showHint);
  ui.revealButton.addEventListener('click', revealAnswer);
  ui.nextButton.addEventListener('click', startQuestion);
  for (const button of ui.levelButtons) button.addEventListener('click', () => setLevel(button.dataset.level));

  ui.liveToggle.addEventListener('change', () => {
    state.liveTranslation = ui.liveToggle.checked;
    storage.set('live', state.liveTranslation);
    scheduleInputRender();
  });

  // Refit when the box gets wider or narrower, or when the web font finishes loading. Refitting
  // changes the box height, so it runs on the next frame to avoid ResizeObserver loop warnings.
  let observedWidth = 0;
  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === observedWidth) return;
    observedWidth = entry.contentRect.width;
    requestAnimationFrame(fitExpression);
  }).observe(ui.expression);
  document.fonts?.ready.then(fitExpression);
}

function init() {
  initThemeSwitch(ui.themeButtons);
  ui.liveToggle.checked = state.liveTranslation;
  bindEvents();
  renderLevel();
  renderStats();
  startQuestion();
}

init();
