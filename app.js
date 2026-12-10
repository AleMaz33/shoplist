'use strict';

// ---------- Model (mirrors the Swift app) ----------

const TYPES = [
  ['colazione', 'Colazione'], ['spuntinoMattutino', 'Spuntino mattutino'], ['pranzo', 'Pranzo'],
  ['merenda', 'Merenda'], ['cena', 'Cena'], ['spuntinoSerale', 'Spuntino serale'],
];
const TYPE_TITLE = Object.fromEntries(TYPES);
const UNITS = ['g', 'ml', 'pz'];
const KEY = 'shoplist.v1';

const empty = () => ({ meals: [], extras: [], checks: [], batches: [], collapsed: [] });
let state = load();
let tab = localStorage.getItem('shoplist.tab') || 'meals';

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved) return { ...empty(), ...saved };
  } catch {}
  return empty();
}
function commit() {
  localStorage.setItem(KEY, JSON.stringify(state));
  render();
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byName = (a, b) => a.name.localeCompare(b.name, 'it', { sensitivity: 'base' });

/** Accepts "1,5" and "1.5". Null for empty, negative or invalid input. */
function parseQuantity(text) {
  const t = String(text).trim().replace(',', '.');
  if (t === '' || !/^\d*\.?\d*$/.test(t) || t === '.') return null;
  const v = Number(t);
  return Number.isFinite(v) && v >= 0 ? v : null;
}
const fmtQty = (q, unit) => (q > 0 ? `${q.toLocaleString('it-IT', { maximumFractionDigits: 1 })} ${unit}` : '');
const editQty = q => q.toLocaleString('it-IT', { maximumFractionDigits: 2, useGrouping: false });

/** Same name (any case, trimmed) and same unit become one line with the total. */
function merge(items) {
  const lines = new Map();
  for (const item of items) {
    const name = item.name.trim();
    const key = name.toLowerCase() + '|' + item.unit;
    const prev = lines.get(key);
    lines.set(key, { id: key, name: prev ? prev.name : name, quantity: (prev ? prev.quantity : 0) + item.quantity, unit: item.unit });
  }
  return [...lines.values()].sort(byName);
}

function shoppingLines() {
  const fromMeals = state.meals.filter(m => m.servings > 0).flatMap(m =>
    m.ingredients.map(i => ({ name: i.name, quantity: i.quantity * m.servings, unit: i.unit })));
  const extras = [...state.extras].sort((a, b) => a.createdAt - b.createdAt)
    .map(e => ({ id: 'x:' + e.id, name: e.name, quantity: e.quantity, unit: e.unit, extra: e }));
  return [...merge(fromMeals), ...extras];
}

const isDone = p => p.eaten >= p.total;
const batches = () => [...state.batches].sort((a, b) => a.createdAt - b.createdAt);
const remaining = () => state.batches.reduce((n, b) => n + b.portions.reduce((m, p) => m + Math.max(p.total - p.eaten, 0), 0), 0);
const findMeal = id => state.meals.find(m => m.id === id);
const findPortion = id => state.batches.flatMap(b => b.portions).find(p => p.id === id);

// ---------- Icons (lucide, 1.5 stroke) ----------

const svg = (d, size = 22) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  meals: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  fridge: '<path d="M5 6a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6Z"/><path d="M5 10h14"/><path d="M15 7v6"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
const check = on => on
  ? '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.25" fill="var(--accent)"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="var(--on-accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  : '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="var(--text-3)" stroke-width="1.5"/></svg>';

// ---------- Shared pieces ----------

function page(title, left, right, body, footer = '') {
  return `
    <header class="bar"><div class="bar-side">${left}</div><div class="bar-title">${esc(title)}</div><div class="bar-side end">${right}</div></header>
    <main class="page${footer ? ' has-footer' : ''}"><h1 class="large-title">${esc(title)}</h1>${body}</main>${footer}`;
}
const emptyState = (icon, title, text) =>
  `<div class="empty">${svg(I[icon], 40)}<h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
const stepper = (label, id, dec, inc, canDec, canInc) => `
  <div class="stepper" role="group" aria-label="${label}">
    <button data-act="${dec}" data-id="${id}" ${canDec ? '' : 'disabled'} aria-label="Meno">${svg(I.minus, 18)}</button>
    <button data-act="${inc}" data-id="${id}" ${canInc ? '' : 'disabled'} aria-label="Più">${svg(I.plus, 18)}</button>
  </div>`;
const swipeRow = (id, kind, inner) => `
  <li class="swipe" data-swipe="${kind}" data-id="${id}">
    <button class="swipe-delete" data-act="delete-${kind}" data-id="${id}" tabindex="-1">Elimina</button>
    <div class="swipe-content">${inner}</div>
  </li>`;

// ---------- Pasti ----------

function mealsView() {
  const meals = [...state.meals].sort(byName);
  const anyChosen = meals.some(m => m.servings > 0);
  let body;
  if (!meals.length) {
    body = emptyState('meals', 'Nessun pasto', 'Tocca + per aggiungere il primo pasto con i suoi ingredienti');
  } else {
    body = TYPES.map(([type, title]) => {
      const group = meals.filter(m => m.type === type);
      if (!group.length) return '';
      const open = !state.collapsed.includes(type);
      const total = group.reduce((n, m) => n + m.servings, 0);
      const rows = group.map(m => swipeRow(m.id, 'meal', `
        <div class="row">
          <button class="row-main" data-act="edit-meal" data-id="${m.id}">
            <span class="row-title">${esc(m.name)}</span>
            <span class="row-sub">${esc(m.ingredients.length ? m.ingredients.map(i => i.name).join(', ') : 'Nessun ingrediente')}</span>
          </button>
          ${m.servings > 0 ? `<span class="mono accent">×${m.servings}</span>` : ''}
          ${stepper('Quante volte', m.id, 'meal-dec', 'meal-inc', m.servings > 0, m.servings < 20)}
        </div>`)).join('');
      return `
        <section class="group">
          <button class="group-head" data-act="toggle-type" data-type="${type}" aria-expanded="${open}">
            <span>${title}</span>${total > 0 ? `<span class="mono accent">${total}</span>` : ''}
            <span class="chev${open ? '' : ' closed'}">${svg(I.chevron, 18)}</span>
          </button>
          ${open ? `<ul class="list">${rows}</ul>` : ''}
        </section>`;
    }).join('');
  }
  return page('Pasti',
    `<button class="text-btn" data-act="reset" ${anyChosen ? '' : 'disabled'}>Azzera</button>`,
    `<button class="icon-btn" data-act="new-meal" aria-label="Aggiungi pasto">${svg(I.plus, 24)}</button>`,
    body);
}

function mealEditor(meal) {
  const draft = {
    name: meal ? meal.name : '',
    type: meal ? meal.type : 'pranzo',
    rows: meal && meal.ingredients.length
      ? meal.ingredients.map(i => ({ name: i.name, quantity: editQty(i.quantity), unit: i.unit }))
      : [{ name: '', quantity: '', unit: 'g' }],
  };
  const filled = () => draft.rows.filter(r => r.name.trim());
  const canSave = () => draft.name.trim() && filled().every(r => parseQuantity(r.quantity) !== null);

  const rowsHTML = () => draft.rows.map((r, i) => `
    <li class="ing-row">
      <input class="field" data-f="name" data-i="${i}" placeholder="Ingrediente" value="${esc(r.name)}" autocapitalize="sentences">
      <input class="field qty-field mono" data-f="quantity" data-i="${i}" placeholder="Qtà" value="${esc(r.quantity)}" inputmode="decimal">
      <select class="unit" data-f="unit" data-i="${i}" aria-label="Unità">${UNITS.map(u => `<option${u === r.unit ? ' selected' : ''}>${u}</option>`).join('')}</select>
      <button class="row-remove" data-local="remove-row" data-i="${i}" aria-label="Togli ingrediente">${svg(I.x, 18)}</button>
    </li>`).join('');

  openSheet({
    title: meal ? 'Modifica pasto' : 'Nuovo pasto',
    cancel: 'Annulla',
    confirm: 'Salva',
    body: `
      <ul class="list form">
        <li><input class="field" id="meal-name" placeholder="Nome del pasto" value="${esc(draft.name)}" autocapitalize="sentences"></li>
        <li class="labeled"><label for="meal-type">Tipo</label>
          <select id="meal-type" class="picker">${TYPES.map(([t, title]) => `<option value="${t}"${t === draft.type ? ' selected' : ''}>${title}</option>`).join('')}</select></li>
      </ul>
      <p class="group-label">Ingredienti</p>
      <ul class="list form" id="ing-list">${rowsHTML()}</ul>
      <button class="add-row" data-local="add-row">${svg(I.plus, 18)}<span>Aggiungi ingrediente</span></button>
      ${meal ? '<ul class="list form"><li><button class="danger-btn" data-local="delete-meal">Elimina pasto</button></li></ul>' : ''}`,
    mount(el, refresh) {
      const list = el.querySelector('#ing-list');
      el.querySelector('#meal-name').addEventListener('input', e => { draft.name = e.target.value; refresh(); });
      el.querySelector('#meal-type').addEventListener('change', e => { draft.type = e.target.value; });
      list.addEventListener('input', e => {
        const { f, i } = e.target.dataset;
        if (f) { draft.rows[i][f] = e.target.value; refresh(); }
      });
      el.addEventListener('click', e => {
        const btn = e.target.closest('[data-local]');
        if (!btn) return;
        const act = btn.dataset.local;
        if (act === 'add-row') {
          draft.rows.push({ name: '', quantity: '', unit: 'g' });
          list.innerHTML = rowsHTML();
          list.lastElementChild.querySelector('input').focus();
        } else if (act === 'remove-row') {
          draft.rows.splice(Number(btn.dataset.i), 1);
          list.innerHTML = rowsHTML();
        } else if (act === 'delete-meal') {
          confirmAction('Eliminare questo pasto?', '', 'Elimina pasto', true, () => {
            state.meals = state.meals.filter(m => m.id !== meal.id);
            closeSheet();
            commit();
          });
          return;
        }
        refresh();
      });
      if (!meal) setTimeout(() => el.querySelector('#meal-name').focus(), 300);
    },
    canConfirm: canSave,
    onConfirm() {
      const target = meal || { id: uid(), servings: 0 };
      target.name = draft.name.trim();
      target.type = draft.type;
      target.ingredients = filled().map(r => ({ name: r.name.trim(), quantity: parseQuantity(r.quantity) ?? 0, unit: r.unit }));
      if (!meal) state.meals.push(target);
      commit();
    },
  });
}

// ---------- Spesa ----------

function shoppingView() {
  const all = shoppingLines();
  const done = new Set(state.checks);
  const toGet = all.filter(l => !done.has(l.id));
  const inCart = all.filter(l => done.has(l.id));
  const anyChosen = state.meals.some(m => m.servings > 0);

  const row = (l, checked) => {
    const inner = `
      <button class="row row-check${checked ? ' checked' : ''}" data-act="toggle-check" data-id="${esc(l.id)}" aria-pressed="${checked}">
        ${check(checked)}
        <span class="row-main static">
          <span class="row-title">${esc(l.name)}</span>
          ${l.extra ? '<span class="row-sub">Extra</span>' : ''}
        </span>
        <span class="mono qty">${esc(fmtQty(l.quantity, l.unit))}</span>
      </button>`;
    return l.extra ? swipeRow(l.extra.id, 'extra', inner) : `<li>${inner}</li>`;
  };

  const body = !all.length
    ? emptyState('cart', 'Lista vuota', 'Scegli i pasti nella scheda Pasti oppure aggiungi un extra con +')
    : (toGet.length ? `<p class="group-label">Da prendere · <span class="mono">${toGet.length}</span></p><ul class="list">${toGet.map(l => row(l, false)).join('')}</ul>` : '')
      + (inCart.length ? `<p class="group-label">Nel carrello · <span class="mono">${inCart.length}</span></p><ul class="list">${inCart.map(l => row(l, true)).join('')}</ul>` : '');

  const footer = anyChosen
    ? '<div class="footer"><button class="primary-btn" data-act="shop-done">Spesa fatta</button></div>' : '';

  return page('Spesa',
    `<button class="text-btn" data-act="clear-checks" ${inCart.length ? '' : 'disabled'}>Togli spunte</button>`,
    `<button class="icon-btn" data-act="new-extra" aria-label="Aggiungi extra">${svg(I.plus, 24)}</button>`,
    body, footer);
}

function extraEditor() {
  const draft = { name: '', quantity: '', unit: 'pz' };
  const segHTML = () => UNITS.map(u => `<button class="seg${u === draft.unit ? ' on' : ''}" data-unit="${u}" aria-pressed="${u === draft.unit}">${u}</button>`).join('');
  openSheet({
    title: 'Aggiungi extra',
    cancel: 'Annulla',
    confirm: 'Aggiungi',
    short: true,
    body: `
      <ul class="list form">
        <li><input class="field" id="x-name" placeholder="Nome" autocapitalize="sentences"></li>
        <li class="ing-row">
          <input class="field mono" id="x-qty" placeholder="Quantità (facoltativa)" inputmode="decimal">
          <div class="segmented" id="x-unit">${segHTML()}</div>
        </li>
      </ul>`,
    mount(el, refresh) {
      el.querySelector('#x-name').addEventListener('input', e => { draft.name = e.target.value; refresh(); });
      el.querySelector('#x-qty').addEventListener('input', e => { draft.quantity = e.target.value; refresh(); });
      const seg = el.querySelector('#x-unit');
      seg.addEventListener('click', e => {
        const b = e.target.closest('[data-unit]');
        if (b) { draft.unit = b.dataset.unit; seg.innerHTML = segHTML(); }
      });
      setTimeout(() => el.querySelector('#x-name').focus(), 300);
    },
    // Quantity is optional for extras: empty means "no quantity".
    canConfirm: () => draft.name.trim() && (!draft.quantity.trim() || parseQuantity(draft.quantity) !== null),
    onConfirm() {
      state.extras.push({ id: uid(), name: draft.name.trim(), quantity: parseQuantity(draft.quantity) ?? 0, unit: draft.unit, createdAt: Date.now() });
      commit();
    },
  });
}

// ---------- Da mangiare ----------

function eatView() {
  const list = batches();
  // Mark the newest shop only when older leftovers exist.
  const newest = list.length > 1 ? list[list.length - 1] : null;
  const finished = list.filter(b => b.portions.every(isDone));

  let body;
  if (!list.length) {
    body = emptyState('fridge', 'Niente da mangiare', 'Dopo la spesa tocca Spesa fatta nella scheda Spesa');
  } else {
    body = (finished.length ? '<button class="quiet-danger" data-act="delete-finished">Elimina spesa finita</button>' : '')
      + TYPES.map(([type, title]) => {
        // Older shops first, finished portions at the bottom.
        const all = list.flatMap(b => b.portions.filter(p => p.type === type).sort(byName).map(p => ({ p, isNew: b === newest })));
        const ordered = [...all.filter(x => !isDone(x.p)), ...all.filter(x => isDone(x.p))];
        if (!ordered.length) return '';
        return `<p class="group-label">${title}</p><ul class="list">${ordered.map(({ p, isNew }) => `
          <li><div class="row${isDone(p) ? ' done' : ''}">
            <button class="row-main" data-act="show-portion" data-id="${p.id}">
              <span class="row-title">${esc(p.name)}</span>
              ${isNew ? '<span class="row-sub">Nuova spesa</span>' : ''}
            </button>
            <span class="mono ${isDone(p) ? 'accent' : 'qty'}">${p.eaten} di ${p.total}</span>
            ${stepper('Porzioni mangiate', p.id, 'eat-dec', 'eat-inc', p.eaten > 0, p.eaten < p.total)}
          </div></li>`).join('')}</ul>`;
      }).join('');
  }
  return page('Da mangiare', '', '', body);
}

function portionDetail(p) {
  // Matched by name, like the Swift app: a meal renamed after the shop shows no ingredients.
  const meal = state.meals.find(m => m.name.localeCompare(p.name, 'it', { sensitivity: 'accent' }) === 0);
  const ingredients = meal && meal.ingredients.length
    ? meal.ingredients.map(i => `<li class="labeled"><span>${esc(i.name)}</span><span class="mono qty">${esc(fmtQty(i.quantity, i.unit))}</span></li>`).join('')
    : `<li class="labeled"><span class="muted">${meal ? 'Nessun ingrediente' : 'Questo pasto non è più nella scheda Pasti'}</span></li>`;
  openSheet({
    title: p.name,
    confirm: 'Fine',
    body: `
      <ul class="list form">
        <li class="labeled"><span>Tipo</span><span class="muted">${TYPE_TITLE[p.type]}</span></li>
        <li class="labeled"><span>Mangiate</span><span class="mono qty">${p.eaten} di ${p.total}</span></li>
      </ul>
      <p class="group-label">Ingredienti per porzione</p>
      <ul class="list form">${ingredients}</ul>`,
    canConfirm: () => true,
    onConfirm() {},
  });
}

// ---------- Sheets and confirmations ----------

function openSheet({ title, cancel, confirm, body, mount, canConfirm, onConfirm, short }) {
  const root = document.getElementById('sheet-root');
  root.innerHTML = `
    <div class="scrim"></div>
    <div class="sheet${short ? ' short' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="sheet-bar">
        <div class="bar-side">${cancel ? `<button class="text-btn" data-sheet="cancel">${cancel}</button>` : ''}</div>
        <div class="sheet-title">${esc(title)}</div>
        <div class="bar-side end"><button class="text-btn strong" data-sheet="confirm">${confirm}</button></div>
      </div>
      <div class="sheet-body">${body}</div>
    </div>`;
  const el = root.querySelector('.sheet');
  const ok = root.querySelector('[data-sheet="confirm"]');
  const refresh = () => { ok.disabled = !canConfirm(); };
  root.querySelector('.scrim').addEventListener('click', closeSheet);
  root.querySelector('.sheet-bar').addEventListener('click', e => {
    const b = e.target.closest('[data-sheet]');
    if (!b) return;
    if (b.dataset.sheet === 'confirm') { if (!canConfirm()) return; onConfirm(); }
    closeSheet();
  });
  if (mount) mount(el, refresh);
  refresh();
  document.body.classList.add('locked');
  requestAnimationFrame(() => root.classList.add('open'));
}

function closeSheet() {
  const root = document.getElementById('sheet-root');
  root.classList.remove('open');
  document.body.classList.remove('locked');
  setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 280);
}

function confirmAction(title, message, action, destructive, run) {
  const root = document.getElementById('confirm-root');
  root.innerHTML = `
    <div class="scrim"></div>
    <div class="action-sheet" role="alertdialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="action-group">
        <div class="action-head"><p class="action-title">${esc(title)}</p>${message ? `<p class="action-msg">${esc(message)}</p>` : ''}</div>
        <button class="action-btn${destructive ? ' destructive' : ''}" data-c="ok">${esc(action)}</button>
      </div>
      <div class="action-group"><button class="action-btn strong" data-c="cancel">Annulla</button></div>
    </div>`;
  const close = () => { root.classList.remove('open'); setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 240); };
  root.onclick = e => {
    const b = e.target.closest('[data-c]');
    if (e.target.classList.contains('scrim')) return close();
    if (!b) return;
    close();
    if (b.dataset.c === 'ok') run();
  };
  requestAnimationFrame(() => root.classList.add('open'));
}

// ---------- Actions ----------

const actions = {
  'tab'(el) { tab = el.dataset.tab; localStorage.setItem('shoplist.tab', tab); render(); window.scrollTo(0, 0); },
  'new-meal'() { mealEditor(null); },
  'edit-meal'(el) { mealEditor(findMeal(el.dataset.id)); },
  'meal-inc'(el) { const m = findMeal(el.dataset.id); m.servings = Math.min(m.servings + 1, 20); commit(); },
  'meal-dec'(el) { const m = findMeal(el.dataset.id); m.servings = Math.max(m.servings - 1, 0); commit(); },
  'delete-meal'(el) { state.meals = state.meals.filter(m => m.id !== el.dataset.id); commit(); },
  'toggle-type'(el) {
    const t = el.dataset.type;
    state.collapsed = state.collapsed.includes(t) ? state.collapsed.filter(x => x !== t) : [...state.collapsed, t];
    commit();
  },
  'reset'() {
    confirmAction('Azzerare le porzioni scelte?', '', 'Azzera', true, () => {
      state.meals.forEach(m => { m.servings = 0; });
      commit();
    });
  },
  'toggle-check'(el) {
    const k = el.dataset.id;
    state.checks = state.checks.includes(k) ? state.checks.filter(x => x !== k) : [...state.checks, k];
    commit();
  },
  'clear-checks'() { state.checks = []; commit(); },
  'new-extra'() { extraEditor(); },
  'delete-extra'(el) {
    const id = el.dataset.id;
    state.extras = state.extras.filter(e => e.id !== id);
    state.checks = state.checks.filter(k => k !== 'x:' + id);
    commit();
  },
  'shop-done'() {
    confirmAction('Spostare i pasti scelti in Da mangiare?', 'Porzioni scelte e spunte restano come sono', 'Spesa fatta', false, () => {
      state.batches.push({
        id: uid(), createdAt: Date.now(),
        portions: state.meals.filter(m => m.servings > 0).map(m => ({ id: uid(), name: m.name, type: m.type, total: m.servings, eaten: 0 })),
      });
      commit();
    });
  },
  'eat-inc'(el) { const p = findPortion(el.dataset.id); p.eaten = Math.min(p.eaten + 1, p.total); commit(); },
  'eat-dec'(el) { const p = findPortion(el.dataset.id); p.eaten = Math.max(p.eaten - 1, 0); commit(); },
  'show-portion'(el) { portionDetail(findPortion(el.dataset.id)); },
  'delete-finished'() {
    confirmAction('Eliminare la spesa finita?', 'I pasti già mangiati spariscono da questa pagina', 'Elimina', true, () => {
      state.batches = state.batches.filter(b => !b.portions.every(isDone));
      commit();
    });
  },
};

// ---------- Swipe to delete (meals and extras) ----------

const REVEAL = 88;
let swipe = null;
let swallowClick = false;

function closeSwipes(except) {
  document.querySelectorAll('.swipe.open').forEach(li => { if (li !== except) li.classList.remove('open'); });
}

document.addEventListener('touchstart', e => {
  const li = e.target.closest('.swipe');
  const opened = document.querySelector('.swipe.open');
  if (opened && opened !== li) { closeSwipes(); swallowClick = true; return; }
  if (!li || e.target.closest('.stepper, .swipe-delete')) { swipe = null; return; }
  const t = e.touches[0];
  swipe = { li, x: t.clientX, y: t.clientY, base: li.classList.contains('open') ? -REVEAL : 0, dx: 0, axis: null };
}, { passive: true });

document.addEventListener('touchmove', e => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.axis && Math.hypot(dx, dy) > 8) swipe.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  if (swipe.axis !== 'x') return;
  swipe.dx = dx;
  const x = Math.max(-REVEAL - 24, Math.min(0, swipe.base + dx));
  const content = swipe.li.querySelector('.swipe-content');
  content.style.transition = 'none';
  content.style.transform = `translateX(${x}px)`;
}, { passive: true });

document.addEventListener('touchend', () => {
  if (!swipe) return;
  const { li, axis, base, dx } = swipe;
  swipe = null;
  if (axis !== 'x') { if (base) { li.classList.remove('open'); swallowClick = true; } return; }
  swallowClick = true;
  const content = li.querySelector('.swipe-content');
  content.style.transition = '';
  content.style.transform = '';
  li.classList.toggle('open', base + dx < -REVEAL / 2);
});

// ---------- Render ----------

document.addEventListener('click', e => {
  if (swallowClick) { swallowClick = false; if (!e.target.closest('.swipe-delete')) { e.preventDefault(); return; } }
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || !actions[el.dataset.act]) return;
  if (el.closest('#sheet-root, #confirm-root')) return;
  actions[el.dataset.act](el);
});

function render() {
  const view = document.getElementById('view');
  view.innerHTML = tab === 'shop' ? shoppingView() : tab === 'eat' ? eatView() : mealsView();
  const left = remaining();
  document.getElementById('tabbar').innerHTML = [['meals', 'Pasti', 'meals'], ['shop', 'Spesa', 'cart'], ['eat', 'Da mangiare', 'fridge']]
    .map(([id, label, icon]) => `
      <button class="tab${tab === id ? ' on' : ''}" data-act="tab" data-tab="${id}" aria-current="${tab === id ? 'page' : 'false'}">
        <span class="tab-icon">${svg(I[icon], 26)}${id === 'eat' && left ? `<span class="badge mono">${left}</span>` : ''}</span>
        <span>${label}</span>
      </button>`).join('');
  watchTitle();
}

// The small title in the bar appears once the large title scrolls away, like iOS.
let observer;
function watchTitle() {
  observer?.disconnect();
  const h1 = document.querySelector('.large-title');
  const bar = document.querySelector('.bar');
  if (!h1 || !bar) return;
  observer = new IntersectionObserver(([entry]) => bar.classList.toggle('scrolled', !entry.isIntersecting),
    { rootMargin: `-${bar.offsetHeight}px 0px 0px 0px` });
  observer.observe(h1);
}

render();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
