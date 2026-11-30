/**
 * Light / dark / system theme switch.
 *
 * "system" removes data-theme so CSS follows prefers-color-scheme; "light" and "dark" pin it.
 * The inline script in index.html applies the saved theme before first paint.
 */
import { setPressed } from './dom.js';
import { storage } from './storage.js';

const THEMES = ['system', 'light', 'dark'];
const STORAGE_KEY = 'theme';

function applyTheme(theme, buttons) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  setPressed(buttons, (button) => button.dataset.themeChoice === theme);
}

/** @param {HTMLElement[]} buttons Buttons with data-theme-choice="system|light|dark". */
export function initThemeSwitch(buttons) {
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const theme = button.dataset.themeChoice;
      storage.set(STORAGE_KEY, theme);
      applyTheme(theme, buttons);
    });
  }
  const saved = storage.get(STORAGE_KEY, 'system');
  applyTheme(THEMES.includes(saved) ? saved : 'system', buttons);
}
