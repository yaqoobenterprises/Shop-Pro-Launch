try {
  var theme = localStorage.getItem('shop-pro-theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch { /* System theme remains available when storage is blocked. */ }
