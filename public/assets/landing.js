// Landing: reveal-on-scroll + swap CTAs when already logged in.
(() => {
  const io = 'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
    : null;
  document.querySelectorAll('.reveal').forEach((el, i) => {
    el.style.transitionDelay = `${Math.min(i % 3, 2) * 70}ms`;
    io ? io.observe(el) : el.classList.add('in');
  });
  const y = document.querySelector('[data-year]');
  if (y) y.textContent = new Date().getFullYear();

  const fmt = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(2)}M` : `${+(n / 1e3).toFixed(1)}K`);
  if (!window.NIDAA_DEMO) {
    fetch('/api/plans').then((r) => r.json()).then(({ plans }) => {
      document.querySelectorAll('[data-price]').forEach((el) => { const p = plans[el.dataset.price]; if (p) el.textContent = fmt(p.credits); });
    }).catch(() => {});
  }
  if (window.NIDAA_DEMO) {
    document.querySelectorAll('a[href^="/auth/login"]').forEach((a) => { a.href = 'dashboard.html'; });
    return;
  }
  fetch('/api/me', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((me) => {
    if (!me) return;
    document.querySelectorAll('[data-auth-link]').forEach((a) => { a.textContent = me.user.name; a.href = '/dashboard'; });
    document.querySelectorAll('[data-auth-cta]').forEach((a) => { a.href = '/dashboard'; if (a.closest('.nav')) a.textContent = 'لوحة التحكم'; });
    document.querySelectorAll('[data-plan]').forEach((a) => { a.href = '/dashboard#billing'; });
  }).catch(() => {});
})();
