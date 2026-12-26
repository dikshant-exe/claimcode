// The pill navigation highlight, and the theme button on pages that do not load the app.
(() => {
  const nav = document.querySelector('.pill');
  const mark = /** @type {HTMLElement|null} */ (nav && nav.querySelector('i'));
  const current = /** @type {HTMLElement|null} */ (nav && nav.querySelector('[aria-current]'));
  const move = (/** @type {HTMLElement|null} */ a) => {
    if (!mark) return;
    mark.style.opacity = a ? '1' : '0';
    if (a) { mark.style.width = a.offsetWidth + 'px'; mark.style.transform = 'translateX(' + a.offsetLeft + 'px)'; }
  };
  move(current);
  document.fonts.ready.then(() => move(current));
  addEventListener('resize', () => move(current));
  if (nav) {
    for (const a of nav.querySelectorAll('a')) { a.addEventListener('pointerenter', () => move(a)); a.addEventListener('focus', () => move(a)); }
    nav.addEventListener('pointerleave', () => move(current));
  }
  const button = /** @type {HTMLButtonElement|null} */ (document.querySelector('body.sub #theme'));
  if (!button) return;
  const paint = () => { button.textContent = document.documentElement.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme'; };
  paint();
  button.onclick = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.theme = JSON.stringify(next); } catch {}
    paint();
    dispatchEvent(new Event('themechange'));
  };
})();
