/*
 * Applies the persisted theme before first paint so a dark-mode user never
 * sees a white flash. Loaded synchronously from <head>.
 *
 * Kept as an external file (not inline) because both vercel.json and the
 * Express helmet config enforce `script-src 'self'`, which blocks inline
 * scripts. Reads the same key/shape zustand's persist middleware writes in
 * src/store.ts ('shopzy.theme' -> { state: { theme } }).
 */
(function () {
  try {
    const raw = localStorage.getItem('shopzy.theme');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.state && parsed.state.theme === 'dark') {
      document.documentElement.classList.add('dark');
    }
  } catch {
    /* Storage blocked or malformed — fall back to the light default. */
  }
})();
