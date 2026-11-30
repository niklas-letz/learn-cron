/**
 * Small wrapper around localStorage for remembering settings.
 *
 * Storage can be unavailable (private browsing, blocked site data, full quota), so every access
 * is guarded and the app works the same without it — settings just aren't remembered.
 *
 * The theme key is also read by the inline script in index.html; keep the prefix in sync.
 */
const PREFIX = 'cronquiz.';

export const storage = {
  /**
   * @template T
   * @param {string} key
   * @param {T} fallback
   * @returns {T}
   */
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },

  /** @param {string} key @param {unknown} value */
  set(key, value) {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Not remembered this time; nothing else depends on it.
    }
  },
};
