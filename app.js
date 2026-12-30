const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
  'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const $ = id => document.getElementById(id);
const state = { year: 2027, month: 0, view: 'month', cats: [], entries: new Map(), lastBackup: null };

/* ---------- Utilidades ---------- */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.includes('-') || k === 'role' || k === 'scope') node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...children);
  return node;
}

// Muestra centavos solo si los hay: 815.000 o 37.362,50.
const num = n => n.toLocaleString('es-AR',
  { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const money = n => '$ ' + num(n);
const dollars = n => 'US$ ' + num(n);
const sum = list => Math.round(list.reduce((a, n) => a + (n || 0) * 100, 0)) / 100;

// Acepta 815000, 815.000, 37.362,50 y 37362.50. Vacío => null. Inválido => NaN.
function parseAmount(text) {
  const s = text.replace(/[\s$]/g, '');
  if (!s) return null;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  if (/^\d+([.,]\d{1,2})?$/.test(s)) return Number(s.replace(',', '.'));
  return NaN;
}

const pad = n => String(n).padStart(2, '0');
const monthKey = (year, month) => `${year}-${pad(month + 1)}`;
const dateText = iso => iso.split('-').reverse().join('/');
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const daysUntil = iso => Math.round((Date.parse(iso) - Date.parse(isoDay(new Date()))) / 864e5);

// Mismo día del mes siguiente (31/01 => 28/02).
function nextMonth(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(y, m + 1, 0).getDate();
  return isoDay(new Date(y, m, Math.min(d, last)));
}

const getEntry = (month, category) => state.entries.get(`${month}:${category}`)
  || { id: `${month}:${category}`, month, category, amount: null, usd: null, due: '', paid: false, note: '' };
const isEmpty = e => e.amount === null && e.usd === null && !e.due && !e.paid && !e.note;

// field: 'amount' (pesos) o 'usd' (dólares). Nunca se suman entre sí.
function totals(entries, field = 'amount') {
  const total = sum(entries.map(e => e[field]));
  const paid = sum(entries.filter(e => e.paid).map(e => e[field]));
  return { total, paid, due: sum([total, -paid]) };
}
const hasUsd = cat => cat.usd || [...state.entries.values()].some(e => e.category === cat.id && e.usd !== null);
const anyUsd = () => state.cats.some(hasUsd);

// prefix: 't' para el mes, 'y' para el año.
function showTotals(prefix, entries) {
  const [ars, usd] = [totals(entries), totals(entries, 'usd')];
  for (const key of ['total', 'paid', 'due']) {
    $(`${prefix}-${key}`).textContent = money(ars[key]);
    $(`${prefix}-${key}-usd`).textContent = dollars(usd[key]);
    $(`${prefix}-${key}-usd`).hidden = !anyUsd();
  }
}

let toastTimer;
function toast(text, error = false) {
  $('toast').textContent = text;
  $('toast').className = 'show' + (error ? ' error' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').className = ''; }, error ? 7000 : 3500);
}

async function save(fn, { local = false } = {}) {
  try {
    await DB.write(fn);
    if (!local) Sync.changed();
    return true;
  }
  catch (err) {
    console.error(err);
    toast('No se pudo guardar el cambio. Recargá la página y probá de nuevo.', true);
    return false;
  }
}

async function saveEntry(entry) {
  if (isEmpty(entry)) state.entries.delete(entry.id); else state.entries.set(entry.id, entry);
  return save(store => isEmpty(entry)
    ? store('entries').delete(entry.id) : store('entries').put(entry));
}

/* ---------- Vista del mes ---------- */

function renderNav() {
  const item = (label, title, active, onclick) => {
    const b = el('button', { type: 'button', textContent: label, title, onclick });
    if (active) b.setAttribute('aria-current', 'page');
    return b;
  };
  $('nav').replaceChildren(
    ...MONTHS.map((m, i) => item(m.slice(0, 3), m, state.view === 'month' && state.month === i,
      () => go('month', i))),
    item('Año completo', 'Año completo', state.view === 'year', () => go('year')));
}

function renderMonthTotals() {
  const key = monthKey(state.year, state.month);
  showTotals('t', state.cats.map(c => getEntry(key, c.id)));
}

function dueStatus(e) {
  if (e.paid || !e.due) return ['', ''];
  const d = daysUntil(e.due);
  if (d < 0) return ['Vencido', 'late'];
  if (d === 0) return ['Vence hoy', 'late'];
  if (d <= 7) return [d === 1 ? 'Vence mañana' : `Vence en ${d} días`, 'soon'];
  return ['', ''];
}

function monthRow(cat) {
  const key = monthKey(state.year, state.month);
  const e = () => getEntry(key, cat.id);
  const first = e();

  const amountInput = (field, props) => {
    const input = el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: '0',
      value: first[field] === null ? '' : num(first[field]), ...props });
    input.onchange = () => {
      const value = parseAmount(input.value);
      const bad = Number.isNaN(value);
      input.setAttribute('aria-invalid', bad);
      if (bad) return toast(`"${input.value}" no es un importe válido y no se guardó. Ejemplo: 37.362,50`, true);
      input.value = value === null ? '' : num(value);
      update({ [field]: value });
    };
    input.onfocus = () => input.select();
    // Enter baja al siguiente importe, como en una planilla.
    input.onkeydown = ev => {
      if (ev.key !== 'Enter') return;
      const all = [...$('rows').querySelectorAll('.amount')];
      const next = all[all.indexOf(input) + 1];
      if (next) next.focus(); else input.blur();
    };
    return input;
  };
  const usd = hasUsd(cat);
  const amount = amountInput('amount', { className: 'amount', id: 'amount-' + cat.id,
    'aria-label': `Importe de ${cat.name}${usd ? ' en pesos' : ''}` });
  const amounts = !usd ? amount : el('div', { className: 'amounts' },
    el('span', { textContent: '$' }), amount,
    el('span', { textContent: 'US$' }), amountInput('usd', { className: 'amount usd',
      'aria-label': `Importe de ${cat.name} en dólares` }));
  const due = el('input', { type: 'date', value: first.due, 'aria-label': `Vencimiento de ${cat.name}` });
  const paid = el('input', { type: 'checkbox', checked: first.paid });
  const note = el('input', { type: 'text', className: 'note', value: first.note, maxLength: 120,
    placeholder: 'Nota', 'aria-label': `Nota de ${cat.name}` });
  const status = el('span', { className: 'status' });
  const row = el('div', { className: 'row' },
    el('div', { className: 'name' }, el('label', { htmlFor: amount.id, textContent: cat.name }), status),
    amounts, due, el('label', { className: 'paid' }, paid, 'Pagado'), note);

  const paint = () => {
    const [text, cls] = dueStatus(e());
    status.textContent = text;
    status.className = 'status ' + cls;
    row.classList.toggle('is-paid', e().paid);
  };
  const update = async patch => {
    await saveEntry({ ...e(), ...patch });
    paint();
    renderMonthTotals();
  };

  due.onchange = () => update({ due: due.value });
  paid.onchange = () => update({ paid: paid.checked });
  note.onchange = () => update({ note: note.value.trim() });
  paint();
  return row;
}

function renderMonth() {
  $('month-title').textContent = `${MONTHS[state.month]} ${state.year}`;
  $('copy-prev').textContent = `Copiar de ${MONTHS[(state.month + 11) % 12].toLowerCase()} lo que falta`;
  // Títulos solo visuales: cada campo ya tiene su propia etiqueta para lectores de pantalla.
  const titles = el('div', { className: 'cols', 'aria-hidden': 'true' },
    ...['Concepto', 'Total', 'Fecha de vencimiento'].map(textContent => el('span', { textContent })));
  $('rows').replaceChildren(titles, ...state.cats.map(monthRow));
  renderMonthTotals();
}

async function copyPrevious() {
  const key = monthKey(state.year, state.month);
  const prev = state.month ? monthKey(state.year, state.month - 1) : monthKey(state.year - 1, 11);
  const fresh = state.cats
    .filter(c => {
      const p = getEntry(prev, c.id);
      return isEmpty(getEntry(key, c.id)) && (p.amount !== null || p.usd !== null);
    })
    .map(c => {
      const p = getEntry(prev, c.id);
      return { ...getEntry(key, c.id), amount: p.amount, usd: p.usd, due: nextMonth(p.due) };
    });
  if (!fresh.length) return toast('No hay nada para copiar del mes anterior.');
  fresh.forEach(e => state.entries.set(e.id, e));
  if (!await save(store => fresh.forEach(e => store('entries').put(e)))) return;
  renderMonth();
  toast(fresh.length === 1 ? 'Se copió 1 concepto, sin marcar como pagado.'
    : `Se copiaron ${fresh.length} conceptos, sin marcar como pagados.`);
}

/* ---------- Vista del año ---------- */

function renderYear() {
  const keys = MONTHS.map((_, i) => monthKey(state.year, i));
  $('year-title').textContent = `Año ${state.year}`;
  const everything = keys.flatMap(k => state.cats.map(c => getEntry(k, c.id)));
  showTotals('y', everything);

  const th = (text, scope) => el('th', { scope, textContent: text });
  const cell = (k, i, c) => {
    const e = getEntry(k, c.id);
    const usd = e.usd === null ? '' : dollars(e.usd);
    const text = e.amount === null ? '' : num(e.amount);
    const lines = [text, usd].filter(Boolean);
    const b = el('button', { type: 'button', onclick: () => go('month', i, c.id),
      'aria-label': `${c.name}, ${MONTHS[i]}: ${lines.join(' y ') || 'sin cargar'}${e.paid ? ', pagado' : ''}` },
      ...(lines.length ? lines : ['–']).map(textContent => el('span', { textContent })),
      ...(e.due ? [el('small', { textContent: dateText(e.due) })] : []));
    return el('td', { className: (e.paid ? 'is-paid ' : '') + (lines.length ? '' : 'none') }, b);
  };
  const total = entries => {
    const usd = totals(entries, 'usd').total;
    return el('td', { className: 'sum' }, el('span', { textContent: num(totals(entries).total) }),
      ...(usd ? [el('span', { textContent: dollars(usd) })] : []));
  };

  $('year-table').replaceChildren(
    el('thead', {}, el('tr', {}, th('Mes', 'col'), ...state.cats.map(c => th(c.name, 'col')), th('Total', 'col'))),
    el('tbody', {}, ...keys.map((k, i) => el('tr', {}, th(MONTHS[i], 'row'),
      ...state.cats.map(c => cell(k, i, c)), total(state.cats.map(c => getEntry(k, c.id)))))),
    el('tfoot', {}, el('tr', {}, th('Total', 'row'),
      ...state.cats.map(c => total(keys.map(k => getEntry(k, c.id)))),
      total(everything))));
}

function go(view, month = state.month, focusCat) {
  Object.assign(state, { view, month });
  render();
  if (focusCat) $('amount-' + focusCat)?.focus();
}

function render() {
  $('year').textContent = state.year;
  $('month-view').hidden = state.view !== 'month';
  $('year-view').hidden = state.view !== 'year';
  renderNav();
  if (state.view === 'month') renderMonth(); else renderYear();
  $('backup-status').textContent = (Sync.repo ? `Los datos se guardan en ${Sync.repo}, en GitHub. `
    : 'Los datos se guardan solo en este navegador. ') + (state.lastBackup
    ? `Último respaldo descargado: ${new Date(state.lastBackup).toLocaleDateString('es-AR')}.`
    : 'Todavía no descargaste ningún respaldo.');
}

/* ---------- Conceptos ---------- */

function renderCats() {
  const btn = (text, label, onclick, disabled = false) =>
    el('button', { type: 'button', textContent: text, 'aria-label': label, title: label, onclick, disabled });
  $('cat-list').replaceChildren(...state.cats.map((c, i) => {
    const name = el('input', { value: c.name, maxLength: 40, 'aria-label': `Nombre de ${c.name}` });
    name.onchange = () => {
      const value = name.value.trim();
      if (!value) { name.value = c.name; return; }
      saveCats(state.cats.map(x => x.id === c.id ? { ...x, name: value } : x));
    };
    const usd = el('input', { type: 'checkbox', checked: hasUsd(c), 'aria-label': `${c.name} también en dólares` });
    usd.onchange = () => {
      if (!usd.checked && [...state.entries.values()].some(e => e.category === c.id && e.usd !== null)) {
        usd.checked = true;
        return toast(`${c.name} tiene importes en dólares cargados. Borralos antes de quitar los dólares.`, true);
      }
      saveCats(state.cats.map(x => x.id === c.id ? { ...x, usd: usd.checked } : x));
    };
    return el('li', {}, name, el('label', { className: 'check', title: 'Cargar también en dólares' }, usd, 'US$'),
      btn('↑', `Subir ${c.name}`, () => moveCat(i, -1), i === 0),
      btn('↓', `Bajar ${c.name}`, () => moveCat(i, 1), i === state.cats.length - 1),
      btn('Borrar', `Borrar ${c.name}`, () => removeCat(c)));
  }));
}

async function saveCats(list) {
  const cats = list.map((c, order) => ({ ...c, order }));
  state.cats = cats;
  await save(store => cats.forEach(c => store('categories').put(c)));
  renderCats();
  render();
}

function moveCat(i, step) {
  const list = [...state.cats];
  [list[i], list[i + step]] = [list[i + step], list[i]];
  saveCats(list);
}

async function removeCat(cat) {
  const used = [...state.entries.values()].filter(e => e.category === cat.id);
  const n = used.length;
  if (n && !confirm(`¿Borrar "${cat.name}"? También se ${n === 1 ? 'borra el mes cargado'
    : `borran los ${n} meses cargados`} con ese concepto, de todos los años.`)) return;
  used.forEach(e => state.entries.delete(e.id));
  state.cats = state.cats.filter(c => c.id !== cat.id);
  await save(store => {
    store('categories').delete(cat.id);
    used.forEach(e => store('entries').delete(e.id));
  });
  renderCats();
  render();
}

/* ---------- Respaldo ---------- */

// Las versiones viejas de la app rechazan este formato en vez de borrar los dólares al guardar.
const FORMAT = { app: 'gastos/2', version: 2 };

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportBackup() {
  const now = new Date();
  download(`respaldo-gastos-${isoDay(now)}.json`, JSON.stringify({ ...FORMAT,
    categories: state.cats, entries: [...state.entries.values()] }, null, 2), 'application/json');
  if (await save(store => store('meta').put({ key: 'lastBackup', value: now.toISOString() }), { local: true }))
    state.lastBackup = now.toISOString();
  render();
}

// Devuelve los datos ya limpios, o lanza un error si el archivo no es un respaldo válido.
function readBackup(text) {
  let data = JSON.parse(text);
  if (data?.version > FORMAT.version) throw new Error('version');
  const old = data?.app === 'gastos';
  if ((!old && data?.app !== FORMAT.app) || !Array.isArray(data.categories) || !Array.isArray(data.entries))
    throw new Error('formato');
  if (old) data = DB.migrate(data);
  const check = ok => { if (!ok) throw new Error('datos'); };
  const cats = data.categories.map((c, order) => {
    check(typeof c.id === 'string' && c.id && typeof c.name === 'string' && c.name);
    return { id: c.id, name: c.name, order, usd: c.usd === true };
  });
  const ids = new Set(cats.map(c => c.id));
  check(ids.size === cats.length);
  const entries = data.entries.map(e => {
    check(/^\d{4}-(0[1-9]|1[0-2])$/.test(e.month) && ids.has(e.category));
    for (const n of [e.amount, e.usd ?? null]) check(n === null || (Number.isFinite(n) && n >= 0));
    check(e.due === '' || /^\d{4}-\d\d-\d\d$/.test(e.due));
    return { id: `${e.month}:${e.category}`, month: e.month, category: e.category,
      amount: e.amount, usd: e.usd ?? null, due: e.due, paid: e.paid === true, note: String(e.note ?? '') };
  });
  return { cats, entries };
}

// Reemplaza todos los datos; si se pasa meta, la guarda en la misma operación.
function replaceAll({ cats, entries }, meta) {
  state.cats = cats;
  state.entries = new Map(entries.map(e => [e.id, e]));
  return save(store => {
    store('categories').clear();
    store('entries').clear();
    cats.forEach(c => store('categories').put(c));
    entries.forEach(e => store('entries').put(e));
    if (meta) store('meta').put(meta);
  }, { local: Boolean(meta) });
}

async function importBackup(file) {
  let data;
  try { data = readBackup(await file.text()); }
  catch { return toast('Ese archivo no es un respaldo válido. No se cambió nada.', true); }
  if (state.entries.size && !confirm(`Se van a reemplazar todos los datos actuales por los de "${file.name}". ¿Continuar?`)) return;
  if (!await replaceAll(data)) return;
  render();
  toast('Respaldo restaurado.');
}

// Mismo formato que la planilla original: una fila de importes y otra de vencimientos.
function exportCsv() {
  const quote = v => `"${String(v).replace(/"/g, '""')}"`;
  const dec = n => n === null ? '' : String(n).replace('.', ',');
  // Los conceptos en dólares ocupan dos columnas.
  const cols = (cat, ars, usd) => hasUsd(cat) ? [ars, usd] : [ars];
  const end = usd => anyUsd() ? [usd] : [];
  const rows = [['Mes', ...state.cats.flatMap(c => cols(c, c.name, `${c.name} USD`)), 'Total', ...end('Total USD')]];
  MONTHS.forEach((m, i) => {
    const list = state.cats.map(c => getEntry(monthKey(state.year, i), c.id));
    rows.push([m, ...list.flatMap((e, j) => cols(state.cats[j], dec(e.amount), dec(e.usd))),
      dec(totals(list).total), ...end(dec(totals(list, 'usd').total))]);
    rows.push([`Venc ${m.toLowerCase()}`, ...list.flatMap((e, j) =>
      cols(state.cats[j], e.due && dateText(e.due), '')), '', ...end('')]);
  });
  download(`gastos-${state.year}.csv`, '\ufeff' + rows.map(r => r.map(quote).join(';')).join('\r\n'),
    'text/csv;charset=utf-8');
}

/* ---------- GitHub ---------- */

// Si llegan datos de otro dispositivo mientras se escribe, se espera para no borrar lo escrito.
let renderPending = false;
const isTyping = () => document.activeElement?.matches('#rows input:not([type=checkbox]), #cats input:not([type=checkbox])') ?? false;
function renderRemote() {
  renderPending = isTyping();
  if (renderPending) return;
  render();
  if ($('cats').open) renderCats();
}
document.addEventListener('focusout', () => setTimeout(() => { if (renderPending) renderRemote(); }));

const syncHooks = {
  format: FORMAT,
  snapshot: () => ({ categories: state.cats, entries: [...state.entries.values()] }),
  parse: text => { const { cats, entries } = readBackup(text); return { categories: cats, entries }; },
  async apply(data, meta) {
    if (!data) { await save(store => store('meta').put(meta), { local: true }); return; }
    const saved = replaceAll({ cats: data.categories, entries: data.entries }, meta);
    renderRemote();
    await saved;
  },
  status(kind, message = '') {
    const now = new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false });
    const text = { off: 'Conectar con GitHub', busy: 'Guardando…', ok: 'Guardado en GitHub',
      offline: 'Sin conexión', error: 'No se guardó en GitHub' }[kind];
    $('sync').textContent = text;
    $('sync').className = kind;
    $('sync-message').textContent = message || (kind === 'ok' ? `Todo guardado a las ${now}.` : '');
    $('sync-message').className = kind;
    $('sync-now').hidden = $('sync-off').hidden = kind === 'off';
  },
};

$('sync').onclick = () => {
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  $('sync-repo').value = Sync.repo ?? (owner && `${owner}/gastos-datos`);
  $('sync-token').value = '';
  $('sync-dialog').showModal();
};
$('sync-close').onclick = () => $('sync-dialog').close();
$('sync-now').onclick = Sync.run;
$('sync-off').onclick = async () => {
  if (!confirm('Se borra la clave de este dispositivo y deja de guardar en GitHub. Los gastos no se borran. ¿Continuar?')) return;
  await Sync.disconnect();
  render();
};
$('sync-form').onsubmit = async ev => {
  ev.preventDefault();
  const repo = $('sync-repo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
  const show = text => { $('sync-message').textContent = text; $('sync-message').className = 'error'; };
  if (!/^[\w-]+\/[\w.-]+$/.test(repo)) return show('Escribí el repositorio así: usuario/gastos-datos');
  $('sync-connect').disabled = true;
  try {
    if (await Sync.connect(repo, $('sync-token').value.trim())) $('sync-token').value = '';
    render();
  } catch (err) { show(err.message); }
  finally { $('sync-connect').disabled = false; }
};

/* ---------- Inicio ---------- */

$('year-prev').onclick = () => { state.year--; render(); };
$('year-next').onclick = () => { state.year++; render(); };
$('copy-prev').onclick = copyPrevious;
$('edit-cats').onclick = () => { renderCats(); $('cats').showModal(); };
$('cats-close').onclick = () => $('cats').close();
$('cat-form').onsubmit = ev => {
  ev.preventDefault();
  const name = $('cat-new').value.trim();
  if (!name) return;
  const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  $('cat-new').value = '';
  saveCats([...state.cats, { id, name, usd: false }]);
};
$('export').onclick = exportBackup;
$('csv').onclick = exportCsv;
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async ev => {
  const [file] = ev.target.files;
  if (file) await importBackup(file);
  ev.target.value = '';
};

(async () => {
  let meta;
  try {
    await DB.open(() => {
      $('toast').textContent = 'La app se actualizó. Cerrá las otras ventanas o pestañas de Gastos para continuar.';
      $('toast').className = 'show error';
    });
    $('toast').className = '';
    let cats, entries;
    [cats, entries, meta] = await Promise.all(['categories', 'entries', 'meta'].map(DB.all));
    state.cats = cats.sort((a, b) => a.order - b.order);
    state.entries = new Map(entries.map(e => [e.id, e]));
    state.lastBackup = meta.find(m => m.key === 'lastBackup')?.value ?? null;
  } catch (err) {
    console.error(err);
    document.querySelector('main').textContent =
      'No se pudo abrir la base de datos. Si estás en modo incógnito, abrí la app en una ventana normal.';
    return;
  }
  const now = new Date();
  if (now.getFullYear() >= 2027) { state.year = now.getFullYear(); state.month = now.getMonth(); }
  Sync.start(syncHooks, meta.find(m => m.key === 'sync')?.value);
  render();
  // Pide al navegador que no borre los datos si le falta espacio.
  navigator.storage?.persist?.().catch(() => {});
})();
