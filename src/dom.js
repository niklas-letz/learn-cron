/** Tiny DOM helpers shared by the UI modules. */

/** @param {string} selector @returns {HTMLElement} */
export const $ = (selector, root = document) => root.querySelector(selector);

/** @param {string} selector @returns {HTMLElement[]} */
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Reflect a toggle-button group's state through aria-pressed (which the CSS styles). */
export function setPressed(buttons, isPressed) {
  for (const button of buttons) button.setAttribute('aria-pressed', String(isPressed(button)));
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const MOTIONS = {
  shake: {
    keyframes: [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-7px)' },
      { transform: 'translateX(7px)' },
      { transform: 'translateX(-7px)' },
      { transform: 'translateX(7px)' },
      { transform: 'translateX(0)' },
    ],
    options: { duration: 340, easing: 'ease' },
  },
  bump: {
    keyframes: [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', offset: 0.4 }, { transform: 'scale(1)' }],
    options: { duration: 450, easing: 'cubic-bezier(.3, 1.6, .5, 1)' },
  },
  rise: {
    keyframes: [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    options: { duration: 450, easing: 'cubic-bezier(.2, .8, .3, 1)' },
  },
};

/**
 * Play a named motion with the Web Animations API. Restarting needs no reflow tricks,
 * and nothing plays when the viewer prefers reduced motion.
 * @param {Element} element
 * @param {keyof typeof MOTIONS} name
 */
export function play(element, name) {
  if (reducedMotion.matches) return;
  const { keyframes, options } = MOTIONS[name];
  element.animate(keyframes, options);
}
