// Runs before first paint so the saved theme never flashes.
(() => {
  let saved;
  try { saved = JSON.parse(localStorage.theme); } catch {}
  document.documentElement.dataset.theme = saved || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
})();
