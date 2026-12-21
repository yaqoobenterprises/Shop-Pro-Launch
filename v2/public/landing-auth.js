// On the landing page: signed-in visitors go straight to their books; /welcome?home shows it anyway.
// Only this project's sign-in counts. The same address ran v1 on another Supabase project, and its
// leftover sb-<old ref>-auth-token must not hide the landing page. tests/root-landing.test.ts keeps this ref
// equal to the one in vercel.json.
try {
  if (!new URLSearchParams(location.search).has('home')) {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== 'sb-iqbkrcgntlaphsjxwtnn-auth-token') continue;
      const session = JSON.parse(localStorage.getItem(key) || 'null');
      if (session && session.refresh_token && session.user && session.user.id) { location.replace('/overview'); break; }
    }
  }
} catch { /* Storage blocked: show the landing page. */ }
