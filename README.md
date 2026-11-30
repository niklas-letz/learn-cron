# Learn Cron

Learn cron syntax by practice. You get a schedule in plain English, like **“At 00:05 in August.”**, and type the cron expression that matches it: `5 0 * 8 *`.

It runs entirely in the browser, with no framework, no build step and no runtime dependencies.

## Contents

- [Quick start](#quick-start)
- [How to play](#how-to-play)
- [Features](#features)
- [Cron syntax supported](#cron-syntax-supported)
- [Project structure](#project-structure)
- [How it works](#how-it-works)
- [Development](#development)
- [Deployment](#deployment)
- [Browser support](#browser-support)
- [Privacy](#privacy)

## Quick start

Requires [Node.js](https://nodejs.org/) 20 or newer, which is only used for the dev server and the tests.

```sh
npm start        # serves the app at http://127.0.0.1:8080
npm test         # runs the test suite
```

Set `PORT` or `HOST` to change the address: `PORT=3000 npm start`.

The app uses native ES modules, so it has to be served over HTTP. Opening `index.html` straight from disk (`file://`) does not work, because browsers block module scripts there. Any static file server works too, for example `python3 -m http.server`.

## How to play

1. Read the schedule in the prompt.
2. Type the five fields: `minute hour day-of-month month day-of-week`.
3. Press **Enter** to check. After a question is finished, press **Enter** again for the next one.

| Control | What it does |
| --- | --- |
| **Easy / Medium / Hard** | Sets the difficulty. Switching while a question is open replaces it with one at the new level, without counting it. |
| **Translate as I type** | Shows what your expression means while you type it. Turn it off for a harder quiz. |
| **Hint** | The first hint names the fields that are just `*`. Each further hint reveals one field of the answer. |
| **Show answer** | Reveals the answer and counts the question as missed. |
| **Theme** (top right) | Switches between System, Light and Dark. |

### Scoring

- **Solved** counts finished questions you got right, out of all finished questions.
- **Streak** grows only when you solve a question on the first try without hints. Any wrong check, hint or reveal resets it.
- **Best** is your longest streak. It is saved in your browser.

## Features

- **Graded by meaning, not text.** `0 9-17 * * MON-FRI`, `0 9,10,11,12,13,14,15,16,17 * * 1-5` and `0 9-17 * * 1-5` are all accepted for the same question. Shortcuts like `@daily` count too.
- **Color-coded fields.** Each field has its own color in the input, the labels below it, the cheat sheet and your history. The field under your cursor is highlighted.
- **Helpful mistakes.** A wrong answer shows what your expression actually means, when it would run next, and which fields differ from the answer.
- **Clear syntax errors.** The offending field is underlined, with a plain-English explanation. A half-typed expression gets a neutral "fields to go" message instead of an error.
- **Three difficulty levels:**
  - **Easy:** single times, plus at most one of day of month, month or day of week.
  - **Medium:** adds steps (`*/15`), ranges (`9-17`) and lists (`1,15`).
  - **Hard:** combines everything, including `a-b/n`, `a/n`, and day of month together with day of week.
- **Light and dark themes,** following your system setting unless you pick one.
- **Responsive** down to phone width. Long expressions shrink to fit the input box.
- **Accessible.** It's keyboard-friendly, toggle buttons expose their state to screen readers, and it respects reduced-motion settings.

## Cron syntax supported

Standard five-field cron as implemented by Vixie cron, the cron shipped with most Linux distributions:

| Field | Values | Names |
| --- | --- | --- |
| minute | `0-59` | |
| hour | `0-23` | |
| day of month | `1-31` | |
| month | `1-12` | `JAN-DEC` |
| day of week | `0-7` (0 and 7 are Sunday) | `SUN-SAT` |

| Symbol | Meaning | Example |
| --- | --- | --- |
| `*` | any value | `* * * * *` (every minute) |
| `,` | list | `0,30 * * * *` |
| `-` | range | `0 9-17 * * *` |
| `/` | step | `*/15 * * * *`, `0-30/10 * * * *` |
| `a/n` | step starting at `a` | `5/15` = `5-59/15` |

Shortcuts: `@yearly` / `@annually`, `@monthly`, `@weekly`, `@daily` / `@midnight`, `@hourly`. `@reboot` is recognized but rejected, because it has no time schedule.

**The day-of-month / day-of-week rule:** when both fields are restricted, a job runs when **either** one matches, so `0 0 1 * 1` runs on the 1st and on every Monday. If one of the two fields starts with `*` (for example `*/2`), **both** must match instead. The quiz grades by this rule.

Not supported, because standard cron doesn't support them: seconds or year fields, and the Quartz/AWS extensions `?`, `L`, `W` and `#`.

## Project structure

```text
.
├── index.html            Page markup; loads the modules and applies the saved theme early
├── favicon.svg
├── src/
│   ├── app.js            Entry point: quiz flow, rendering and event handling
│   ├── cron.js           Cron engine: parse, describe, compare, next runs (pure, no DOM)
│   ├── generator.js      Random questions per difficulty level (pure, injectable randomness)
│   ├── format.js         HTML escaping, expression highlighting, date formatting (pure)
│   ├── theme.js          System / light / dark theme switch
│   ├── storage.js        localStorage wrapper that never throws
│   ├── dom.js            Small DOM helpers and named animations
│   └── styles.css        All styles; design tokens at the top
├── test/                 node:test suites for cron.js, generator.js and format.js
├── scripts/serve.js      Zero-dependency static dev server
├── AGENTS.md             Guidance for AI coding agents working on this repo
└── package.json          npm scripts (start, test); no dependencies
```

## How it works

- **Grading.** Both expressions are parsed into the set of values each field matches. Minutes, hours and months must match exactly. Days are compared by checking every (day of month, day of week) pair under the rule above. Every such pair occurs in real calendars, so this check is exact.
- **Descriptions.** `describe()` builds the English sentence from the parsed fields. The prompts and the live translation both come from it, so what you're asked and how your answer is explained always use the same wording.
- **Question generation.** Each level has weighted "token kinds" per field (single value, step, range, list…) plus rules on how many day fields may be set. The day of month stays within 1–28, so every question is valid in every month. Recent questions aren't repeated.
- **Colored input.** The text box is a transparent `<input>` layered over a "mirror" element that shows the same text in field colors. Both share every font and spacing property, so the characters line up exactly. The font size scales down to fit long expressions.
- **Next runs** are computed in local time by skipping whole months, days and hours that can't match, so even rare schedules resolve quickly.

## Development

- No build step: edit a file and reload the page.
- Code is plain modern JavaScript (ES2022 modules) with JSDoc types. Keep `cron.js`, `generator.js` and `format.js` free of DOM access so they stay testable in Node.
- Tests use Node's built-in runner: `npm test`. Generator tests use a seeded random source, so failures are reproducible.
- Formatting follows `.editorconfig`: 2-space indentation, LF line endings, UTF-8.

See [AGENTS.md](AGENTS.md) for conventions in more detail.

## Deployment

It's a static site. Upload the repository contents (at minimum `index.html`, `favicon.svg` and `src/`) to any static host, such as GitHub Pages, Netlify, Cloudflare Pages or an S3 bucket. No server-side code is needed.

For GitHub Pages: **Settings → Pages → Deploy from a branch →** `main` / root.

## Browser support

Current versions of Chrome, Edge, Firefox and Safari (2024 or newer). The styles use `light-dark()`, `color-mix()` and `text-wrap: balance`. The scripts use ES modules, `ResizeObserver` and the Web Animations API.

## Privacy

- No tracking and no accounts.
- Settings (difficulty, live translation, theme, best streak) are stored only in your browser's `localStorage`, under keys starting with `cronquiz.`.
- The Geist fonts load from Google Fonts, which means visitors' browsers contact Google's servers. If that matters for your deployment (for example under GDPR), self-host the font files and drop the two `fonts.googleapis.com` / `fonts.gstatic.com` links in `index.html`. The page falls back to system fonts automatically.
