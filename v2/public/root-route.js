// Visitors who are not signed in and open the site root see the landing page.
// Runs before the app bundle so there is no flash; signed-in visitors continue to their books.
// Only this project's sign-in counts. The same address ran v1 on another Supabase project, and its
// leftover sb-<old ref>-auth-token must not hide the landing page. tests/root-landing.test.ts keeps this ref
// equal to the one in vercel.json.
try {
  if (location.pathname === '/') {
    let signedIn = false;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || '';
      if (key !== 'sb-iqbkrcgntlaphsjxwtnn-auth-token') continue;
      const session = JSON.parse(localStorage.getItem(key) || 'null');
      if (session && session.refresh_token && session.user && session.user.id) { signedIn = true; break; }
    }
    if (!signedIn) location.replace(/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '/welcome.html' : '/welcome');
  }
} catch { /* Storage blocked: the app handles sign-in as usual. */ }
