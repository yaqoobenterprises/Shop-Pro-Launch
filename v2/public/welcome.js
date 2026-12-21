// Shop Pro landing page behaviour, loaded by welcome.html (no inline scripts, for the CSP).
{
  /* Sections rise in once as they enter the screen. */
  const seen = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) { e.target.classList.add('in'); seen.unobserve(e.target); }
  }), { rootMargin: '0px 0px -10% 0px' });
  document.querySelectorAll('.reveal').forEach(el => seen.observe(el));

  /* Phone menu: a full-height sheet under the header. */
  const button = document.querySelector('.menu-btn'), sheet = document.getElementById('sheet');
  const icon = button.querySelector('use');
  const setMenu = open => {
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    icon.setAttribute('href', open ? '#i-x' : '#i-menu');
    sheet.classList.toggle('open', open);
    sheet.setAttribute('aria-hidden', String(!open));
    sheet.querySelectorAll('a').forEach(a => { a.tabIndex = open ? 0 : -1; });
  };
  setMenu(false);
  button.addEventListener('click', () => setMenu(button.getAttribute('aria-expanded') !== 'true'));
  sheet.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
}
