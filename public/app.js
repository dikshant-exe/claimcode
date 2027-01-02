/** @type {(s:string)=>any} */
const $ = s => document.querySelector(s);
/** @returns {any} */
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(k => k !== null && k !== false && k !== undefined));
  return node;
};
const button = (text, onclick, kind = '') => el('button', { type: 'button', className: 'btn ' + kind, textContent: text, onclick });
const store = (key, value) => {
  try {
    if (value === undefined) return JSON.parse(localStorage[key]);
    localStorage[key] = JSON.stringify(value);
  } catch { return null; }
};

const MAX_ITEMS = 30, MAX_FILES = 10e6, MAX_TEXT = 200000, MAX_BODY = 14e6, HISTORY = 100;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const bytesLabel = n => n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const pretty = code => code.slice(0, 5) + '-' + code.slice(5);
const when = t => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const left = t => {
  const m = Math.ceil((t - Date.now()) / 60000);
  if (m <= 0) return 'expired';
  if (m < 60) return plural(m, 'minute') + ' left';
  if (m < 48 * 60) return plural(Math.round(m / 60), 'hour') + ' left';
  return plural(Math.round(m / 1440), 'day') + ' left';
};

let toastTimer;
const say = text => {
  const t = $('#msg');
  t.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.textContent = '', 5000);
};
const copy = (text, done = 'Copied.') => navigator.clipboard.writeText(text)
  .then(() => say(done), () => say('Copy was blocked. Select the text and copy it yourself.'));

// The same rules as server.js, which enforces them for itself. Tested before upper-casing.
const NEW_PASSWORD = /^(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9]{6}$/;
const PASSWORD = /^[A-Za-z0-9]{6}$/;
const BAD_PASSWORD = 'A password must be exactly 6 characters, using both letters (A–Z) and numbers (0–9).';
const BAD_TYPED = 'This password is exactly 6 letters or numbers.';
const offline = 'Could not reach the server. Check your connection and try again.';
const api = async (url, body) => {
  let r, d;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    d = await r.json();
  } catch { throw Error(offline); }
  if (!r.ok) throw Object.assign(Error(d.error), d, { status: r.status });
  return d;
};

/** Opens a share, doing the server's puzzle first if it asks for one. */
const retrieve = async body => {
  for (let tries = 0; ; tries++) {
    try { return await api('/api/retrieve', body); } catch (e) {
      if (!e.challenge || tries === 3) throw e;
      body = { ...body, proof: { token: e.challenge.token, solution: await solveProof(e.challenge.token, e.challenge.bits) } };
    }
  }
};

/* ---------- Tabs ---------- */
const tabs = [...document.querySelectorAll('[role=tab]')].map(t => /** @type {HTMLElement} */ (t));
function show(name, focus = false) {
  for (const tab of tabs) {
    const on = tab.id === 'tab-' + name;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $('#' + tab.getAttribute('aria-controls')).hidden = !on;
    if (on && focus) tab.focus();
  }
  document.body.dataset.view = name;
  if (name === 'history') { renderHistory(); refreshStatus(); }
  if (name === 'library') loadLibrary();
}
tabs.forEach((tab, i) => {
  tab.onclick = () => show(tab.id.slice(4));
  tab.onkeydown = e => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(tabs[(to + tabs.length) % tabs.length].id.slice(4), true);
  };
});

/* ---------- Composer ---------- */
/** @type {{file:File,box:HTMLElement}[]} */
let files = [];
let textNumber = 0;
const textareas = () => [...document.querySelectorAll('#items textarea')].map(t => /** @type {HTMLTextAreaElement} */ (t));
// Empty text boxes are never sent, so they don't use up one of the 30 places.
const itemCount = () => files.length + textareas().filter(t => t.value).length;

function meter() {
  const size = files.reduce((n, f) => n + f.file.size, 0);
  $('#meter').textContent = `${itemCount()} of ${MAX_ITEMS} items. ${bytesLabel(size)} of 10 MB in files.`;
}
/** Enter keeps the indentation and Tab indents in code. Escape, then Tab, leaves the box. */
function codeKeys(area, typeOf) {
  let leave = false;
  area.addEventListener('keydown', e => {
    if (e.key === 'Escape') { leave = true; return; }
    if (typeOf() !== 'code' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab' && !e.shiftKey && !leave) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new Event('input')); }
    else if (e.key === 'Enter') {
      const line = area.value.slice(0, area.selectionStart).split('\n').pop(), indent = line.match(/^[ \t]*/)[0];
      if (indent) { e.preventDefault(); area.setRangeText('\n' + indent, area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new Event('input')); }
    }
    leave = false;
  });
}
function addText(focus = true, value = '', as = '') {
  if (files.length + textareas().length >= MAX_ITEMS) return say(`A share holds up to ${MAX_ITEMS} items.`);
  const id = 'text' + ++textNumber;
  const area = el('textarea', { id, value, placeholder: 'Type or paste text, a link, a number or code', maxLength: MAX_TEXT });
  const count = el('span', { className: 'muted' });
  const type = el('select', { className: 'type', ariaLabel: 'Content type' }, el('option', { value: '' }),
    ...Object.entries(TYPE_NAMES).map(([v, name]) => el('option', { value: v, textContent: name })));
  type.value = as;
  const gutter = el('pre', { className: 'gutter', ariaHidden: 'true' });
  const hint = el('p', { className: 'hint', textContent: 'Tab indents. Press Escape, then Tab, to move on.' });
  const typeOf = () => type.value || detectType(area.value);
  const paint = () => {
    const kind = typeOf(), isCode = kind === 'code';
    type.options[0].textContent = 'Auto: ' + TYPE_NAMES[detectType(area.value)];
    area.wrap = isCode ? 'off' : 'soft';
    area.spellcheck = !isCode;
    box.classList.toggle('code-item', isCode);
    gutter.hidden = hint.hidden = !isCode;
    if (isCode) gutter.textContent = area.value.split('\n').map((_, i) => i + 1).join('\n');
    count.textContent = area.value.length > MAX_TEXT * .8 ? `${area.value.length.toLocaleString()} of ${MAX_TEXT.toLocaleString()} characters` : '';
  };
  const box = el('div', { className: 'item text-item' },
    el('div', { className: 'item-head' }, el('label', { htmlFor: id, className: 'sr', textContent: 'Text' }), type, count,
      moveButtons(() => box),
      button('Remove', () => { box.remove(); changed(); $('#addText').focus(); }, 'quiet')),
    el('div', { className: 'editor' }, gutter, area), hint);
  area.oninput = () => { paint(); changed(); };
  area.onchange = warnDuplicate;
  area.onscroll = () => gutter.scrollTop = area.scrollTop;
  type.onchange = () => { paint(); changed(); };
  codeKeys(area, typeOf);
  $('#items').append(box);
  paint();
  changed();
  if (focus) area.focus();
}
/** Up and down buttons. Items are sent in the order they appear. */
function moveButtons(box) {
  const move = (up, control) => {
    const node = box(), other = up ? node.previousElementSibling : node.nextElementSibling;
    if (!other) return;
    up ? other.before(node) : other.after(node);
    changed();
    control.focus();
  };
  const up = button('↑', () => move(true, up), 'quiet icon'), down = button('↓', () => move(false, down), 'quiet icon');
  up.title = up.ariaLabel = 'Move up';
  down.title = down.ariaLabel = 'Move down';
  return el('span', { className: 'moves' }, up, down);
}
/** The composer's items, in screen order. @returns {any[]} */
function draftItems() {
  return [...$('#items').children].map(box => {
    const area = box.querySelector('textarea');
    if (area) return { kind: 'text', text: area.value, as: box.querySelector('select').value || detectType(area.value) };
    const entry = files.find(f => f.box === box);
    return entry && { kind: 'file', file: entry.file };
  }).filter(i => i && (i.kind === 'file' || i.text));
}
function warnDuplicate() {
  const seen = new Set();
  const twice = draftItems().some(i => {
    const key = i.kind === 'text' ? 't' + i.text : `f${i.file.name}:${i.file.size}:${i.file.lastModified}`;
    return seen.has(key) || !seen.add(key);
  });
  $('#note').textContent = twice ? 'The same item is in this share twice.' : '';
}
/** Called after anything in the composer changes. */
let draftTimer, draftTouched = false;
function changed() {
  meter();
  clearTimeout(draftTimer);
  // Nothing typed yet (start-up or a reset) must not overwrite the stored draft.
  if (draftItems().length || draftTouched) { draftTouched = true; draftTimer = setTimeout(saveDraftNow, 300); }
}
// Only text is kept: files can be large and are easy to add again.
function saveDraftNow() {
  clearTimeout(draftTimer);
  if (draftTouched && typeof Library !== 'undefined') Library.draft.set(draftItems().filter(i => i.kind === 'text').map(i => ({ text: i.text, as: i.as }))).catch(() => {});
}
addEventListener('pagehide', saveDraftNow);
/** Puts library entries into the share being written, after what is already there. */
function useClips(clips) {
  if (!$('#ticket').hidden) closeTicket();
  show('send');
  const empty = textareas().filter(t => !t.value);
  let added = 0;
  for (const c of clips) {
    if (files.length + textareas().filter(t => t.value).length >= MAX_ITEMS) break;
    empty.shift()?.closest('.item')?.remove();
    addText(false, c.text, c.as);
    added++;
  }
  say(added === clips.length ? `Added ${plural(added, 'item')} to the share.` : `Added ${added} of ${clips.length}. A share holds up to ${MAX_ITEMS} items.`);
  $('#make').focus();
}
// The newest library entries, one press from being copied.
async function renderRecent() {
  const clips = (await Library.all()).filter(c => !c.deleted).sort((a, b) => b.updated - a.updated).slice(0, 3);
  $('#recentLocal').hidden = !clips.length;
  $('#recentLocal').replaceChildren(...clips.map(c => el('li', {}, el('span', { textContent: clipName(c) }),
    Object.assign(button('Copy', () => copyClip(c), 'quiet'), { ariaLabel: 'Copy ' + clipName(c) }))));
}
$('#saveDraft').onclick = async () => {
  const texts = draftItems().filter(i => i.kind === 'text');
  if (!texts.length) return $('#sendError').textContent = 'There is no text to save yet.';
  let repeats = 0;
  for (const t of texts) if ((await Library.add(t.text, t.as, true)).duplicate) repeats++;
  say(repeats === texts.length ? 'Already in your library.' : `Saved ${plural(texts.length, 'item')} to your library.`);
};
const extension = name => (name.includes('.') ? String(name.split('.').pop()).slice(0, 4) : 'file').toUpperCase();
const RASTER = /^image\/(png|jpeg|gif|webp)$/;
const dataUrl = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result));
  r.onerror = () => no(Error('A file could not be read. Remove it and add it again.'));
  r.readAsDataURL(blob);
});
function addFiles(list) {
  const refused = [];
  for (const file of list) {
    if (itemCount() >= MAX_ITEMS) { refused.push(`A share holds up to ${MAX_ITEMS} items.`); break; }
    if (files.reduce((n, f) => n + f.file.size, 0) + file.size > MAX_FILES) { refused.push(`${file.name} was not added. Files are limited to 10 MB in total.`); continue; }
    const thumb = el('span', { className: 'thumb', textContent: extension(file.name) });
    if (RASTER.test(file.type)) dataUrl(file).then(src => thumb.replaceChildren(el('img', { src, alt: '' })), () => {});
    const entry = { file, box: el('div', { className: 'item file-item' }) };

    entry.box.append(thumb, el('span', { className: 'name' }, el('strong', { textContent: file.name }), el('small', { textContent: bytesLabel(file.size) })),
      moveButtons(() => entry.box),
      el('button', { type: 'button', className: 'btn quiet', textContent: 'Remove', ariaLabel: 'Remove ' + file.name, onclick: () => {
        files = files.filter(f => f !== entry); entry.box.remove(); changed(); warnDuplicate(); $('#files').focus();
      } }));
    files.push(entry);
    $('#items').append(entry.box);
  }
  changed();
  warnDuplicate();
  $('#sendError').textContent = refused.join(' ');
}
function resetComposer() {
  files = [];
  $('#items').replaceChildren();
  $('#options').reset();
  $('#maxViews').disabled = false;
  reveal($('[data-reveal=newpw]'), false);
  $('#sendError').textContent = '';
  $('#note').textContent = '';
  addText(false);
  expiryHint();
}

$('#addText').onclick = () => addText();
/** Link and Code take the empty box if there is one, and add a new one if not. */
function addAs(as) {
  const empty = textareas().find(t => !t.value);
  if (!empty) return addText(true, '', as);
  const type = /** @type {HTMLSelectElement} */ (empty.closest('.item')?.querySelector('select'));
  type.value = as;
  type.dispatchEvent(new Event('change'));
  empty.focus();
}
$('#addLink').onclick = () => addAs('url');
$('#addCode').onclick = () => addAs('code');
$('#pickFiles').onclick = () => $('#files').click();
$('#files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
const sending = () => !$('#send').hidden && !$('#composer').hidden && !$('#make').disabled;
document.onpaste = e => {
  const typing = /** @type {Element} */ (e.target).matches?.('textarea,input') && e.clipboardData?.types.includes('text/plain');
  if (e.clipboardData?.files.length && sending() && !typing) { e.preventDefault(); addFiles(e.clipboardData.files); }
};
let dragDepth = 0;
const hasFiles = e => e.dataTransfer?.types.includes('Files');
const overlay = on => { $('#overlay').hidden = !on; if (!on) dragDepth = 0; };
addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; overlay(true); } });
addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) overlay(false); });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); // otherwise the browser leaves the page and the draft is lost
  overlay(false);
  if ($('#make').disabled) return;
  show('send');
  if ($('#composer').hidden) closeTicket();
  addFiles(e.dataTransfer?.files || []);
});

const minutes = () => +$('#options').elements.minutes.value;
const expiryHint = () => $('#expiryHint').textContent = 'Deletes ' + when(Date.now() + minutes() * 60000) + '.';
$('#options').onchange = () => { expiryHint(); $('#maxViews').disabled = $('#once').checked; };

$('#clearAll').onclick = e => {
  const control = e.target;
  if (!draftItems().length) { Library.draft.set([]).catch(() => {}); return resetComposer(); }
  if (control.dataset.sure) { delete control.dataset.sure; control.textContent = 'Clear all'; resetComposer(); Library.draft.set([]).catch(() => {}); return say('Cleared.'); }
  control.dataset.sure = 'yes';
  control.textContent = 'Yes, clear everything';
  setTimeout(() => { delete control.dataset.sure; control.textContent = 'Clear all'; }, 4000);
};
$('#preview').onclick = async () => {
  const draft = draftItems();
  if (!draft.length) return $('#sendError').textContent = 'Add some text or a file first.';
  const list = $('#previewList');
  list.replaceChildren(...await Promise.all(draft.map(async (i, n) => {
    if (i.kind === 'text') return el('article', { className: 'got' }, el('h3', { textContent: `${n + 1}. ${TYPE_NAMES[i.as]}` }), el('pre', { textContent: i.text, tabIndex: 0 }));
    const box = el('article', { className: 'got' }, el('h3', { textContent: `${n + 1}. ${i.file.name}` }), el('small', { textContent: bytesLabel(i.file.size) }));
    if (RASTER.test(i.file.type)) box.append(el('img', { src: await dataUrl(i.file), alt: i.file.name }));
    return box;
  })));
  $('#previewDialog').showModal();
};

function reveal(toggle, on) {
  $('#' + toggle.dataset.reveal).type = on ? 'text' : 'password';
  toggle.textContent = on ? 'Hide' : 'Show';
  toggle.setAttribute('aria-pressed', String(on));
}
document.querySelectorAll('[data-reveal]').forEach(t => {
  const toggle = /** @type {HTMLElement} */ (t);
  toggle.onclick = () => reveal(toggle, toggle.getAttribute('aria-pressed') !== 'true');
});

/** fetch() has no upload progress, so sharing uses XMLHttpRequest. */
let upload;
const send = (body, progress) => new Promise((ok, no) => {
  const x = upload = new XMLHttpRequest();
  x.open('POST', '/api/shares');
  x.setRequestHeader('Content-Type', 'application/json');
  x.upload.onprogress = e => e.lengthComputable && progress(e.loaded / e.total);
  x.onload = () => {
    let d;
    try { d = JSON.parse(x.responseText); } catch { return no(Error(offline)); }
    x.status === 201 ? ok(d) : no(Error(d.error));
  };
  x.onerror = () => no(Object.assign(Error(offline), { lost: true }));
  x.onabort = () => no(Error('Upload cancelled. Your items are still here.'));
  x.send(body);
});

/** The same content keeps the same key, so trying again cannot create a duplicate. */
let lastRequest = '', lastKey = '';
const requestKey = request => {
  if (request !== lastRequest) { lastRequest = request; lastKey = [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join(''); }
  return lastKey;
};
let creating = false;
async function create() {
  // While the finished share is on screen its items are still in the composer: never send them twice.
  if (creating || !$('#ticket').hidden) return;
  creating = true;
  const make = $('#make'), error = $('#sendError');
  error.textContent = '';
  make.disabled = true;
  make.textContent = 'Creating…';
  // Anything changed during the upload would not be in the share and would be cleared after it.
  const lock = on => { $('.content').inert = on; $('#options').inert = on; };
  lock(true);
  let cancelled = false;
  $('#cancel').onclick = () => { cancelled = true; upload?.abort(); };
  let failed = false;
  try {
    const draft = draftItems();
    const texts = draft.filter(i => i.kind === 'text'), chosen = draft.filter(i => i.kind === 'file').map(i => i.file);
    if (!draft.length) throw Error('Add some text or a file first.');
    if (draft.length > MAX_ITEMS) throw Error(`A share holds up to ${MAX_ITEMS} items.`);
    const password = $('#newpw').value;
    if (password && !NEW_PASSWORD.test(password)) {
      $('#newpw').focus();
      throw Error(BAD_PASSWORD);
    }
    $('#progress').hidden = false;
    $('#bar').value = 0;
    /** @type {any[]} */
    const items = [];
    for (const i of draft) items.push(i.kind === 'text' ? { kind: 'text', text: i.text, as: i.as }
      : { kind: 'file', name: i.file.name, type: i.file.type, data: (await dataUrl(i.file)).split(',')[1] || '' });
    if (cancelled) throw Error('Upload cancelled. Your items are still here.');
    const options = { minutes: minutes(), password: password.toUpperCase(), once: $('#once').checked, maxViews: +$('#maxViews').value || undefined };
    const request = JSON.stringify({ items, ...options });
    const body = JSON.stringify({ items, ...options, key: requestKey(request) });
    if (new Blob([body]).size > MAX_BODY) throw Error('This share is too large. Remove some text or files.');
    const progress = part => { $('#bar').value = part; };
    const d = await send(body, progress).catch(async e => {
      if (!e.lost) throw e;
      make.textContent = 'Retrying…';
      await new Promise(done => setTimeout(done, 1000));
      if (cancelled) throw Error('Upload cancelled. Your items are still here.');
      return send(body, progress);
    });
    lastRequest = '';
    const summary = [texts.length && plural(texts.length, 'text'), chosen.length && plural(chosen.length, 'file')].filter(Boolean).join(', ');
    const share = {
      code: d.code, owner: d.owner, expires: d.expires, created: Date.now(), once: options.once, protected: !!options.password,
      maxViews: options.once ? undefined : options.maxViews, label: $('#label').value.trim(), summary, names: chosen.map(f => f.name)
    };
    remember(share);
    // Shared text shows up as recent in the library. One-time and password shares are left out on purpose.
    if (!options.once && !options.password) for (const t of texts) Library.add(t.text, t.as, false).catch(() => {});
    // The sent items stay on the page behind the ticket, but they are no longer a draft.
    draftTouched = false;
    clearTimeout(draftTimer);
    Library.draft.set([]).catch(() => {});
    showTicket(share, true);
  } catch (e) { error.textContent = e.message; failed = !cancelled; }
  $('#progress').hidden = true;
  lock(false);
  make.disabled = false;
  make.textContent = failed && draftItems().length ? 'Try again' : 'Create share';
  creating = false;
}
$('#options').onsubmit = e => { e.preventDefault(); create(); };
$('#composer').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); create(); } };

/* ---------- Share ticket ---------- */
const linkFor = code => `${location.origin}/#${pretty(code)}`;
function qrSvg(text) {
  const qr = /** @type {any} */ (window).qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  // Always black on white with a quiet zone, so cameras can read it in either theme.
  svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`);
  svg.setAttribute('class', 'qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR code that opens the share link');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
let created = false;
/** fresh: just created, so leaving the ticket starts an empty draft. Otherwise the draft is kept. */
function showTicket(share, fresh = false) {
  if (fresh) created = true;
  const link = linkFor(share.code);
  const heading = el('h2', { textContent: 'Your share is ready', tabIndex: -1 });
  const facts = [
    `Deletes ${when(share.expires)}.`,
    share.once ? 'Opens once, then it is gone. Don’t test the link yourself.' : share.maxViews ? `Can be opened ${share.maxViews} times.` : 'Can be opened until then.',
    share.protected ? 'Send the password separately.' : 'Anyone with the code can open it.'
  ];
  const actions = el('div', { className: 'actions' },
    button('Copy link', () => copy(link, 'Link copied.'), 'primary'),
    button('Copy code', () => copy(pretty(share.code), 'Code copied.')),
    !!navigator.share && button('Share…', () => navigator.share({ title: 'Claimcode', url: link }).catch(() => {})),
    created ? button('New share', closeTicket) : button('Back to draft', closeTicket));
  $('#ticket').replaceChildren(
    el('div', { className: 'stub' },
      el('div', {}, heading,
        el('output', { className: 'code', ariaLabel: 'Code ' + pretty(share.code), textContent: pretty(share.code) }),
        el('p', { textContent: share.summary }),
        el('ul', {}, ...facts.map(f => el('li', { textContent: f })))),
      el('div', { className: 'scan' }, qrSvg(link), el('p', { textContent: 'Scan with a phone camera' }))),
    actions);
  $('#composer').hidden = true;
  $('#ticket').hidden = false;
  heading.focus();
}
function closeTicket() {
  // A just-created share leaves its items behind; never offer them again as a new draft.
  if (created) { resetComposer(); created = false; }
  $('#ticket').hidden = true;
  $('#ticket').replaceChildren();
  $('#composer').hidden = false;
  textareas()[0]?.focus();
}

/* ---------- History ---------- */
const history_ = () => /** @type {any[]} */ (store('recent') || []);
const ended = s => !!s.ended || s.expires <= Date.now();
function save(list) {
  // Over the cap, drop ended shares first: an active one carries its only revoke key.
  while (list.length > HISTORY) {
    let i = list.map(ended).lastIndexOf(true);
    list.splice(i < 0 ? list.length - 1 : i, 1);
  }
  store('recent', list);
  renderHistory();
}
const remember = share => save([share, ...history_()]);
const update = (code, change) => save(history_().map(s => s.code === code ? { ...s, ...change } : s));
const statusOf = s => s.ended === 'revoked' ? 'Revoked'
  : s.expires <= Date.now() ? 'Expired'
    : s.held && !s.ended ? 'On hold by the operator'
    : s.ended ? (s.once ? 'Opened or removed' : 'No longer available')
      : 'Active';

/** How much of a share's lifetime is left, drawn as a draining line. */
function lifeBar(share) {
  const bar = el('span', { className: 'life', ariaHidden: 'true' });
  bar.style.setProperty('--left', String(Math.max(0, Math.min(1, (share.expires - Date.now()) / (share.expires - share.created)))));
  return bar;
}
let confirming = '';
/** The three newest shares that still open, under the sharing box. */
function renderLatest(all) {
  const list = all.filter(s => !ended(s)).slice(0, 3);
  $('#latestWrap').hidden = !list.length;
  $('#latest').replaceChildren(...list.map(s => el('li', {},
    el('span', { className: 'name' }, el('strong', { textContent: s.label || s.summary || 'Share' }), el('small', { textContent: left(s.expires) })),
    el('code', { textContent: pretty(s.code) }),
    Object.assign(button('Show', () => { show('send'); showTicket({ ...s, summary: s.summary || '' }); $('#workspace').scrollIntoView(); }), { ariaLabel: 'Show share ' + pretty(s.code) }))));
}
$('#viewAll').onclick = () => { show('history'); $('#workspace').scrollIntoView(); };
function renderHistory() {
  const all = history_(), query = $('#search').value.trim().toLowerCase();
  const active = all.filter(s => !ended(s)).length;
  $('#historyCount').hidden = !active;
  $('#historyCount').textContent = active;
  renderLatest(all);
  $('#clearEnded').disabled = !all.some(ended);
  const flat = query.replace(/-/g, '');
  const list = all.filter(s => !query || s.code.toLowerCase().includes(flat) ||
    [s.label, s.summary, ...(s.names || [])].join('\n').toLowerCase().includes(query));
  if (!list.length) {
    $('#recent').replaceChildren(el('li', { className: 'empty' }, el('strong', { textContent: all.length ? 'Nothing matches that search.' : 'No shares yet.' }),
      el('p', { textContent: all.length ? 'Try part of a name or code.' : 'Shares you create in this browser appear here, so you can copy or revoke them.' }),
      !all.length && button('Create a share', () => { show('send'); textareas()[0]?.focus(); }, 'primary')));
    return;
  }
  $('#recent').replaceChildren(...list.map(s => {
    const over = ended(s), name = s.label || s.summary || 'Share';
    const revoke = confirming === s.code
      ? [button('Yes, revoke', () => doRevoke(s), 'danger'), button('Keep it', () => { confirming = ''; renderHistory(); })]
      : [button('Revoke', () => { confirming = s.code; renderHistory(); $('#recent .danger')?.focus(); })];
    return el('li', { className: over ? 'over' : '' },
      el('div', { className: 'entry' },
        el('strong', { textContent: name }),
        el('span', { className: 'status' + (over ? '' : ' on'), textContent: statusOf(s) }),
        el('p', {}, el('code', { textContent: pretty(s.code) }),
          [s.label && s.summary, s.protected && 'password', s.once && 'opens once', over ? (s.created ? 'made ' + when(s.created) : '') : left(s.expires)].filter(Boolean).map(x => ' · ' + x).join('')),
        !over && s.created && lifeBar(s)),
      el('div', { className: 'actions' }, ...(over
        ? [button('Remove from history', () => save(history_().filter(x => x.code !== s.code)))]
        : [button('Copy link', () => copy(linkFor(s.code), 'Link copied.')), button('QR', () => { show('send'); showTicket({ ...s, summary: s.summary || '' }); }), ...revoke])));
  }));
}
async function doRevoke(share) {
  confirming = '';
  try {
    await api('/api/revoke', { code: share.code, owner: share.owner });
    update(share.code, { ended: 'revoked' });
    say('Revoked.');
  } catch (e) {
    if (e.status !== 404) return say(e.message);
    update(share.code, { ended: 'gone' });
    say('That share was already gone.');
  }
  $('#search').focus();
}
async function refreshStatus() {
  const live = history_().filter(s => !ended(s));
  if (!live.length) return;
  try {
    const gone = new Set(), held = new Set(), answered = new Set(live.map(s => s.code));
    // The server answers for 30 at a time.
    for (let at = 0; at < live.length; at += 30) {
      const some = live.slice(at, at + 30);
      const d = await api('/api/status', { shares: some.map(s => ({ code: s.code, owner: s.owner })) });
      some.forEach((s, i) => { if (d.active[i] === false) gone.add(s.code); if (d.state?.[i] === 'held') held.add(s.code); });
    }
    const before = history_(), after = before.map(s => !answered.has(s.code) ? s
      : { ...s, held: held.has(s.code), ...(gone.has(s.code) && !s.ended ? { ended: 'gone' } : {}) });
    // Held is not ended: it is looked up again each time, and cleared when the share is released.
    if (after.some((s, i) => !!s.held !== !!before[i].held || s.ended !== before[i].ended)) save(after);
  } catch { /* offline or rate limited: keep what we know */ }
}
$('#search').oninput = renderHistory;
$('#clearEnded').onclick = () => { save(history_().filter(s => !ended(s))); say('Ended shares cleared.'); $('#search').focus(); };
addEventListener('storage', renderHistory);
setInterval(() => { if (!$('#history').hidden && !$('#history').contains(document.activeElement)) renderHistory(); }, 30000);

/* ---------- Receive ---------- */
const clean = value => (value.includes('#') ? value.slice(value.lastIndexOf('#') + 1) : value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
const format = code => code.length > 5 ? pretty(code) : code;
let unsaved = false;
addEventListener('beforeunload', e => { if (unsaved) e.preventDefault(); });

/** The code the server has said takes a six-character password. */
let sixFor = '';
$('#code').oninput = e => {
  const input = e.target;
  if (input.selectionStart === input.value.length || input.value.includes('#')) input.value = format(clean(input.value));
  $('#pwbox').hidden = true;
  $('#pw').value = '';
  $('#getError').textContent = '';
};
new MutationObserver(() => $('#codebox').classList.toggle('bad', !!$('#getError').textContent)).observe($('#getError'), { childList: true });
function clearResult() {
  unsaved = false;
  $('#result').replaceChildren();
  $('#get').hidden = false;
  $('#code').value = '';
  $('#pw').value = '';
  $('#pwbox').hidden = true;
  $('#code').focus();
}
// With a single item, saving it saves the whole share.
const savedOnly = () => { if ($('#result').querySelectorAll('.got').length === 1) unsaved = false; };
const decode = data => Uint8Array.from(atob(data), c => c.charCodeAt(0));
function saveBlob(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
/** Shows text safely, turning only http(s) addresses into links. */
function linked(text) {
  const pre = el('pre', { tabIndex: 0 });
  text.split(/(https?:\/\/[^\s<>"']+)/g).forEach((part, i) => {
    const url = i % 2 ? part.replace(/[.,;:!?)\]]+$/, '') : '';
    if (!url) return pre.append(part);
    pre.append(el('a', { href: url, textContent: url, target: '_blank', rel: 'noopener noreferrer' }), part.slice(url.length));
  });
  return pre;
}
/** Code keeps its layout and gets line numbers that are not copied with it. */
function numbered(text) {
  return el('div', { className: 'editor code-item' }, el('pre', { className: 'gutter', ariaHidden: 'true', textContent: text.split('\n').map((_, i) => i + 1).join('\n') }),
    el('pre', { className: 'source', textContent: text, tabIndex: 0 }));
}
const TEXTFILE = /\.(txt|md|csv|tsv|json|log|js|ts|py|java|c|cpp|h|css|html|xml|yml|yaml|toml|sh|sql)$/i;
// Formats browsers commonly play. Anything else is offered as a download only.
const AUDIO = /^audio\/(mpeg|mp4|ogg|wav|x-wav|webm|aac|flac)$/, VIDEO = /^video\/(mp4|webm|ogg|quicktime)$/;
function viewImage(src, alt) {
  const img = $('#viewer img');
  img.src = src;
  img.alt = alt;
  $('#viewer').showModal();
}
function card(item, n) {
  if (item.kind === 'text') {
    const card_ = el('article', { className: 'got', tabIndex: 0 },
      el('div', { className: 'item-head' }, el('h3', { textContent: `${TYPE_NAMES[item.as || detectType(item.text)]} ${n}` }),
        el('span', { className: 'muted', textContent: plural(item.text.length, 'character') }),
        Object.assign(button('Copy', () => copy(item.text).then(savedOnly)), { ariaKeyShortcuts: 'c' }),
        button('Save .txt', () => { saveBlob(new Blob([item.text], { type: 'text/plain' }), `text-${n}.txt`); savedOnly(); })),
      (item.as || detectType(item.text)) === 'code' ? numbered(item.text) : linked(item.text));
    [...card_.querySelectorAll('button')].find(b => b.textContent === 'Copy').dataset.copy = 'yes';
    return card_;
  }
  const bytes = decode(item.data);
  const download = button('Download', () => { saveBlob(new Blob([bytes], { type: 'application/octet-stream' }), item.name); savedOnly(); }, 'primary');
  download.ariaLabel = 'Download ' + item.name;
  const box = el('article', { className: 'got' },
    el('div', { className: 'file-item' }, el('span', { className: 'thumb', textContent: extension(item.name) }),
      el('span', { className: 'name' }, el('h3', { textContent: item.name }), el('small', { textContent: bytesLabel(bytes.length) })), download));
  if (RASTER.test(item.type)) {
    const src = `data:${item.type};base64,${item.data}`;
    box.append(el('button', { type: 'button', className: 'preview', ariaLabel: 'Enlarge ' + item.name, onclick: () => viewImage(src, item.name) }, el('img', { src, alt: item.name })));
  } else if (AUDIO.test(item.type) || VIDEO.test(item.type)) {
    box.append(el(AUDIO.test(item.type) ? 'audio' : 'video', { controls: true, preload: 'metadata', src: `data:${item.type};base64,${item.data}`, ariaLabel: 'Play ' + item.name }));
  } else if (TEXTFILE.test(item.name)) {
    const head = new TextDecoder().decode(bytes.slice(0, 4000));
    box.append(el('details', {}, el('summary', { textContent: bytes.length > 4000 ? 'Preview the beginning' : 'Preview' }), el('pre', { textContent: head, tabIndex: 0 })));
  } else if (String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-') {
    // The type is forced to PDF, so the browser cannot treat these bytes as a web page.
    const open = button('Open PDF', () => {
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      savedOnly();
    });
    open.ariaLabel = 'Open PDF ' + item.name;
    box.append(el('div', { className: 'actions' }, open), el('p', { className: 'hint', textContent: 'Opens in your browser’s PDF viewer. Some phones download it instead.' }));
  } else {
    box.append(el('p', { className: 'hint', textContent: 'No preview for this type. Download it to open it.' }));
  }
  return box;
}
function showResult(d) {
  const texts = d.items.filter(i => i.kind === 'text');
  let n = 0;
  const heading = el('h2', { textContent: plural(d.items.length, 'item') + ' received', tabIndex: -1 });
  const zipAll = () => { saveBlob(makeZip(d.items.map(i => i.kind === 'text'
    ? { name: `text-${texts.indexOf(i) + 1}.txt`, bytes: new TextEncoder().encode(i.text) }
    : { name: i.name, bytes: decode(i.data) })), 'claimcode.zip'); unsaved = false; };
  $('#result').replaceChildren(
    el('div', { className: 'result-head' }, heading,
      el('p', { textContent: d.once || d.remaining === 0 ? `This was ${d.once ? 'a single-open share' : 'the last allowed opening'}. It is now deleted from the server, so save what you need before you leave.` : `Available until ${when(d.expires)} (${left(d.expires)}).${d.remaining ? ` It can be opened ${plural(d.remaining, 'more time')}.` : ''}` }),
      el('div', { className: 'actions' },
        texts.length > 1 && button('Copy all text', () => copy(texts.map(t => t.text).join('\n\n'), 'All text copied.')),
        d.items.length > 1 && button('Download all as ZIP', zipAll, 'primary'),
        button('Clear and open another', clearResult))),
    ...d.items.map(i => card(i, i.kind === 'text' ? ++n : 0)));
  $('#get').hidden = true;
  unsaved = d.once || d.remaining === 0;
  heading.focus();
}
$('#get').onsubmit = async e => {
  e.preventDefault();
  const go = $('#open'), error = $('#getError');
  if (go.disabled) return;
  const code = clean($('#code').value);
  error.textContent = '';
  if (code.length !== 10) { error.textContent = 'A code has 10 letters and numbers.'; $('#code').focus(); return; }
  go.disabled = true;
  go.textContent = 'Opening…';
  $('#codebox').classList.add('busy');
  try {
    // A share made before the six-character rule may have any password, so it is sent exactly as typed.
    let password = $('#pw').value;
    if (sixFor === code && password) {
      if (!PASSWORD.test(password)) { $('#pw').focus(); throw Error(BAD_TYPED); }
      password = password.toUpperCase();
    }
    const d = await retrieve({ code, password });
    history.replaceState(null, '', location.pathname);
    showResult(d);
  } catch (err) {
    if (err.password) {
      if (err.sixCharacters) sixFor = code;
      const first = $('#pwbox').hidden;
      $('#pwbox').hidden = false;
      error.textContent = first ? 'This share is protected. Enter the password.'
        : err.message === BAD_TYPED ? BAD_TYPED : 'That is not the correct password.';
      $('#pw').focus();
    } else error.textContent = err.message;
  }
  $('#codebox').classList.remove('busy');
  go.disabled = false;
  go.textContent = 'Open share';
};

/* ---------- Start ---------- */
function fromHash() {
  const code = clean(location.hash.startsWith('#') ? location.hash : '');
  if (code.length !== 10) return;
  if (unsaved) return say('Save or clear the open share before opening another.');
  if ($('#result').childElementCount) clearResult();
  show('receive');
  $('#code').value = format(code);
  $('#pwbox').hidden = true;
  $('#open').focus();
}
addEventListener('hashchange', fromHash);
// The information sections are only on the Send screen, so a link to one goes there first.
for (const link of document.querySelectorAll('a[href^="/#"]')) link.addEventListener('click', () => { if (location.pathname === '/') show('send'); });

const themeButton = $('#theme');
const paintTheme = () => themeButton.textContent = document.documentElement.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme';
themeButton.onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  store('theme', next);
  paintTheme();
};
paintTheme();
resetComposer();
renderHistory();
fromHash();
$('#items').classList.remove('booting');
$('#helpLink').onclick = () => openHelp();
for (const link of document.querySelectorAll('[data-open]')) link.addEventListener('click', e => {
  e.preventDefault();
  show(/** @type {HTMLElement} */ (link).dataset.open);
  $('#workspace').scrollIntoView();
});
addEventListener('DOMContentLoaded', () => renderRecent().catch(() => {}));
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
// Bring back the unsent draft, unless something was typed while it loaded.
addEventListener('DOMContentLoaded', async () => {
  const draft = await Library.draft.get().catch(() => null);
  if (draft?.items?.length && !draftItems().length) {
    $('#items').replaceChildren();
    files = [];
    for (const i of draft.items) addText(false, i.text, i.as === detectType(i.text) ? '' : i.as);
  }
  if (!await Library.ready()) $('#libraryNote').textContent = 'This browser is not allowing storage, so the library will be empty after you close the page.';
});
