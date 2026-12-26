// The local library and draft. Everything here stays in this browser (IndexedDB); nothing is sent.
const RECENT_CAP = 200, TRASH_DAYS = 30;
const Library = (() => {
  let db = null, persistent = true;
  const memory = { clips: new Map(), draft: new Map() };
  const open = new Promise(done => {
    try {
      const request = indexedDB.open('claimcode', 1);
      request.onupgradeneeded = () => { request.result.createObjectStore('clips', { keyPath: 'id' }); request.result.createObjectStore('draft', { keyPath: 'id' }); };
      request.onsuccess = () => {
        db = request.result;
        // Another tab is deleting the data: let go so it can finish.
        db.onversionchange = () => { db.close(); db = null; persistent = false; };
        done(true);
      };
      request.onerror = () => done(persistent = false);
    } catch { done(persistent = false); }
  });
  /** Runs one request; falls back to memory when the browser refuses storage. */
  const run = async (name, mode, work, fallback) => {
    await open;
    if (!db) return fallback(memory[name]);
    return new Promise((ok, no) => {
      const tx = db.transaction(name, mode), request = work(tx.objectStore(name));
      tx.oncomplete = () => ok(request.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  };
  const all = () => run('clips', 'readonly', s => s.getAll(), m => [...m.values()]);
  const put = clip => run('clips', 'readwrite', s => s.put(clip), m => m.set(clip.id, clip)).then(() => clip);
  const remove = id => run('clips', 'readwrite', s => s.delete(id), m => m.delete(id));
  const newId = () => crypto.getRandomValues(new Uint32Array(3)).join('-');
  /** Adds text, or refreshes the matching entry: the same text is never stored twice. */
  async function add(text, as, saved) {
    const clips = await all(), same = clips.find(c => c.text === text), now = Date.now();
    if (same) return { clip: await put({ ...same, as, saved: same.saved || saved, deleted: 0, updated: now }), duplicate: true };
    const clip = await put({ id: newId(), text, as, title: '', collection: '', saved, pinned: false, favorite: false, copies: 0, created: now, updated: now, deleted: 0 });
    const unkept = clips.filter(c => !c.saved && !c.pinned && !c.favorite && !c.deleted).sort((a, b) => a.updated - b.updated);
    for (const old of unkept.slice(0, Math.max(0, unkept.length + (saved ? 0 : 1) - RECENT_CAP))) await remove(old.id);
    return { clip, duplicate: false };
  }
  async function purge() {
    for (const c of await all()) if (c.deleted && c.deleted < Date.now() - TRASH_DAYS * 864e5) await remove(c.id);
  }
  const draft = {
    get: () => run('draft', 'readonly', s => s.get('draft'), m => m.get('draft')),
    set: items => items.length ? run('draft', 'readwrite', s => s.put({ id: 'draft', items }), m => m.set('draft', { id: 'draft', items }))
      : run('draft', 'readwrite', s => s.delete('draft'), m => m.delete('draft'))
  };
  return { all, put, remove, add, purge, draft, ready: () => open.then(() => persistent) };
})();

/* ---------- Library view ---------- */
let libraryClips = [];
const dayLabel = time => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : new Date(time).toLocaleDateString([], { dateStyle: 'medium' });
};
const clipName = c => c.title || c.text.trim().split('\n')[0].slice(0, 80) || TYPE_NAMES[c.as];
async function loadLibrary() {
  libraryClips = (await Library.all()).sort((a, b) => b.updated - a.updated);
  const names = [...new Set(libraryClips.filter(c => !c.deleted && c.collection).map(c => c.collection))].sort();
  const filter = $('#collectionFilter'), chosen = filter.value;
  filter.replaceChildren(el('option', { value: '', textContent: 'All collections' }), ...names.map(n => el('option', { value: n, textContent: n })));
  filter.value = names.includes(chosen) ? chosen : '';
  $('#collectionNames').replaceChildren(...names.map(n => el('option', { value: n })));
  renderLibrary();
  renderRecent();
}
const currentView = () => $('#clipView input:checked').value;
function shownClips() {
  const query = $('#clipSearch').value.trim().toLowerCase(), view = currentView(), type = $('#typeFilter').value, group = $('#collectionFilter').value;
  return libraryClips.filter(c => (view === 'trash' ? c.deleted : !c.deleted)
    && (view !== 'saved' || c.saved) && (view !== 'favorite' || c.favorite) && (view !== 'pinned' || c.pinned)
    && (!type || c.as === type) && (!group || c.collection === group)
    && (!query || [c.title, c.text, c.collection].join('\n').toLowerCase().includes(query)));
}
async function change(clip, values, message) {
  await Library.put({ ...clip, ...values });
  if (message) say(message);
  await loadLibrary();
}
async function copyClip(clip) {
  await copy(clip.text);
  await change(clip, { copies: clip.copies + 1 });
}
function clipRow(c) {
  const toggle = (label, values) => {
    const b = button(label, () => change(c, values).then(() => $(`[data-id="${c.id}"] [data-act="${label.split(' ').pop()}"]`)?.focus()), 'quiet');
    b.dataset.act = label.split(' ').pop();
    return b;
  };
  const actions = c.deleted
    ? [button('Restore', () => change(c, { deleted: 0 }, 'Restored.')), button('Delete for good', () => Library.remove(c.id).then(loadLibrary), 'danger')]
    : [button('Copy', () => copyClip(c), 'primary'), button('Use in share', () => useClips([c])),
      toggle(c.pinned ? 'Unpin' : 'Pin', { pinned: !c.pinned }),
      toggle(c.favorite ? 'Unfavorite' : 'Favorite', { favorite: !c.favorite }),
      button('Edit', () => editClip(c), 'quiet'),
      button('Delete', () => change(c, { deleted: Date.now() }, 'Moved to Recently deleted.'), 'quiet')];
  const row = el('li', { tabIndex: 0, className: 'clip' },
    el('div', { className: 'entry' }, el('strong', { textContent: clipName(c) }),
      el('p', { textContent: [TYPE_NAMES[c.as], c.collection, c.saved ? 'Saved' : '', c.pinned ? 'Pinned' : '', c.favorite ? 'Favorite' : '', c.copies ? `copied ${plural(c.copies, 'time')}` : ''].filter(Boolean).join(' · ') })),
    el('div', { className: 'actions' }, ...actions));
  row.dataset.id = c.id;
  return row;
}
function renderLibrary() {
  const list = shownClips();
  const active = libraryClips.filter(c => !c.deleted);
  $('#shareShown').disabled = !list.length || currentView() === 'trash';
  $('#clearRecent').disabled = !active.some(c => !c.saved && !c.pinned && !c.favorite);
  if (!list.length) {
    $('#clips').replaceChildren(el('li', { className: 'empty' }, el('strong', { textContent: libraryClips.length ? 'Nothing matches.' : 'Your library is empty.' }),
      el('p', { textContent: libraryClips.length ? 'Change the search or filters.' : 'Save a note here, or create a share and its text appears as recent. It stays in this browser.' })));
    return;
  }
  if ($('#sortClips').value === 'copies') {
    $('#clips').replaceChildren(...[...list].sort((a, b) => b.copies - a.copies || b.updated - a.updated).map(clipRow));
    return;
  }
  const rows = [];
  let heading = '';
  // Pinned entries lead; the rest are grouped by the day they were last changed.
  for (const c of [...list.filter(c => c.pinned && !c.deleted), ...list.filter(c => !c.pinned || c.deleted)]) {
    const group = c.pinned && !c.deleted ? 'Pinned' : dayLabel(c.updated);
    if (group !== heading) rows.push(el('li', { className: 'day' }, el('h3', { textContent: heading = group })));
    rows.push(clipRow(c));
  }
  $('#clips').replaceChildren(...rows);
}
let editing = null;
function editClip(clip) {
  editing = clip;
  $('#clipTitle').textContent = clip ? 'Edit entry' : 'New note';
  $('#clipName').value = clip?.title || '';
  $('#clipText').value = clip?.text || '';
  $('#clipCollection').value = clip?.collection || $('#collectionFilter').value;
  $('#clipError').textContent = '';
  $('#clipDialog').showModal();
  $(clip ? '#clipName' : '#clipText').focus();
}
$('#clipForm').onsubmit = async e => {
  e.preventDefault();
  const text = $('#clipText').value, title = $('#clipName').value.trim(), collection = $('#clipCollection').value.trim();
  if (!text.trim()) return $('#clipError').textContent = 'Write something first.';
  if (editing) await Library.put({ ...editing, text, title, collection, as: text === editing.text ? editing.as : detectType(text), saved: true, updated: Date.now() });
  else {
    const { clip, duplicate } = await Library.add(text, detectType(text), true);
    await Library.put({ ...clip, title: title || clip.title, collection: collection || clip.collection });
    if (duplicate) say('That text was already in your library, so it was updated.');
  }
  $('#clipDialog').close();
  await loadLibrary();
};
$('#clipCancel').onclick = () => $('#clipDialog').close();
$('#newClip').onclick = () => editClip(null);
for (const id of ['#clipSearch', '#clipView', '#typeFilter', '#collectionFilter', '#sortClips']) $(id).oninput = renderLibrary;
$('#typeFilter').append(...Object.entries(TYPE_NAMES).map(([value, textContent]) => el('option', { value, textContent })));
$('#shareShown').onclick = () => useClips(shownClips().slice().reverse());
$('#clearRecent').onclick = async e => {
  const control = e.target;
  if (!control.dataset.sure) {
    control.dataset.sure = 'yes';
    control.textContent = 'Yes, clear recent';
    setTimeout(() => { delete control.dataset.sure; control.textContent = 'Clear recent'; }, 4000);
    return;
  }
  delete control.dataset.sure;
  control.textContent = 'Clear recent';
  for (const c of libraryClips) if (!c.saved && !c.pinned && !c.favorite && !c.deleted) await Library.put({ ...c, deleted: Date.now() });
  say('Recent entries moved to Recently deleted.');
  await loadLibrary();
};
$('#exportClips').onclick = async () => {
  const data = (await Library.all()).filter(c => !c.deleted).map(({ text, as, title, collection, created }) => ({ text, as, title, collection, created }));
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'claimcode-library.json');
};
Library.purge().catch(() => {});
