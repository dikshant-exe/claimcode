// Settings page: theme, single-key shortcuts and removing what this browser holds.
(() => {
  const get = (/** @type {string} */ k) => { try { return JSON.parse(localStorage[k]); } catch { return undefined; } };
  const set = (/** @type {string} */ k, /** @type {unknown} */ v) => { try { localStorage[k] = JSON.stringify(v); } catch {} };
  const radios = /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll('input[name=theme]'));
  const system = () => matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light';
  const tick = () => { for (const r of radios) r.checked = r.value === (get('theme') || ''); };
  tick();
  addEventListener('themechange', tick);
  for (const r of radios) r.onchange = () => {
    if (r.value) set('theme', r.value); else localStorage.removeItem('theme');
    document.documentElement.dataset.theme = r.value || system();
    const button = document.querySelector('#theme');
    if (button) button.textContent = document.documentElement.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme';
  };
  const single = /** @type {HTMLInputElement} */ (document.querySelector('#single'));
  single.checked = get('singleKeys') !== false;
  single.onchange = () => set('singleKeys', single.checked);
  const sure = /** @type {HTMLDialogElement} */ (document.querySelector('#sure'));
  const done = /** @type {HTMLElement} */ (document.querySelector('#done'));
  /** @type {HTMLButtonElement} */ (document.querySelector('#wipe')).onclick = () => { sure.returnValue = ''; sure.showModal(); };
  sure.onclose = () => {
    if (sure.returnValue !== 'yes') return;
    localStorage.clear(); sessionStorage.clear();
    const request = indexedDB.deleteDatabase('claimcode');
    request.onsuccess = () => { done.textContent = 'Deleted.'; tick(); };
    request.onerror = () => { done.textContent = 'The library could not be deleted. Clear site data in your browser settings.'; };
    request.onblocked = () => { done.textContent = 'Close other Claimcode tabs to finish deleting the library.'; };
  };
})();
