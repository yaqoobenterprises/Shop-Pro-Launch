// Visitors who are not signed in and open the site root see the landing page.
// Runs before the app bundle so there is no flash; signed-in visitors continue to their books.
try {
  if (location.pathname === '/') {
    let signedIn = false;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || '';
      if (!/^sb-[a-z0-9]+-auth-token$/.test(key)) continue;
      const session = JSON.parse(localStorage.getItem(key) || 'null');
      if (session && session.refresh_token && session.user && session.user.id) { signedIn = true; break; }
    }
    if (!signedIn) location.replace(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/welcome.html' : '/welcome');
  }
} catch { /* Storage blocked: the app handles sign-in as usual. */ }
