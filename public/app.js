// Mailnest UI — vanilla JS, no build step.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ICONS = {
  mail: '<path d="M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z"/><path d="m3 7 9 6 9-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3"/>',
  plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  dl: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  clip: '<path d="m21 11-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8"/>',
  desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  tablet: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>',
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

// ---------- state ----------
const S = {
  cfg: null, inboxes: [], inboxId: localStorage.getItem('mn.inbox') || null,
  messages: [], total: 0, q: '', unread: false, selId: null, msg: null,
  tab: 'html', device: 'desktop', blockRemote: false, raw: null, live: false,
  theme: localStorage.getItem('mn.theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
};
document.documentElement.dataset.theme = S.theme;

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'X-Requested-With': 'mailnest', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401 && path !== '/api/login') { showLogin(); throw new Error('Unauthorized'); }
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
}

// ---------- utils ----------
const COLORS = ['#6d5efc', '#e0568a', '#1fa971', '#e8833a', '#2f9bd8', '#a855f7', '#d4a017', '#14a3a3'];
const colorOf = (s) => COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const nameOf = (a) => a?.name || a?.address || 'Unknown';
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
function ago(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 45) return 'now';
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 604800) return `${Math.round(s / 86400)}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
const fmtDate = (ts) => new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
const addr = (a) => (a.name ? `${esc(a.name)} &lt;${esc(a.address)}&gt;` : esc(a.address));
const chips = (l) => (l.length ? l.map((a) => `<span class="chip">${addr(a)}</span>`).join('') : '<span style="color:var(--faint)">—</span>');
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function toast(title, sub, onClick) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<b>${esc(title)}</b><small>${esc(sub || '')}</small>`;
  el.onclick = () => { onClick?.(); el.remove(); };
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 5000);
}
const copy = async (text, btn) => {
  try { await navigator.clipboard.writeText(text); } catch {
    const t = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  if (btn) { const o = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = o), 1200); }
};

// ---------- modal ----------
function modal(title, bodyHtml, footerHtml = '') {
  const m = $('#modal');
  m.hidden = false;
  m.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><header><h3>${esc(title)}</h3><button class="btn ghost icon" data-close aria-label="Close">✕</button></header><div class="m-body">${bodyHtml}</div>${footerHtml ? `<footer>${footerHtml}</footer>` : ''}</div>`;
  m.onclick = (e) => { if (e.target === m || e.target.closest('[data-close]')) closeModal(); };
  return m;
}
const closeModal = () => { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; };

// ---------- login ----------
function showLogin(err = '') {
  closeModal();
  $('#root').innerHTML = `<div class="login"><form class="login-card" id="login">
    <img class="logo-img" src="/logo.svg" alt="" width="56" height="56">
    <h1>Mailnest</h1><p>Sign in to see what your apps are sending.</p>
    <input class="input" type="password" name="password" placeholder="Admin password" autocomplete="current-password" autofocus required>
    <div class="err" id="login-err">${esc(err)}</div>
    <button class="btn primary">Sign in</button></form></div>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', body: { password: new FormData(e.target).get('password') } }); boot(); }
    catch (ex) { $('#login-err').textContent = ex.message; }
  };
}

// ---------- shell ----------
function shell() {
  $('#root').innerHTML = `<div class="app" id="app" data-view="list">
    <aside class="side">
      <div class="brand"><img class="logo-img" src="/logo.svg" alt="" width="32" height="32">Mailnest</div>
      <div class="side-title">Inboxes</div>
      <nav id="inboxes"></nav>
      <button class="btn new-inbox" data-act="new-inbox">${ic('plus')} New inbox</button>
      <div class="side-foot">
        <span class="live" id="live">offline</span><span class="grow"></span>
        <button class="btn ghost icon" data-act="theme" title="Toggle theme" id="theme-btn"></button>
        <button class="btn ghost icon" data-act="logout" title="Sign out">${ic('out')}</button>
      </div>
    </aside>
    <section class="list">
      <div class="list-head">
        <button class="btn ghost icon back" data-act="to-inboxes" aria-label="Inboxes">${ic('back')}</button>
        <h2 id="inbox-title"></h2>
        <button class="btn sm" data-act="integration" title="SMTP credentials & snippets">${ic('plug')} Integration</button>
        <button class="btn ghost icon sm" data-act="inbox-menu" title="Inbox settings">${ic('edit')}</button>
      </div>
      <div class="searchbar">
        <input class="input" id="q" type="search" placeholder="Search…   ( / )" autocomplete="off">
        <button class="btn" id="unread-btn" data-act="toggle-unread" aria-pressed="false" title="Unread only">Unread</button>
        <button class="btn icon" data-act="read-all" title="Mark all as read">${ic('check')}</button>
      </div>
      <div id="msgs"></div>
    </section>
    <main class="detail" id="detail"></main>
  </div>`;
  $('#q').oninput = debounce((e) => { S.q = e.target.value.trim(); loadMessages(); }, 200);
  $('#app').onclick = onClick;
  renderTheme();
}
const setView = (v) => { const a = $('#app'); if (a) a.dataset.view = v; };

function renderTheme() {
  document.documentElement.dataset.theme = S.theme;
  const b = $('#theme-btn'); if (b) b.innerHTML = ic(S.theme === 'dark' ? 'sun' : 'moon');
}

// ---------- rendering ----------
const curInbox = () => S.inboxes.find((i) => i.id === S.inboxId);

function renderInboxes() {
  $('#inboxes').innerHTML = S.inboxes.map((i) => `
    <button class="inbox ${i.id === S.inboxId ? 'active' : ''}" data-inbox="${esc(i.id)}">
      <span class="dot"></span><span class="name">${esc(i.name)}</span>
      ${i.unread ? `<span class="badge">${i.unread}</span>` : `<span class="count">${i.total || ''}</span>`}
    </button>`).join('');
  const inbox = curInbox();
  $('#inbox-title').textContent = inbox?.name || '';
  const total = S.inboxes.reduce((a, i) => a + i.unread, 0);
  document.title = total ? `(${total}) Mailnest` : 'Mailnest';
}

function renderList() {
  const el = $('#msgs');
  $('#unread-btn').setAttribute('aria-pressed', S.unread);
  if (!S.messages.length) {
    el.innerHTML = `<div class="empty"><div><div class="big">${S.q || S.unread ? '🔍' : '📭'}</div><h3>${S.q || S.unread ? 'No matches' : 'Nothing here yet'}</h3>
      <div>${S.q || S.unread ? 'Try a different search.' : 'Send an email via SMTP and it will appear instantly.'}</div></div></div>`;
    return;
  }
  el.innerHTML = S.messages.map((m) => `
    <button class="msg ${m.read ? '' : 'unread'} ${m.id === S.selId ? 'active' : ''}" data-msg="${esc(m.id)}">
      <span class="avatar" style="background:${colorOf(m.from.address)}">${esc(nameOf(m.from)[0].toUpperCase())}</span>
      <span class="msg-body">
        <span class="msg-top"><span class="msg-from">${esc(nameOf(m.from))}</span><span class="msg-time">${ago(m.created_at)}</span></span>
        <span class="msg-subj" style="display:block">${esc(m.subject)}</span>
        <span class="msg-prev" style="display:block">${esc(m.preview)}</span>
        <span class="pills">${m.has_html ? '<span class="pill">HTML</span>' : ''}${m.att_count ? `<span class="pill">📎 ${m.att_count}</span>` : ''}</span>
      </span>
    </button>`).join('') +
    (S.messages.length < S.total ? `<button class="btn more" data-act="more">Load more (${S.total - S.messages.length})</button>` : '');
}

const TABS = [['html', 'HTML'], ['text', 'Text'], ['raw', 'Raw'], ['headers', 'Headers'], ['check', 'Check'], ['att', 'Attachments']];

function renderDetail() {
  const el = $('#detail');
  const m = S.msg;
  if (!m) {
    el.innerHTML = `<div class="placeholder"><div><div class="big">🪺</div><h3>Select a message</h3>
      <p>Use <kbd>j</kbd> <kbd>k</kbd> to move, <kbd>d</kbd> to delete, <kbd>/</kbd> to search.</p></div></div>`;
    return;
  }
  el.innerHTML = `
    <div class="d-head">
      <div class="d-top">
        <button class="btn ghost icon back" data-act="to-list" aria-label="Back">${ic('back')}</button>
        <h1>${esc(m.subject)}</h1>
        <a class="btn sm" href="/api/messages/${esc(m.id)}/raw?download=1" title="Download .eml">${ic('dl')} .eml</a>
        <button class="btn sm danger" data-act="delete" title="Delete (d)">${ic('trash')}</button>
      </div>
      <dl class="d-meta">
        <dt>From</dt><dd>${chips([m.from])}</dd>
        <dt>To</dt><dd>${chips(m.to.length ? m.to : (m.envelope.to || []).map((a) => ({ name: '', address: a })))}</dd>
        ${m.cc.length ? `<dt>Cc</dt><dd>${chips(m.cc)}</dd>` : ''}
        <dt>Date</dt><dd>${esc(fmtDate(m.date ? Date.parse(m.date) : m.created_at))} · ${fmtSize(m.size)}</dd>
      </dl>
      <div class="tabs" role="tablist">${TABS.map(([k, l]) =>
        `<button class="tab ${S.tab === k ? 'active' : ''}" role="tab" data-tab="${k}">${l}${k === 'att' && m.attachments.length ? `<span class="badge">${m.attachments.length}</span>` : ''}</button>`).join('')}</div>
    </div>
    <div class="d-body" id="d-body"></div>`;
  renderTab();
}

function renderTab() {
  const m = S.msg, el = $('#d-body');
  document.querySelectorAll('#detail .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === S.tab));
  if (S.tab === 'html') {
    const w = { desktop: '100%', tablet: '768px', mobile: '375px' }[S.device];
    el.innerHTML = `<div class="preview-wrap"><div class="toolbar">
        ${['desktop', 'tablet', 'phone'].map((d) => `<button class="btn sm icon" data-device="${d === 'phone' ? 'mobile' : d}" aria-pressed="${S.device === (d === 'phone' ? 'mobile' : d)}" title="${d}">${ic(d)}</button>`).join('')}
        <span class="sp"></span>
        <button class="btn sm" data-act="toggle-remote" aria-pressed="${S.blockRemote}" title="Block remote images (tracking pixels)">Block remote images</button>
        <a class="btn sm" target="_blank" href="/api/messages/${esc(m.id)}/html?remote=${S.blockRemote ? 0 : 1}">${ic('ext')} Open</a>
      </div>
      <div class="stage"><iframe class="frame" style="width:${w}" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="Email preview" src="/api/messages/${esc(m.id)}/html?remote=${S.blockRemote ? 0 : 1}"></iframe></div></div>`;
  } else if (S.tab === 'text') {
    el.innerHTML = `<div class="pad"><pre class="code">${m.text ? esc(m.text) : '<span style="color:var(--faint)">This message has no plain-text part. Many spam filters penalise HTML-only email.</span>'}</pre></div>`;
  } else if (S.tab === 'raw') {
    el.innerHTML = `<div class="pad"><pre class="code">${S.raw == null ? 'Loading…' : esc(S.raw)}</pre></div>`;
    if (S.raw == null) api(`/api/messages/${m.id}/raw`).then((t) => { S.raw = t; if (S.tab === 'raw') renderTab(); });
  } else if (S.tab === 'headers') {
    el.innerHTML = `<div class="pad"><div class="card"><h4>Headers</h4><table class="kv">${m.headers.map((h) => `<tr><td>${esc(h.key)}</td><td>${esc(h.value)}</td></tr>`).join('')}</table></div>
      <div class="card"><h4>SMTP envelope</h4><table class="kv">
      <tr><td>MAIL FROM</td><td>${esc(m.envelope.from || '—')}</td></tr><tr><td>RCPT TO</td><td>${esc((m.envelope.to || []).join(', ') || '—')}</td></tr>
      <tr><td>Client</td><td>${esc(m.envelope.remote || '—')}${m.envelope.via ? ' (' + esc(m.envelope.via) + ')' : ''}</td></tr></table></div></div>`;
  } else if (S.tab === 'check') {
    el.innerHTML = `<div class="pad">${checkHtml(m)}</div>`;
  } else if (S.tab === 'att') {
    el.innerHTML = `<div class="pad">${m.attachments.length ? `<div class="card">${m.attachments.map((a) => `
      <div class="row"><span>${ic('clip')}</span><div class="grow"><b>${esc(a.filename)}</b><div style="color:var(--muted);font-size:12px">${esc(a.contentType)} · ${fmtSize(a.size)}${a.inline ? ' · inline' : ''}${a.cid ? ' · cid:' + esc(a.cid) : ''}</div></div>
      <a class="btn sm" href="/api/messages/${esc(m.id)}/attachments/${a.index}">${ic('dl')} Download</a></div>`).join('')}</div>` : '<div class="empty"><div><div class="big">📎</div>No attachments.</div></div>'}</div>`;
  }
}

// Static analysis of the HTML part (DOMParser never executes scripts).
function checkHtml(m) {
  const issues = [];
  let links = [], imgs = [];
  if (m.html) {
    const doc = new DOMParser().parseFromString(m.html, 'text/html');
    links = [...doc.querySelectorAll('a')].map((a) => ({ href: a.getAttribute('href') || '', text: (a.textContent || '').trim().slice(0, 60) }));
    imgs = [...doc.querySelectorAll('img')].map((i) => ({ src: i.getAttribute('src') || '', alt: i.getAttribute('alt'), w: i.getAttribute('width'), h: i.getAttribute('height') }));
    if (!doc.querySelector('title')) issues.push(['warn', 'No <title> element']);
    if (doc.querySelector('script')) issues.push(['bad', '<script> tags are stripped by almost every mail client']);
    if (doc.querySelector('form')) issues.push(['warn', '<form> elements are unsupported in most clients']);
    if (doc.querySelector('link[rel=stylesheet]')) issues.push(['warn', 'External stylesheets are ignored by Gmail/Outlook — inline your CSS']);
  } else issues.push(['warn', 'No HTML part']);
  if (!m.text) issues.push(['warn', 'No plain-text alternative']);
  const kind = (s) => (s.startsWith('cid:') || s.startsWith('data:') ? 'embedded' : /^https:/i.test(s) ? 'https' : /^http:/i.test(s) ? 'http' : /^mailto:/i.test(s) ? 'mailto' : /^tel:/i.test(s) ? 'tel' : s.startsWith('#') ? 'anchor' : s ? 'relative' : 'empty');
  const missingAlt = imgs.filter((i) => i.alt == null).length;
  const insecure = links.filter((l) => kind(l.href) === 'http').length + imgs.filter((i) => kind(i.src) === 'http').length;
  const badLinks = links.filter((l) => ['empty', 'relative'].includes(kind(l.href))).length;
  const remote = imgs.filter((i) => /^https?:/i.test(i.src)).length;
  if (missingAlt) issues.push(['warn', `${missingAlt} image(s) without alt text`]);
  if (insecure) issues.push(['warn', `${insecure} insecure http:// URL(s)`]);
  if (badLinks) issues.push(['bad', `${badLinks} link(s) are empty or relative — they won't work in an inbox`]);
  if (m.size > 102400) issues.push(['warn', `Message is ${fmtSize(m.size)} — Gmail clips HTML above ~102 KB`]);
  const stat = (n, l, c = '') => `<div class="stat ${c}"><b>${n}</b><span>${l}</span></div>`;
  const tag = { https: 'ok', mailto: 'ok', tel: 'ok', embedded: 'ok', anchor: 'mute', http: 'warn', relative: 'bad', empty: 'bad' };
  return `<div class="stats">${stat(links.length, 'links')}${stat(imgs.length, 'images')}${stat(missingAlt, 'missing alt', missingAlt ? 'warn' : 'good')}${stat(remote, 'remote images', remote ? 'warn' : '')}${stat(fmtSize(m.size), 'size')}</div>
    <div class="card"><h4>Findings</h4>${issues.length ? issues.map(([t, s]) => `<div class="row"><span class="tag ${t}">${t === 'bad' ? 'FIX' : 'WARN'}</span><div class="grow">${esc(s)}</div></div>`).join('') : '<div class="row"><span class="tag ok">OK</span><div class="grow">No problems found.</div></div>'}</div>
    ${links.length ? `<div class="card"><h4>Links (${links.length})</h4>${links.map((l) => `<div class="row"><span class="tag ${tag[kind(l.href)]}">${kind(l.href)}</span><div class="grow">${esc(l.href || '(empty)')}<div style="color:var(--muted);font-size:12px">${esc(l.text)}</div></div></div>`).join('')}</div>` : ''}
    ${imgs.length ? `<div class="card"><h4>Images (${imgs.length})</h4>${imgs.map((i) => `<div class="row"><span class="tag ${tag[kind(i.src)] || 'mute'}">${kind(i.src)}</span><div class="grow">${esc(i.src.startsWith('data:') ? i.src.slice(0, 40) + '…' : i.src)}</div>${i.alt == null ? '<span class="tag warn">no alt</span>' : ''}</div>`).join('')}</div>` : ''}`;
}

// ---------- data ----------
async function loadInboxes() {
  S.inboxes = await api('/api/inboxes');
  if (!S.inboxes.find((i) => i.id === S.inboxId)) S.inboxId = S.inboxes[0]?.id;
  renderInboxes();
}

async function loadMessages(append = false) {
  if (!S.inboxId) return;
  const p = new URLSearchParams({ limit: 50, offset: append ? S.messages.length : 0 });
  if (S.q) p.set('q', S.q);
  if (S.unread) p.set('unread', '1');
  const r = await api(`/api/inboxes/${S.inboxId}/messages?${p}`);
  S.messages = append ? [...S.messages, ...r.messages] : r.messages;
  S.total = r.total;
  renderList();
}

async function selectInbox(id) {
  S.inboxId = id; S.selId = null; S.msg = null; S.q = ''; $('#q').value = '';
  localStorage.setItem('mn.inbox', id);
  renderInboxes(); renderDetail();
  await loadMessages();
  setView('list');
}

async function openMessage(id) {
  S.selId = id; S.raw = null;
  setView('message');
  const m = await api(`/api/messages/${id}`);
  if (S.selId !== id) return;
  S.msg = m;
  renderDetail(); renderList();
  const entry = S.messages.find((x) => x.id === id);
  if (entry && !entry.read) {
    entry.read = true;
    const inbox = curInbox(); if (inbox && inbox.unread) inbox.unread--;
    renderInboxes(); renderList();
    api(`/api/messages/${id}`, { method: 'PATCH', body: { read: true } }).catch(() => {});
  }
}

async function deleteCurrent() {
  if (!S.selId) return;
  const idx = S.messages.findIndex((m) => m.id === S.selId);
  const next = S.messages[idx + 1] || S.messages[idx - 1];
  await api(`/api/messages/${S.selId}`, { method: 'DELETE' });
  if (next) openMessage(next.id); else { S.selId = null; S.msg = null; renderDetail(); setView('list'); }
}

// ---------- live events ----------
function connect() {
  const es = new EventSource('/api/events');
  const live = (on) => { S.live = on; const l = $('#live'); if (l) { l.classList.toggle('on', on); l.textContent = on ? 'live' : 'offline'; } };
  es.onopen = () => { live(true); loadInboxes().then(() => loadMessages()).catch(() => {}); };
  es.onerror = () => live(false);
  es.onmessage = async (e) => {
    const ev = JSON.parse(e.data);
    if (ev.type === 'message.new') {
      const inbox = S.inboxes.find((i) => i.id === ev.inbox_id);
      if (inbox) { inbox.unread++; inbox.total++; }
      if (ev.inbox_id === S.inboxId && !S.q && !S.unread) { S.messages.unshift(ev.message); S.total++; renderList(); }
      renderInboxes();
      toast(nameOf(ev.message.from), ev.message.subject, () => { selectInbox(ev.inbox_id).then(() => openMessage(ev.message.id)); });
    } else if (ev.type === 'message.deleted' && ev.inbox_id === S.inboxId) {
      S.messages = S.messages.filter((m) => m.id !== ev.id); S.total--; renderList(); loadInboxes();
    } else if (['inbox.changed', 'inbox.updated'].includes(ev.type)) {
      await loadInboxes(); if (!ev.inbox_id || ev.inbox_id === S.inboxId) loadMessages();
    }
  };
}

// ---------- integration modal ----------
function snippets(i) {
  const { smtpHost: h, smtpPort: p, origin } = S.cfg;
  return {
    'Nodemailer': `import nodemailer from 'nodemailer';\n\nconst transport = nodemailer.createTransport({\n  host: '${h}',\n  port: ${p},\n  secure: false,\n  auth: { user: '${i.smtp_user}', pass: '${i.smtp_pass}' },\n});`,
    'Laravel': `MAIL_MAILER=smtp\nMAIL_HOST=${h}\nMAIL_PORT=${p}\nMAIL_USERNAME=${i.smtp_user}\nMAIL_PASSWORD=${i.smtp_pass}\nMAIL_ENCRYPTION=null`,
    'Django': `EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'\nEMAIL_HOST = '${h}'\nEMAIL_PORT = ${p}\nEMAIL_HOST_USER = '${i.smtp_user}'\nEMAIL_HOST_PASSWORD = '${i.smtp_pass}'\nEMAIL_USE_TLS = False`,
    'Python': `import smtplib\nfrom email.message import EmailMessage\n\nmsg = EmailMessage()\nmsg['From'], msg['To'], msg['Subject'] = 'app@example.com', 'user@example.com', 'Hello'\nmsg.set_content('It works!')\n\nwith smtplib.SMTP('${h}', ${p}) as s:\n    s.login('${i.smtp_user}', '${i.smtp_pass}')\n    s.send_message(msg)`,
    'HTTP (no SMTP port)': `curl -X POST ${origin}/api/inboxes/${i.id}/ingest \\\n  -H "Authorization: Bearer ${i.api_token}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"from":"app@example.com","to":"user@example.com","subject":"Hello","html":"<h1>It works</h1>","text":"It works"}'\n\n# or send a raw .eml:\ncurl -X POST ${origin}/api/inboxes/${i.id}/ingest \\\n  -H "Authorization: Bearer ${i.api_token}" \\\n  -H "Content-Type: message/rfc822" --data-binary @mail.eml`,
  };
}

function integration() {
  const i = curInbox(); if (!i) return;
  const sn = snippets(i);
  const keys = Object.keys(sn);
  const row = (l, v) => `<div class="cred"><label>${l}</label><code>${esc(v)}</code><button class="btn sm" data-copy="${esc(v)}">Copy</button></div>`;
  const m = modal(`Integration · ${i.name}`, `
    ${row('Host', S.cfg.smtpHost)}${row('Port', String(S.cfg.smtpPort))}${row('Username', i.smtp_user)}${row('Password', i.smtp_pass)}${row('API token', i.api_token)}
    <p class="hint">No TLS, auth PLAIN/LOGIN. Mail is only captured — it is never delivered to real recipients.</p>
    <div class="tabs" id="sn-tabs" style="margin-top:14px">${keys.map((k, n) => `<button class="tab ${n ? '' : 'active'}" data-sn="${esc(k)}">${esc(k)}</button>`).join('')}</div>
    <div class="snip"><pre id="sn-code">${esc(sn[keys[0]])}</pre><button class="btn sm" id="sn-copy">Copy</button></div>`,
    `<button class="btn" data-close>Close</button>`);
  let cur = keys[0];
  m.addEventListener('click', (e) => {
    const t = e.target.closest('[data-sn]');
    if (t) { cur = t.dataset.sn; $('#sn-code').textContent = sn[cur]; m.querySelectorAll('[data-sn]').forEach((b) => b.classList.toggle('active', b === t)); }
    const c = e.target.closest('[data-copy]'); if (c) copy(c.dataset.copy, c);
    if (e.target.id === 'sn-copy') copy(sn[cur], e.target);
  });
}

function inboxMenu() {
  const i = curInbox(); if (!i) return;
  const m = modal(`Inbox settings`, `
    <label style="display:block;margin-bottom:6px;color:var(--muted)">Name</label>
    <div style="display:flex;gap:8px"><input class="input" id="rename" value="${esc(i.name)}" maxlength="60"><button class="btn primary" data-do="rename">Save</button></div>
    <hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn" data-do="rotate">${ic('key')} Rotate credentials</button>
      <button class="btn danger" data-do="purge">${ic('trash')} Delete all messages</button>
      <button class="btn danger" data-do="delete">${ic('trash')} Delete inbox</button></div>
    <p class="hint">Keeps the newest ${S.cfg.maxPerInbox} messages per inbox${S.cfg.retentionDays ? ` and removes anything older than ${S.cfg.retentionDays} days` : ''}.</p>`);
  m.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-do]')?.dataset.do; if (!a) return;
    try {
      if (a === 'rename') await api(`/api/inboxes/${i.id}`, { method: 'PATCH', body: { name: $('#rename').value } });
      else if (a === 'rotate') { if (!confirm('Old SMTP credentials and API token will stop working. Continue?')) return; await api(`/api/inboxes/${i.id}/rotate`, { method: 'POST' }); }
      else if (a === 'purge') { if (!confirm('Delete every message in this inbox?')) return; await api(`/api/inboxes/${i.id}/purge`, { method: 'POST' }); }
      else if (a === 'delete') { if (!confirm(`Delete inbox "${i.name}" and all its messages?`)) return; await api(`/api/inboxes/${i.id}`, { method: 'DELETE' }); S.inboxId = null; }
      closeModal(); await loadInboxes(); await selectInbox(S.inboxId);
    } catch (ex) { toast('Error', ex.message); }
  });
}

function newInbox() {
  const m = modal('New inbox', `<input class="input" id="ni-name" placeholder="e.g. Staging, Checkout service…" maxlength="60" autofocus>`,
    `<button class="btn" data-close>Cancel</button><button class="btn primary" id="ni-ok">Create</button>`);
  const go = async () => {
    const inbox = await api('/api/inboxes', { method: 'POST', body: { name: $('#ni-name').value } });
    closeModal(); await loadInboxes(); await selectInbox(inbox.id); integration();
  };
  $('#ni-ok').onclick = go;
  $('#ni-name').onkeydown = (e) => e.key === 'Enter' && go();
  setTimeout(() => $('#ni-name')?.focus(), 30);
}

// ---------- events ----------
async function onClick(e) {
  const t = e.target.closest('button, a, [data-msg]');
  if (!t) return;
  try {
    if (t.dataset.inbox) return selectInbox(t.dataset.inbox);
    if (t.dataset.msg) return openMessage(t.dataset.msg);
    if (t.dataset.tab) { S.tab = t.dataset.tab; return renderTab(); }
    if (t.dataset.device) { S.device = t.dataset.device; return renderTab(); }
    switch (t.dataset.act) {
      case 'new-inbox': return newInbox();
      case 'integration': return integration();
      case 'inbox-menu': return inboxMenu();
      case 'theme': S.theme = S.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('mn.theme', S.theme); return renderTheme();
      case 'logout': await api('/api/logout', { method: 'POST' }); return showLogin();
      case 'toggle-unread': S.unread = !S.unread; return loadMessages();
      case 'read-all': await api(`/api/inboxes/${S.inboxId}/read-all`, { method: 'POST' }); return;
      case 'more': return loadMessages(true);
      case 'delete': return deleteCurrent();
      case 'toggle-remote': S.blockRemote = !S.blockRemote; return renderTab();
      case 'to-list': return setView('list');
      case 'to-inboxes': return setView('inboxes');
    }
  } catch (ex) { if (ex.message !== 'Unauthorized') toast('Error', ex.message); }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('#modal').hidden) closeModal(); else if (document.activeElement?.id === 'q') document.activeElement.blur(); return; }
  if (!$('#app') || !$('#modal').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches('input, textarea')) return;
  const idx = S.messages.findIndex((m) => m.id === S.selId);
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); }
  else if (e.key === 'j' && S.messages[idx + 1]) openMessage(S.messages[idx + 1].id);
  else if (e.key === 'k' && idx > 0) openMessage(S.messages[idx - 1].id);
  else if (e.key === 'd' || e.key === 'Delete') deleteCurrent().catch(() => {});
});
setInterval(() => { if ($('#msgs') && S.messages.length) renderList(); }, 60_000);

// ---------- boot ----------
async function boot() {
  try {
    await api('/api/me');
    S.cfg = await api('/api/config');
  } catch { return showLogin(); }
  shell();
  await loadInboxes();
  await loadMessages();
  renderDetail();
  connect();
}
boot();
