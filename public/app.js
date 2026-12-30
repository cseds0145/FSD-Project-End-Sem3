import { createScene3D } from './scene3d.js';

const API = '/api/tasks';
const $ = (id) => document.getElementById(id);
const LABEL = { pending: 'Pending', 'in-progress': 'In progress', completed: 'Completed' };
const NEXT_STATUS = {
  pending: { next: 'in-progress', label: 'Start' },
  'in-progress': { next: 'completed', label: 'Mark complete' },
  completed: { next: 'pending', label: 'Reopen' },
};

const state = {
  viewTab: 'tasks',
  filter: '',
  priority: '',
  category: '',
  search: '',
  sort: 'newest',
  viewMode: 'list',
  page: 1,
  pages: 1,
  limit: 20,
  tasks: [],
  all: [],
  selected: new Set(),
};

let lastDetail = null;
let editingId = null;
let deletingTask = null;
let scene3d = null;
let charts = {};

/* ---------- helpers ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function store(key, val) {
  try {
    if (val === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, val);
  } catch (_) { return null; }
}
const pad = (n) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fmtDateTime = (d) => new Date(d).toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function daysLeft(due) {
  const [y, m, d] = todayStr().split('-').map(Number);
  return Math.round((Date.parse(String(due).slice(0, 10)) - Date.UTC(y, m - 1, d)) / 86400000);
}

function toast(msg, kind = 'ok', actionLabel, onAction) {
  const t = el('div', `toast ${kind}`);
  t.appendChild(el('span', null, msg));
  const dismiss = () => {
    t.classList.add('leaving');
    setTimeout(() => t.remove(), 220);
  };
  if (actionLabel && onAction) {
    const b = el('button', null, actionLabel);
    b.type = 'button';
    b.onclick = () => { onAction(); dismiss(); };
    t.appendChild(b);
  }
  $('toasts').appendChild(t);
  setTimeout(dismiss, actionLabel ? 5500 : 3200);
}

/* ---------- Motion: scroll progress, reveal observer, count-up, click ripple ---------- */
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let revealObserver = null;

function observeReveals(root = document) {
  const targets = root.querySelectorAll('.reveal');
  if (reducedMotion || !('IntersectionObserver' in window)) {
    targets.forEach((node) => node.classList.add('in-view'));
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });
  }
  targets.forEach((node, idx) => {
    node.style.transitionDelay = `${Math.min(idx, 10) * 35}ms`;
    revealObserver.observe(node);
  });
}

function animateNumber(node, target, suffix = '') {
  if (!node) return;
  const end = Number(target) || 0;
  if (reducedMotion) {
    node.textContent = `${end}${suffix}`;
    return;
  }
  const start = parseInt(node.textContent, 10) || 0;
  if (start === end) {
    node.textContent = `${end}${suffix}`;
    return;
  }
  const duration = 360;
  const t0 = performance.now();
  function tick(now) {
    const p = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    node.textContent = `${Math.round(start + (end - start) * eased)}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function initScrollEffects() {
  const bar = $('scrollProgress');
  const topBtn = $('scrollTopBtn');
  const onScroll = () => {
    const doc = document.documentElement;
    const max = Math.max(1, doc.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / max));
    if (bar) bar.style.transform = `scaleX(${ratio})`;
    if (topBtn) {
      const show = window.scrollY > 240;
      topBtn.hidden = !show && !topBtn.classList.contains('visible');
      topBtn.classList.toggle('visible', show);
    }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  if (topBtn) {
    topBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    });
  }
  onScroll();

  // Tactile click ripple on buttons, stat tiles, nav tabs, and view toggles
  if (!reducedMotion) {
    document.addEventListener('pointerdown', (e) => {
      const target = e.target.closest('.btn, .fig:not(.meter), .nav-btn, .seg button');
      if (!target || target.disabled) return;
      const rect = target.getBoundingClientRect();
      const rip = document.createElement('span');
      rip.className = 'click-ripple';
      rip.style.left = `${e.clientX - rect.left}px`;
      rip.style.top = `${e.clientY - rect.top}px`;
      target.appendChild(rip);
      setTimeout(() => rip.remove(), 460);
    });
  }
}

/* ---------- API layer ---------- */
function getToken() { return store('atd-token') || ''; }

async function request(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = Object.assign({}, options.headers || {});
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const t0 = performance.now();
  let res, body = null;
  try {
    res = await fetch(url, { ...options, headers });
  } catch (e) {
    logConsole(method, url, 0, { error: 'Network error – is the server running?' });
    throw new Error('Cannot reach the API. Is the server running?');
  }
  try { body = await res.json(); } catch (_) {}
  logConsole(method, url, res.status, body, Math.round(performance.now() - t0));

  if (res.status === 401 && url !== '/') {
    try { localStorage.removeItem('atd-token'); localStorage.removeItem('atd-user'); } catch (_) {}
    window.location.href = '/login';
    throw new Error('Please log in');
  }

  if (!res.ok) {
    const err = new Error((body && body.error) || `Request failed (${res.status})`);
    err.details = body && body.details;
    throw err;
  }
  return body;
}

function logConsole(method, url, status, body, ms) {
  const m = $('cMethod'); m.textContent = method; m.className = 'm ' + method;
  $('cUrl').textContent = url;
  const s = $('cStatus'); s.textContent = status ? `${status} · ${ms} ms` : 'failed'; s.className = 's ' + (status >= 200 && status < 300 ? 'ok' : 'bad');
  $('cBody').textContent = JSON.stringify(body, null, 2);
}

function showError(box, err) {
  box.replaceChildren(el('div', null, err.message));
  if (err.details && err.details.length) {
    const ul = el('ul'); err.details.forEach((d) => ul.appendChild(el('li', null, d))); box.appendChild(ul);
  }
  box.hidden = false;
}

async function checkApi() {
  const s = $('apiState');
  try { await fetch('/'); s.className = 'api-state ok'; s.lastElementChild.textContent = 'API connected'; }
  catch (_) { s.className = 'api-state bad'; s.lastElementChild.textContent = 'API offline'; }
}

/* ---------- Theme & Sliding Nav Indicator ---------- */
function applyTheme(dark) {
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  const sun = $('themeIconSun');
  const moon = $('themeIconMoon');
  const txt = $('themeTxt');
  if (sun && moon && txt) {
    sun.hidden = !dark;
    moon.hidden = dark;
    txt.textContent = dark ? 'Light' : 'Dark';
  }
  store('atd-theme', dark ? 'dark' : 'light');
  if (scene3d) scene3d.setTheme(dark);
  if (state.viewTab === 'dashboard') loadDashboard();
}

function initTheme() {
  const saved = store('atd-theme');
  applyTheme(saved === 'dark');
  const btn = $('themeBtn');
  if (btn) {
    btn.addEventListener('click', () => {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      applyTheme(!isDark);
    });
  }
}

function moveNavIndicator(activeBtn) {
  const ind = $('navIndicator');
  const nav = $('mainNav');
  if (!ind || !nav || !activeBtn) return;
  const navRect = nav.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  ind.style.width = `${btnRect.width}px`;
  ind.style.transform = `translateX(${btnRect.left - navRect.left + nav.scrollLeft}px)`;
}

/* ---------- Navigation between main views ---------- */
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const v = btn.dataset.view;
    state.viewTab = v;
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
    moveNavIndicator(btn);
    document.querySelectorAll('.view-section').forEach((s) => { s.hidden = s.id !== `view-${v}`; });
    if (v !== 'tasks' && scene3d) scene3d.hide();
    else if (v === 'tasks' && state.viewMode === '3d' && scene3d) scene3d.show();
    if (v === 'habits') renderHabits();
    if (v === 'timeline') renderTimeline();
    if (v === 'dashboard') loadDashboard();
  });
});
window.addEventListener('resize', () => {
  const activeBtn = document.querySelector('.nav-btn.active');
  if (activeBtn) moveNavIndicator(activeBtn);
}, { passive: true });

/* ---------- Rendering Tasks ---------- */
function highlight(text, q) {
  const frag = document.createDocumentFragment();
  if (!q) { frag.append(text); return frag; }
  const lower = text.toLowerCase(); const ql = q.toLowerCase(); let i = 0, at;
  while ((at = lower.indexOf(ql, i)) !== -1) {
    frag.append(text.slice(i, at)); frag.appendChild(el('mark', null, text.slice(at, at + q.length))); i = at + q.length;
  }
  frag.append(text.slice(i)); return frag;
}

function renderStats() {
  const a = state.all, n = (s) => a.filter((t) => t.status === s).length;
  const total = a.length, pending = n('pending'), prog = n('in-progress'), done = n('completed');
  animateNumber($('sTotal'), total);
  animateNumber($('sPending'), pending);
  animateNumber($('sProgress'), prog);
  animateNumber($('sDone'), done);
  $('cAll').textContent = total;
  $('cPending').textContent = pending;
  $('cProgress').textContent = prog;
  $('cDone').textContent = done;
  const pct = total ? Math.round((done / total) * 100) : 0;
  animateNumber($('pct'), pct, '%');
  $('bar').style.width = pct + '%';

  // Overdue & Due today strips
  const overdue = a.filter((t) => t.dueDate && t.status !== 'completed' && daysLeft(t.dueDate) < 0);
  const dueToday = a.filter((t) => t.dueDate && t.status !== 'completed' && daysLeft(t.dueDate) === 0);
  $('overdueBox').hidden = overdue.length === 0;
  $('dueTodayBox').hidden = dueToday.length === 0;
  $('urgentStrips').hidden = overdue.length === 0 && dueToday.length === 0;

  $('overdueList').replaceChildren(...overdue.slice(0, 5).map((t) => {
    const li = el('li', null, `${t.title} (${-daysLeft(t.dueDate)}d overdue)`);
    li.onclick = () => openDetail(t._id);
    return li;
  }));
  $('dueTodayList').replaceChildren(...dueToday.slice(0, 5).map((t) => {
    const li = el('li', null, t.title);
    li.onclick = () => openDetail(t._id);
    return li;
  }));
}

function updateBulkBar() {
  const n = state.selected.size;
  $('bulkBar').hidden = n === 0;
  $('bulkCount').textContent = `${n} selected`;
}

function svgIcon(pathD) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', pathD);
  svg.appendChild(p);
  return svg;
}

function taskCard(t) {
  const li = el('li', `task reveal s-${t.status}`);
  li.tabIndex = 0;

  const chk = el('input', 'task-check');
  chk.type = 'checkbox';
  chk.checked = state.selected.has(t._id);
  chk.setAttribute('aria-label', `Select ${t.title}`);
  chk.addEventListener('click', (e) => e.stopPropagation());
  chk.addEventListener('change', () => {
    if (chk.checked) state.selected.add(t._id);
    else state.selected.delete(t._id);
    updateBulkBar();
  });

  const main = el('div', 'task-main');
  const top = el('div', 'task-top');
  const h = el('h3'); h.appendChild(highlight(t.title, state.search.trim()));
  top.append(h, el('span', `badge ${t.status}`, LABEL[t.status] || t.status));
  main.appendChild(top);
  if (t.description) {
    const p = el('p'); p.appendChild(highlight(t.description, state.search.trim())); main.appendChild(p);
  }

  const meta = el('div', 'meta');
  if (t.type === 'avoid') meta.appendChild(el('span', 'pill', `Avoid · ${(t.streak && t.streak.current) || 0}d streak`));
  meta.appendChild(el('span', `pill ${t.priority === 'high' ? 'high' : ''}`, t.priority || 'medium'));
  if (t.category) meta.appendChild(el('span', 'pill', t.category));
  if (t.tags && t.tags.length) {
    t.tags.forEach((tag) => {
      const chip = el('button', 'pill tag-chip', `#${tag}`);
      chip.type = 'button';
      chip.title = `Filter by "${tag}"`;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        $('search').value = tag;
        state.search = tag;
        state.page = 1;
        loadTasks();
      });
      meta.appendChild(chip);
    });
  }
  if (t.dueDate) {
    const d = daysLeft(t.dueDate);
    if (t.status !== 'completed' && d < 0) meta.appendChild(el('span', 'chip overdue', `Overdue by ${-d}d`));
    else if (t.status !== 'completed' && d <= 2) meta.appendChild(el('span', 'chip soon', d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : 'Due in 2d'));
    meta.appendChild(el('span', null, 'Due ' + fmtDate(t.dueDate)));
  }
  main.appendChild(meta);

  if (t.subtasks && t.subtasks.length) {
    const doneCount = t.subtasks.filter((s) => s.done).length;
    const pct = Math.round((doneCount / t.subtasks.length) * 100);
    const prog = el('div', 'sub-prog');
    const barWrap = el('span', 'sub-bar');
    const fill = el('i');
    fill.style.width = `${pct}%`;
    barWrap.appendChild(fill);
    prog.append(barWrap, el('span', null, `${doneCount}/${t.subtasks.length} subtasks`));
    main.appendChild(prog);
  }

  const actions = el('div', 'task-actions');
  const editBtn = el('button', 'sec');
  editBtn.type = 'button';
  editBtn.append(svgIcon('M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z'), el('span', null, 'Edit'));
  editBtn.addEventListener('click', (e) => { e.stopPropagation(); openEdit(t); });

  const delBtn = el('button', 'del sec');
  delBtn.type = 'button';
  delBtn.append(svgIcon('M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14'), el('span', null, 'Delete'));
  delBtn.addEventListener('click', (e) => { e.stopPropagation(); openDelete(t); });

  actions.append(editBtn, delBtn);
  if (t.type !== 'avoid') {
    const nextInfo = NEXT_STATUS[t.status] || NEXT_STATUS.pending;
    const statusBtn = el('button');
    statusBtn.type = 'button';
    statusBtn.append(svgIcon('M5 12h14M13 6l6 6-6 6'), el('span', null, nextInfo.label));
    statusBtn.addEventListener('click', (e) => { e.stopPropagation(); changeStatus(t, nextInfo.next, statusBtn); });
    actions.appendChild(statusBtn);
  }
  main.appendChild(actions);

  li.append(chk, main);
  const open = () => openDetail(t._id);
  li.addEventListener('click', open);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === li) open(); });
  return li;
}

function renderBoard() {
  const board = $('kanbanBoard');
  const cols = {
    pending: $('col-pending'),
    'in-progress': $('col-in-progress'),
    completed: $('col-completed'),
  };
  Object.values(cols).forEach((c) => c.replaceChildren());

  const list = state.all.filter((t) => t.type !== 'avoid');
  const counts = { pending: 0, 'in-progress': 0, completed: 0 };

  list.forEach((t) => {
    const col = cols[t.status] || cols.pending;
    counts[t.status] = (counts[t.status] || 0) + 1;
    const card = el('div', 'kanban-card');
    card.draggable = true;
    card.dataset.id = t._id;
    card.appendChild(el('h4', null, t.title));
    const meta = el('div', 'meta');
    meta.append(el('span', `pill ${t.priority === 'high' ? 'high' : ''}`, t.priority || 'medium'), el('span', 'pill', t.category || 'General'));
    card.appendChild(meta);
    card.addEventListener('click', () => openDetail(t._id));
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', t._id);
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    col.appendChild(card);
  });

  $('kPending').textContent = counts.pending;
  $('kProgress').textContent = counts['in-progress'];
  $('kDone').textContent = counts.completed;

  if (!board.dataset.bound) {
    board.dataset.bound = '1';
    board.querySelectorAll('.kanban-col').forEach((colEl) => {
      colEl.addEventListener('dragover', (e) => { e.preventDefault(); colEl.classList.add('drag-over'); });
      colEl.addEventListener('dragleave', () => colEl.classList.remove('drag-over'));
      colEl.addEventListener('drop', async (e) => {
        e.preventDefault();
        colEl.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/plain');
        const targetStatus = colEl.dataset.status;
        if (!id || !targetStatus) return;
        await request(`${API}/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: targetStatus }),
        });
        toast(`Moved to ${LABEL[targetStatus].toLowerCase()}`);
        await loadTasks();
      });
    });
  }
}

function renderList() {
  const ul = $('taskList');
  const board = $('kanbanBoard');
  if (state.viewMode === '3d') {
    ul.hidden = true;
    board.hidden = true;
    $('empty').hidden = true;
    $('pager').hidden = true;
    if (scene3d && scene3d.supported) scene3d.update(state.all);
    return;
  }

  if (state.viewMode === 'board') {
    ul.hidden = true;
    $('empty').hidden = true;
    $('pager').hidden = true;
    board.hidden = false;
    renderBoard();
    return;
  }

  board.hidden = true;
  ul.hidden = false;
  ul.className = 'tasks' + (state.viewMode === 'grid' ? ' grid-view' : '');
  ul.replaceChildren(...state.tasks.map(taskCard));
  observeReveals(ul);
  const empty = state.tasks.length === 0;
  $('empty').hidden = !empty;
  if (empty) {
    const hasFilter = state.search || state.filter || state.priority || state.category;
    $('emptyMsg').textContent = state.search ? `Nothing matches “${state.search}”.` : 'No tasks found.';
    $('emptyCta').textContent = hasFilter ? 'Clear filters' : 'Add your first task';
  }

  $('pager').hidden = state.pages <= 1;
  $('pageInfo').textContent = `Page ${state.page} of ${state.pages}`;
  $('prevPage').disabled = state.page <= 1;
  $('nextPage').disabled = state.page >= state.pages;
}

function buildQueryUrl() {
  const p = new URLSearchParams();
  if (state.filter) p.set('status', state.filter);
  if (state.priority) p.set('priority', state.priority);
  if (state.category.trim()) p.set('category', state.category.trim());
  if (state.search.trim()) p.set('search', state.search.trim());
  if (state.sort) p.set('sort', state.sort);
  p.set('page', String(state.page));
  p.set('limit', String(state.limit));
  return `${API}?${p.toString()}`;
}

async function loadTasks(initial) {
  $('listError').hidden = true;
  const url = buildQueryUrl();
  $('listEndpoint').textContent = `GET ${url}`;
  if (initial) { $('taskList').replaceChildren(el('li', 'loading', 'Loading…')); $('empty').hidden = true; }

  try {
    const [filtered, allRes] = await Promise.all([
      request(url),
      request(`${API}?limit=200`),
    ]);
    state.tasks = filtered.data;
    state.pages = filtered.pages || 1;
    state.all = allRes.data;
    renderStats();
    renderList();
    if (state.viewTab === 'habits') renderHabits();
    if (state.viewTab === 'timeline') renderTimeline();
  } catch (err) {
    $('taskList').replaceChildren();
    showError($('listError'), err);
  }
}

/* ---------- Detail + Subtasks ---------- */
function renderSubtasks(t) {
  const ul = $('dSubtasks');
  ul.replaceChildren();
  (t.subtasks || []).forEach((s) => {
    const li = el('li', 'subtask-item');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!s.done;
    cb.onchange = async () => {
      const res = await request(`${API}/${t._id}/subtasks`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle', subtaskId: s._id }),
      });
      lastDetail = res.data;
      renderSubtasks(res.data);
      loadTasks();
    };
    const span = el('span', s.done ? 'done' : '', s.text);
    const rem = el('button', null, 'Remove');
    rem.type = 'button';
    rem.onclick = async () => {
      const res = await request(`${API}/${t._id}/subtasks`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove', subtaskId: s._id }),
      });
      lastDetail = res.data;
      renderSubtasks(res.data);
      loadTasks();
    };
    li.append(cb, span, rem);
    ul.appendChild(li);
  });
}

async function openDetail(id) {
  try {
    const { data: t } = await request(`${API}/${id}`);
    lastDetail = t;
    $('dTitle').textContent = t.title;
    const b = $('dBadge'); b.textContent = LABEL[t.status]; b.className = `badge ${t.status}`;
    $('dEndpoint').textContent = `GET /api/tasks/${t._id}`;
    const dl = $('dBody'); dl.replaceChildren();
    const rows = [
      ['Type', t.type || 'todo'],
      ['Priority', t.priority || 'medium'],
      ['Category', t.category || 'General'],
      ['Tags', (t.tags && t.tags.length) ? t.tags.join(', ') : '—'],
      ['Description', t.description || '—'],
      ['Due date', t.dueDate ? fmtDate(t.dueDate) : '—'],
      ['Created', t.createdAt ? fmtDateTime(t.createdAt) : '—'],
    ];
    if (t.completedAt) rows.push(['Completed', fmtDateTime(t.completedAt)]);
    rows.push(['ID', t._id]);
    rows.forEach(([k, v]) => dl.append(el('dt', null, k), el('dd', null, v)));
    renderSubtasks(t);
    $('detail').showModal();
  } catch (err) { toast(err.message, 'err'); }
}

$('subtaskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!lastDetail) return;
  const text = $('subtaskInput').value.trim();
  if (!text) return;
  try {
    const res = await request(`${API}/${lastDetail._id}/subtasks`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', text }),
    });
    $('subtaskInput').value = '';
    lastDetail = res.data;
    renderSubtasks(res.data);
    loadTasks();
  } catch (err) { toast(err.message, 'err'); }
});

async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch (_) { toast('Copy not available', 'err'); }
}
$('copyId').onclick = () => lastDetail && copy(lastDetail._id, 'ID copied');
$('copyJson').onclick = () => lastDetail && copy(JSON.stringify(lastDetail, null, 2), 'JSON copied');
$('dClose').onclick = () => $('detail').close();
$('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); });

/* ---------- Edit, Delete + Undo, Status ---------- */
function openEdit(t) {
  editingId = t._id;
  $('editError').hidden = true;
  $('editEndpoint').textContent = `PATCH /api/tasks/${t._id}`;
  $('editTitle').value = t.title || '';
  $('editDesc').value = t.description || '';
  $('editPriority').value = t.priority || 'medium';
  $('editCategory').value = t.category || 'General';
  $('editStatus').value = t.status || 'pending';
  $('editDue').value = t.dueDate ? String(t.dueDate).slice(0, 10) : '';
  $('editTags').value = (t.tags || []).join(', ');
  $('editDialog').showModal();
  $('editTitle').focus();
}
$('editCancel').onclick = () => $('editDialog').close();
$('editDialog').addEventListener('click', (e) => { if (e.target === $('editDialog')) $('editDialog').close(); });

$('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!editingId) return;
  const box = $('editError'); box.hidden = true;
  const body = {
    title: $('editTitle').value,
    description: $('editDesc').value,
    priority: $('editPriority').value,
    category: $('editCategory').value || 'General',
    status: $('editStatus').value,
    dueDate: $('editDue').value || null,
    tags: $('editTags').value.split(',').map((s) => s.trim()).filter(Boolean),
  };
  const btn = $('editSave'); btn.disabled = true; btn.textContent = 'Saving…';
  try {
    const { data } = await request(`${API}/${editingId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    $('editDialog').close();
    toast(`Updated “${data.title}”`);
    await loadTasks();
  } catch (err) { showError(box, err); }
  finally { btn.disabled = false; btn.textContent = 'Save changes'; }
});

function openDelete(t) {
  deletingTask = t;
  $('deleteEndpoint').textContent = `DELETE /api/tasks/${t._id}`;
  $('deleteMsg').textContent = `Delete “${t.title}”? You can undo from the toast.`;
  $('deleteDialog').showModal();
}
$('deleteCancel').onclick = () => $('deleteDialog').close();
$('deleteDialog').addEventListener('click', (e) => { if (e.target === $('deleteDialog')) $('deleteDialog').close(); });

$('deleteConfirm').addEventListener('click', async () => {
  if (!deletingTask) return;
  const target = deletingTask;
  const btn = $('deleteConfirm'); btn.disabled = true; btn.textContent = 'Deleting…';
  try {
    await request(`${API}/${target._id}`, { method: 'DELETE' });
    $('deleteDialog').close();
    deletingTask = null;
    state.selected.delete(target._id);
    updateBulkBar();
    await loadTasks();
    toast(`Deleted “${target.title}”`, 'ok', 'Undo', async () => {
      await request(`${API}/${target._id}/restore`, { method: 'POST' });
      toast(`Restored “${target.title}”`);
      await loadTasks();
    });
  } catch (err) { toast(err.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = 'Delete'; }
});

async function changeStatus(t, nextStatus, btn) {
  if (btn) btn.disabled = true;
  try {
    await request(`${API}/${t._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    toast(`Marked “${t.title}” as ${LABEL[nextStatus].toLowerCase()}`);
    await loadTasks();
  } catch (err) {
    toast(err.message, 'err');
    if (btn) btn.disabled = false;
  }
}

/* ---------- Bulk Actions ---------- */
$('bulkClear').onclick = () => { state.selected.clear(); updateBulkBar(); renderList(); };
$('bulkComplete').onclick = async () => {
  await request(`${API}/bulk`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...state.selected], action: 'complete' }),
  });
  state.selected.clear(); updateBulkBar();
  toast('Completed selected tasks');
  await loadTasks();
};
$('bulkDelete').onclick = async () => {
  await request(`${API}/bulk`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...state.selected], action: 'delete' }),
  });
  state.selected.clear(); updateBulkBar();
  toast('Deleted selected tasks');
  await loadTasks();
};
$('bulkPriority').onchange = async (e) => {
  const val = e.target.value;
  if (!val) return;
  await request(`${API}/bulk`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [...state.selected], action: 'priority', value: val }),
  });
  e.target.value = '';
  state.selected.clear(); updateBulkBar();
  toast(`Set priority to ${val}`);
  await loadTasks();
};

/* ---------- Avoid Habits View ---------- */
function renderHabits() {
  const habits = state.all.filter((t) => t.type === 'avoid');
  const grid = $('habitsGrid');
  grid.replaceChildren();
  $('habitsEmpty').hidden = habits.length > 0;

  habits.forEach((h) => {
    const card = el('div', 'habit-card reveal');
    const top = el('div', 'habit-top');
    top.append(el('h3', null, h.title), el('span', 'pill', h.category || 'General'));
    card.appendChild(top);

    const st = h.streak || { current: 0, best: 0, history: [] };
    const num = el('div', 'habit-streak', String(st.current || 0));
    num.appendChild(el('span', null, `day streak · best ${st.best || 0}`));
    card.appendChild(num);

    // 14-day history strip
    const strip = el('div', 'habit-strip');
    const byDate = Object.fromEntries((st.history || []).map((x) => [x.date, x.result]));
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      const res = byDate[d];
      const dot = el('span', 'habit-dot' + (res ? ` ${res}` : ''));
      dot.title = `${d}: ${res || 'no check-in'}`;
      strip.appendChild(dot);
    }
    card.appendChild(strip);

    const btns = el('div', 'habit-actions');
    const resBtn = el('button', 'btn primary', 'Resisted');
    resBtn.type = 'button';
    resBtn.onclick = () => checkIn(h._id, 'resisted');

    const slipBtn = el('button', 'btn', 'Slipped');
    slipBtn.type = 'button';
    slipBtn.onclick = () => checkIn(h._id, 'slipped');

    btns.append(resBtn, slipBtn);
    card.appendChild(btns);
    grid.appendChild(card);
  });
  observeReveals(grid);
}

async function checkIn(id, result) {
  try {
    await request(`${API}/${id}/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ result }),
    });
    toast(result === 'resisted' ? 'Streak updated' : 'Check-in recorded');
    await loadTasks();
  } catch (err) { toast(err.message, 'err'); }
}

/* ---------- Timeline View ---------- */
function renderTimeline() {
  const done = state.all
    .filter((t) => t.status === 'completed')
    .sort((a, b) => new Date(b.completedAt || b.updatedAt) - new Date(a.completedAt || a.updatedAt));

  const weekAgo = Date.now() - 7 * 86400000;
  const weekCount = done.filter((t) => new Date(t.completedAt || t.updatedAt).getTime() >= weekAgo).length;
  $('weeklySummary').textContent = `You completed ${weekCount} thing${weekCount === 1 ? '' : 's'} this week.`;

  const list = $('timelineList');
  list.replaceChildren();
  $('timelineEmpty').hidden = done.length > 0;

  const groups = new Map();
  done.forEach((t) => {
    const key = String(t.completedAt || t.updatedAt || t.createdAt).slice(0, 10);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });

  groups.forEach((items, day) => {
    const box = el('div', 'timeline-day reveal');
    box.appendChild(el('h3', null, fmtDate(day)));
    const ul = el('ul', 'timeline-items');
    items.forEach((t) => {
      const li = el('li');
      li.append(el('span', null, t.title), el('span', 'pill', t.category || 'General'));
      ul.appendChild(li);
    });
    box.appendChild(ul);
    list.appendChild(box);
  });
  observeReveals(list);
}

/* ---------- Dashboard + Charts + Export ---------- */
async function loadDashboard() {
  try {
    const { data: s } = await request('/api/stats');
    animateNumber($('dTotal'), s.total);
    animateNumber($('dRate'), s.completionRate, '%');
    animateNumber($('dOverdue'), s.overdueCount);
    animateNumber($('dStreak'), s.bestStreak);
    animateNumber($('dCompleted'), s.completed);

    if (!window.Chart) return;
    Object.values(charts).forEach((c) => c.destroy());
    charts = {};

    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    const inkColor = dark ? '#F4F4F6' : '#17171A';
    const mutedColor = dark ? '#9E9EA8' : '#66666C';
    const gridColor = dark ? '#313139' : '#E7E7E7';

    charts.status = new window.Chart($('chartStatus'), {
      type: 'doughnut',
      data: {
        labels: ['Pending', 'In progress', 'Completed'],
        datasets: [{
          data: [s.byStatus.pending, s.byStatus['in-progress'], s.byStatus.completed],
          backgroundColor: [dark ? '#44444E' : '#D2D2D4', '#FF634A', inkColor],
          borderWidth: 0,
        }],
      },
      options: { plugins: { legend: { position: 'bottom', labels: { color: mutedColor } } } },
    });

    const last14 = s.completedLast30Days.slice(-14);
    charts.daily = new window.Chart($('chartDaily'), {
      type: 'bar',
      data: {
        labels: last14.map((d) => d.date.slice(5)),
        datasets: [{ label: 'Completed', data: last14.map((d) => d.count), backgroundColor: inkColor }],
      },
      options: {
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: mutedColor }, grid: { color: gridColor } },
          y: { beginAtZero: true, ticks: { stepSize: 1, color: mutedColor }, grid: { color: gridColor } },
        },
      },
    });

    const cats = Object.keys(s.byCategory);
    charts.cat = new window.Chart($('chartCategory'), {
      type: 'bar',
      data: {
        labels: cats,
        datasets: [{ label: 'Tasks', data: cats.map((k) => s.byCategory[k]), backgroundColor: mutedColor }],
      },
      options: {
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: mutedColor }, grid: { color: gridColor } },
          y: { beginAtZero: true, ticks: { stepSize: 1, color: mutedColor }, grid: { color: gridColor } },
        },
      },
    });
  } catch (err) { toast(err.message, 'err'); }
}

async function downloadExport(format) {
  try {
    const res = await fetch(`/api/export?format=${format}`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `anti-todo-tasks.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) { toast(err.message, 'err'); }
}
$('exportCsv').onclick = () => downloadExport('csv');
$('exportJson').onclick = () => downloadExport('json');

/* ---------- Add Task Form ---------- */
function updateCounters() {
  const t = $('title').value.trim();
  $('titleCount').textContent = `${$('title').value.length}/100`;
  $('descCount').textContent = `${$('description').value.length}/500`;
  const hint = $('titleHint');
  hint.textContent = t && t.length < 3 ? 'At least 3 characters' : '';
  hint.className = t && t.length < 3 ? 'bad' : '';
}
$('title').addEventListener('input', updateCounters);
$('description').addEventListener('input', updateCounters);

$('quick').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const d = new Date(); d.setDate(d.getDate() + Number(b.dataset.days));
  $('dueDate').value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
});

$('taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = $('formError'); box.hidden = true;
  const body = {
    title: $('title').value,
    description: $('description').value,
    type: $('type').value,
    priority: $('priority').value,
    status: $('status').value,
    category: $('category').value.trim() || 'General',
    tags: $('tags').value.split(',').map((s) => s.trim()).filter(Boolean),
  };
  if ($('dueDate').value) body.dueDate = $('dueDate').value;
  const btn = $('addBtn'); btn.disabled = true; btn.textContent = 'Adding…';
  try {
    const { data } = await request(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    e.target.reset(); updateCounters();
    toast(`Added “${data.title}”`);
    await loadTasks();
    $('title').focus();
  } catch (err) {
    showError(box, err); toast('Task not saved', 'err');
  } finally {
    btn.disabled = false; btn.textContent = 'Add task';
  }
});

/* ---------- Filters, Sort, Pagination, View (List / Grid / 3D) ---------- */
function setFilter(status) {
  state.filter = status; state.page = 1;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.status === status));
  loadTasks();
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('.tab'); if (b) setFilter(b.dataset.status); });
document.querySelectorAll('.fig[data-go]').forEach((s) => s.addEventListener('click', () => setFilter(s.dataset.go)));

let tmr;
$('search').addEventListener('input', (e) => {
  clearTimeout(tmr);
  tmr = setTimeout(() => { state.search = e.target.value; state.page = 1; loadTasks(); }, 180);
});
$('priorityFilter').addEventListener('change', (e) => { state.priority = e.target.value; state.page = 1; loadTasks(); });
$('categoryFilter').addEventListener('input', (e) => {
  clearTimeout(tmr);
  tmr = setTimeout(() => { state.category = e.target.value; state.page = 1; loadTasks(); }, 220);
});
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; store('atd-sort', state.sort); state.page = 1; loadTasks(); });
$('prevPage').onclick = () => { if (state.page > 1) { state.page -= 1; loadTasks(); } };
$('nextPage').onclick = () => { if (state.page < state.pages) { state.page += 1; loadTasks(); } };

function setViewMode(v) {
  if (v === '3d') {
    if (!scene3d) {
      scene3d = createScene3D($('scene3d'), $('sceneTooltip'), {
        onSelect: (t) => openDetail(t._id),
        onComplete: async (t) => {
          if (t.status === 'completed' || t.type === 'avoid') return;
          if (t.status === 'pending') {
            await request(`${API}/${t._id}/status`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'in-progress' }),
            });
          }
          await request(`${API}/${t._id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'completed' }),
          });
          toast(`Completed “${t.title}”`);
          await loadTasks();
        },
      });
    }
    if (!scene3d.supported) {
      toast('WebGL is unavailable in this browser — using List view', 'err');
      v = 'list';
    }
  }

  state.viewMode = v;
  store('atd-view', v);
  $('vList').classList.toggle('on', v === 'list');
  $('vGrid').classList.toggle('on', v === 'grid');
  $('vBoard').classList.toggle('on', v === 'board');
  $('v3d').classList.toggle('on', v === '3d');
  $('vList').setAttribute('aria-pressed', v === 'list');
  $('vGrid').setAttribute('aria-pressed', v === 'grid');
  $('vBoard').setAttribute('aria-pressed', v === 'board');
  $('v3d').setAttribute('aria-pressed', v === '3d');

  $('sceneWrap').hidden = v !== '3d';
  if (v === '3d' && scene3d && scene3d.supported) {
    scene3d.update(state.all);
    scene3d.show();
  } else if (scene3d) {
    scene3d.hide();
  }
  renderList();
}
$('vList').onclick = () => setViewMode('list');
$('vGrid').onclick = () => setViewMode('grid');
$('vBoard').onclick = () => setViewMode('board');
$('v3d').onclick = () => setViewMode('3d');

if ($('sceneReset')) $('sceneReset').onclick = () => scene3d && scene3d.resetCamera();
if ($('sceneOverdue')) {
  $('sceneOverdue').onclick = () => {
    if (scene3d && !scene3d.focusOverdue()) toast('No overdue tasks to focus');
  };
}
if ($('emptyCta')) {
  $('emptyCta').onclick = () => {
    if (state.search || state.filter || state.priority || state.category) {
      state.search = ''; state.filter = ''; state.priority = ''; state.category = ''; state.page = 1;
      $('search').value = ''; $('priorityFilter').value = ''; $('categoryFilter').value = '';
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.status === ''));
      loadTasks();
    } else {
      $('title').focus();
    }
  };
}

/* ---------- Console & Shortcuts ---------- */
function setConsole(on) { $('console').hidden = !on; $('consoleBtn').setAttribute('aria-pressed', on); store('atd-console', on ? '1' : '0'); }
$('consoleBtn').onclick = () => setConsole($('console').hidden);
$('consoleClose').onclick = () => setConsole(false);

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); $('title').focus(); }
  else if (e.key === '/') { e.preventDefault(); $('search').focus(); }
});

/* ---------- Init ---------- */
(function init() {
  if (!getToken()) {
    window.location.href = '/login';
    return;
  }
  try {
    const u = JSON.parse(store('atd-user') || '{}');
    if (u.username || u.email) {
      $('userLabel').textContent = u.username || u.email;
      $('userLabel').hidden = false;
    }
  } catch (_) {}
  $('authAction').onclick = () => {
    try { localStorage.removeItem('atd-token'); localStorage.removeItem('atd-user'); } catch (_) {}
    window.location.href = '/login';
  };

  const sort = store('atd-sort'); if (sort) { state.sort = sort; $('sort').value = sort; }
  const savedView = store('atd-view');
  if (savedView === 'grid' || savedView === 'board' || savedView === '3d') setViewMode(savedView);
  if (store('atd-console') === '1') setConsole(true);
  initTheme();
  initScrollEffects();
  moveNavIndicator(document.querySelector('.nav-btn.active'));
  updateCounters();
  checkApi();
  loadTasks(true);
})();
