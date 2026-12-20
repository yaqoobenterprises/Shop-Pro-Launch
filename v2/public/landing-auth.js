// On the landing page: signed-in visitors go straight to their books; /welcome?home shows it anyway.
try {
  if (!new URLSearchParams(location.search).has('home')) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!/^sb-[a-z0-9]+-auth-token$/.test(key || '')) continue;
      const session = JSON.parse(localStorage.getItem(key) || 'null');
      if (session && session.refresh_token && session.user && session.user.id) { location.replace('/overview'); break; }
    }
  }
} catch { /* Storage blocked: show the landing page. */ }
