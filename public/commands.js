// Command menu (Ctrl or Command + K) and optional single-key shortcuts.
const COMMANDS = [
  { group: 'Share', name: 'Add text to the share', key: 'n', run: () => { show('send'); if (!$('#ticket').hidden) closeTicket(); const last = textareas().pop(); last && !last.value ? last.focus() : addText(); } },
  { group: 'Share', name: 'Open a code', key: 'r', run: () => { show('receive'); if ($('#get').hidden) clearResult(); else $('#code').focus(); } },
  { group: 'Share', name: 'Create share', keys: 'Ctrl or ⌘ + Enter', run: () => { show('send'); create(); } },
  { group: 'Share', name: 'Preview the share', run: () => { show('send'); $('#preview').click(); } },
  { group: 'Library', name: 'Search the library', key: '/', run: () => { show('library'); $('#clipSearch').focus(); } },
  { group: 'Library', name: 'New note in the library', run: () => { show('library'); editClip(null); } },
  { group: 'Go to', name: 'My shares', run: () => show('history', true) },
  { group: 'Settings', name: 'Switch theme', run: () => $('#theme').click() },
  { group: 'Settings', name: 'Keyboard shortcuts', key: '?', run: () => openHelp() }
];
let picked = 0;
const matches = () => COMMANDS.filter(c => c.name.toLowerCase().includes($('#commandSearch').value.trim().toLowerCase()));
function paintCommands() {
  const list = matches();
  picked = Math.max(0, Math.min(picked, list.length - 1));
  $('#commandList').replaceChildren(...list.map((c, i) => el('li', { id: 'command' + i, role: 'option', ariaSelected: String(i === picked), onclick: () => runCommand(c), className: c.group !== list[i - 1]?.group ? 'first' : '', title: c.group },
    el('span', { textContent: c.name }), (c.key || c.keys) && el('kbd', { textContent: c.keys || c.key }))));
  if (!list.length) $('#commandList').append(el('li', { textContent: 'No matching command.' }));
  $('#commandSearch').setAttribute('aria-activedescendant', list.length ? 'command' + picked : '');
}
function runCommand(command) {
  $('#commands').close();
  command.run();
}
function openCommands() {
  if (document.querySelector('dialog[open]')) return;
  $('#commandSearch').value = '';
  picked = 0;
  paintCommands();
  $('#commands').showModal();
}
function openHelp() {
  $('#singleKeys').checked = store('singleKeys') !== false;
  $('#help').showModal();
}
$('#commandSearch').oninput = () => { picked = 0; paintCommands(); };
$('#commandSearch').onkeydown = e => {
  const list = matches();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); picked = (picked + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % (list.length || 1); paintCommands(); }
  if (e.key === 'Enter') { e.preventDefault(); if (list[picked]) runCommand(list[picked]); }
};
$('#commandButton').onclick = openCommands;
$('#singleKeys').onchange = e => store('singleKeys', e.target.checked);
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); return openCommands(); }
  const target = /** @type {HTMLElement} */ (e.target);
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || target.closest('input,textarea,select,[contenteditable]')) return;
  // Single keys can be turned off (they can clash with speech input).
  if (store('singleKeys') === false) return;
  if (e.key === 'c') {
    const row = /** @type {HTMLElement|null} */ (target.closest('.clip'));
    const clip = row && libraryClips.find(x => x.id === row.dataset.id);
    if (clip && !clip.deleted) { e.preventDefault(); copyClip(clip); }
    else if (target.closest('.got')) { e.preventDefault(); /** @type {HTMLElement|null} */ (target.closest('.got')?.querySelector('[data-copy]'))?.click(); }
    return;
  }
  const command = COMMANDS.find(c => c.key === e.key);
  if (command) { e.preventDefault(); command.run(); }
});
