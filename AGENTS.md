# AGENTS.md

Guidance for AI coding agents (and humans) working on this repository. For what the app does, see [README.md](README.md).

## Overview

Cron Quiz is a static, dependency-free web app that teaches cron syntax. It's plain HTML, CSS and native ES modules. There is no framework, no bundler and no runtime dependencies. Node.js is used only for the dev server and the tests.

## Commands

| Task | Command |
| --- | --- |
| Run locally | `npm start` → <http://127.0.0.1:8080> (`PORT=…` to change) |
| Run tests | `npm test` (Node's built-in `node:test`, no install step) |

There's no lint or build step. Never add a bundler, framework or npm dependency without being asked.

## Architecture

| File | Role | DOM access |
| --- | --- | --- |
| `src/cron.js` | Cron engine: `parse`, `describe`, `compare`, `nextRuns`, `fieldIndexAt`, `FIELDS` | **No** |
| `src/generator.js` | `createQuestionGenerator({ random, memory })` → `next(level)` | **No** |
| `src/format.js` | `escapeHtml`, `highlightExpression`, `formatDateTime` | **No** |
| `src/storage.js` | Safe `localStorage` wrapper (`cronquiz.` key prefix) | localStorage only |
| `src/dom.js` | `$`, `$$`, `setPressed`, `play` (Web Animations) | Yes |
| `src/theme.js` | Theme switch (`system` / `light` / `dark`) | Yes |
| `src/app.js` | Entry point: state, quiz flow, rendering, events | Yes |
| `src/styles.css` | All styles, with design tokens at the top | — |
| `index.html` | Markup, an inline pre-paint theme script, module preloads | — |

Rules:

- **Keep `cron.js`, `generator.js` and `format.js` pure.** No DOM, no globals, no `Math.random` in `cron.js`. They must run under Node for the tests.
- **`describe()` is the single source of English wording.** Prompts and the live translation both use it. Changing its output changes questions, so update `test/cron.test.js` with it.
- **Grading is by meaning.** `compare()` compares the value sets of each field, plus the Vixie day rule: when day of month and day of week are both restricted they're OR-ed, unless one of them starts with `*`. Don't switch to string comparison.
- **The input "mirror"**: `#answer` is a transparent input over `#mirror`, which shows the same text in color. Any font or spacing property must be set on **both** `.answer` and `.mirror`, or the caret and the colored text drift apart.
- **Rendering is batched.** Input events call `scheduleInputRender()`, which renders at most once per animation frame. Don't render synchronously from event handlers.
- When adding a module, also add a `<link rel="modulepreload">` for it in `index.html`.

## Conventions

### JavaScript

- Modern ES2022+, native ES modules with named exports and `.js` extensions in import paths.
- `const` by default. Use small functions with descriptive names, and early returns over nesting.
- JSDoc on exported functions, and `@typedef` for shared shapes (`ParseResult`, `Question`).
- Use named constants instead of magic numbers, e.g. `FIELD.DAY_OF_WEEK` rather than `4`.
- Anything interpolated into HTML goes through `escapeHtml()`. Use `textContent` for plain text.
- `parse()` never throws for user input. It returns `{ ok: false, error, field, incomplete, missing }`.
- Randomness is injected (`createQuestionGenerator({ random })`). Tests use a seeded PRNG.

### CSS

- Every color is a custom property on `:root`, defined once with `light-dark(light, dark)`. Never hard-code a color in a component rule.
- The theme comes from `color-scheme`. `html[data-theme="light|dark"]` pins it, and no attribute means it follows the system.
- State classes use the `is-` prefix (`is-active`, `is-wrong`, `is-invalid`, `is-correct`).
- Toggle buttons are styled with `[aria-pressed="true"]`, so the ARIA state is the only source of truth.
- Field colors are `--f0`…`--f4`. Elements with `data-field="n"` get `--fc` automatically.
- Respect `prefers-reduced-motion`. CSS transitions are disabled globally, and `play()` in `dom.js` skips animations.

### HTML and accessibility

- Use semantic elements first. Decorative elements get `aria-hidden="true"`.
- Every interactive control must be reachable and usable by keyboard.
- Feedback is announced through `role="status"`. The live translation is `aria-live="polite"`.

### Formatting

`.editorconfig`: 2 spaces, LF, UTF-8, final newline. Single quotes in JS, semicolons, trailing commas in multi-line literals.

## Testing

- Tests live in `test/*.test.js` and run with `npm test`.
- When you change parsing, descriptions or grading, add cases to `test/cron.test.js`.
- When you change the generator, keep the `300 questions per level` validity test passing.
- UI changes aren't covered by automated tests. Check them in a browser at desktop and phone widths, in both light and dark themes.

## Gotchas

- Opening `index.html` via `file://` fails, because browsers block ES modules there. Always use `npm start`.
- The storage key `cronquiz.theme` is read in two places: the inline script in `index.html` and `src/theme.js`. Keep them in sync.
- The generator keeps day of month within 1–28 on purpose. A question like "on day 31 in February" would be valid cron, but it would never run.
- `nextRuns()` searches up to 8 years ahead, because Feb 29 on a specific weekday can be years away.
