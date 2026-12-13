try {
  const saved = localStorage.getItem('yaqoob-theme');
  document.documentElement.classList.toggle('dark', saved === 'dark');
  document.documentElement.setAttribute('data-theme', saved === 'dark' ? 'dark' : 'light');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.content = getComputedStyle(document.documentElement).backgroundColor;
} catch { /* Keep the default theme when device storage is unavailable. */ }
try {
  if (document.documentElement.dataset.languageUr === 'true' && localStorage.getItem('shop-pro:ui-lang') === 'ur') {
    document.documentElement.lang = 'ur';
    document.documentElement.dir = 'rtl';
  }
} catch { /* English remains the default. */ }
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(console.error); });
}
