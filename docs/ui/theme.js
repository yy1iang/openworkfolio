let currentTheme = 'light';

export function getTheme() {
  return currentTheme;
}

export function syncThemeButton(buttonEl, t) {
  if (!buttonEl) return;
  const isDark = currentTheme === 'dark';
  buttonEl.textContent = t(isDark ? 'toolbar.themeLight' : 'toolbar.themeDark');
  buttonEl.setAttribute('aria-pressed', String(isDark));
}

export function applyTheme(next, buttonEl, t) {
  currentTheme = next === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = currentTheme;
  syncThemeButton(buttonEl, t);
}

export function initTheme(buttonEl, t) {
  applyTheme(currentTheme, buttonEl, t);
}

export function toggleTheme(buttonEl, t) {
  applyTheme(currentTheme === 'dark' ? 'light' : 'dark', buttonEl, t);
}
