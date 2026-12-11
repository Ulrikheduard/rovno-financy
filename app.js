import {
  openDatabase, readState, changeState, today, monthOffset, monthEnd, moneyInput,
  incomeSummary, salarySummary, salaryPeriod, suggestedSalaryPeriod,
  debtSummary, cashBalance, validMonth, encryptBackup, decryptBackup
} from './finance.js';

const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  income: '<path d="M3 17l6-6 4 4 7-8m-5 0h5v5M3 21h18"/>',
  debts: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 5h3m2 0h3m-8 3h3"/>',
  cash: '<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a2 2 0 0 1 2 2v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7"/><path d="M22 13h-5a2 2 0 0 0 0 4h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.6 2.4 2 .9 2.2-1.1 2 3.5-1.7 1.8v3l1.7 1.8-2 3.5-2.2-1.1-2 .9L14 21h-4l-.6-2.4-2-.9-2.2 1.1-2-3.5 1.7-1.8v-3L3.2 8.7l2-3.5 2.2 1.1 2-.9z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  previous: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  down: '<path d="M16 8l-8 8m0-7v7h7"/>',
  up: '<path d="M8 16l8-8m-7 0h7v7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  activity: '<path d="M7 3h10v18l-2.5-2-2.5 2-2.5-2-2.5 2zM10 8h4m-4 4h4"/>',
  edit: '<path d="m13 5 6 6M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const labels = { overview: 'Обзор', income: 'Доходы', debts: 'Долги', cash: 'Касса', settings: 'Настройки' };
const subtitles = {
  overview: 'Доходы, долги и рабочая касса в одном месте.',
  income: 'Фиксированная зарплата и проценты с маркетплейсов.',
  debts: 'Графики платежей и просрочки по долгам перед вами.',
  cash: 'Приход, расход и остаток наличных компании.',
  settings: 'Хранение и резервные копии.'
};
const transactions = {
  salary: ['Зарплата', 'income', 'mint'],
  commission: ['Выплата процентов', 'income', 'mint'],
  payment: ['Платёж по долгу', 'debts', 'peach'],
  in: ['Приход в кассу', 'down', 'mint'],
  out: ['Расход из кассы', 'up', 'neutral']
};

const screen = document.querySelector('#screen');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const broadcast = typeof BroadcastChannel === 'function' ? new BroadcastChannel('rovno-finances') : null;
let db;
let state;
let selectedMonth = today().slice(0, 7);
let activeForm;
let toastTimer;
let saving = false;

const currentRoute = () => Object.hasOwn(labels, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const currency = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const pretty = value => currency.format(value / 100) + '\u00a0₽';
const fieldAmount = value => value == null ? '' : String(value / 100).replace('.', ',');
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const longDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric' });
function formatDate(value, formatter = shortDate) {
  const date = new Date(value + 'T12:00:00');
  return Number.isNaN(date.valueOf()) ? value : formatter.format(date).replace(/\sг\.$/, '');
}
function formatMonth(month) {
  const label = formatDate(month + '-01', monthFormat);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function button(label, action, { glyph, style = 'secondary', id, title } = {}) {
  return `<button type="button" class="button ${style}" data-action="${action}"${id ? ` data-id="${id}"` : ''}${title ? ` aria-label="${title}" title="${title}"` : ''}>${glyph ? icon(glyph) : ''}${label ? `<span>${label}</span>` : ''}</button>`;
}

function navLink(route, current) {
  return `<a href="#${route}" class="nav-link" ${route === current ? 'aria-current="page"' : ''}>${icon(route)}<span>${labels[route]}</span></a>`;
}

function monthPicker() {
  return `<div class="month-picker" aria-label="Отчётный месяц">
    ${button('', 'previous', { glyph: 'previous', style: 'icon-button', title: 'Предыдущий месяц' })}
    <span>${formatMonth(selectedMonth)}</span>
    ${button('', 'next', { glyph: 'next', style: 'icon-button', title: 'Следующий месяц' })}
  </div>`;
}

function head(route) {
  const addition = { overview: 'choose', income: 'choose-income', debts: 'debt', cash: 'choose-cash' }[route];
  return `<header class="page-header">
    <div><h1>${labels[route]}</h1><p>${subtitles[route]}</p></div>
    <div class="header-actions">
      ${['overview', 'income'].includes(route) ? monthPicker() : ''}
      ${addition ? button(route === 'debts' ? 'Добавить долг' : 'Добавить', addition, { glyph: 'plus', style: 'primary' }) : ''}
    </div>
  </header>`;
}

function hero(label, total, metrics, glyph, theme = '') {
  return `<section class="hero ${theme}" aria-label="${label}">
    <div class="hero-art" aria-hidden="true"><div class="orbit orbit-outer"></div><div class="orbit orbit-inner"></div><div class="orb"></div></div>
    <div class="hero-inner">
      <div class="hero-label">${icon(glyph)} ${label}</div>
      <div class="hero-total">${pretty(total)}</div>
      <div class="hero-metrics">${metrics.map(([name, value]) => `<div><span>${name}</span><strong>${pretty(value)}</strong></div>`).join('')}</div>
    </div>
  </section>`;
}

function tile(label, amount, description, glyph, theme, route) {
  return `<a class="tile panel" href="#${route}">
    <div class="tile-top"><span class="glyph ${theme}">${icon(glyph)}</span>${icon('arrow')}</div>
    <span class="tile-label">${label}</span><strong>${pretty(amount)}</strong><small>${description}</small>
  </a>`;
}

function blank(glyph, title, description, action = '') {
  return `<div class="empty"><span class="glyph neutral">${icon(glyph)}</span><strong>${title}</strong><p>${description}</p>${action}</div>`;
}

function panel(title, content, action = '') {
  return `<section class="panel section-panel"><header class="section-header"><h2>${title}</h2>${action}</header>${content}</section>`;
}

function transactionList(entries, emptyDescription) {
  if (!entries.length) return blank('activity', 'Операций пока нет', emptyDescription);
  const items = entries.slice().reverse().sort((first, second) => second.date.localeCompare(first.date));
  return `<div class="rows">${items.map(row => {
    const [label, glyph, theme] = transactions[row.type];
    const period = row.type === 'salary' ? salaryPeriod(row) : row.period;
    const secondary = [
      formatDate(row.date, period && period.slice(0, 4) !== row.date.slice(0, 4) ? longDate : shortDate),
      row.type === 'payment' ? state.debts.find(debt => debt.id === row.debtId)?.name : '',
      period ? `За ${formatMonth(period).toLowerCase()}` : '',
      row.note
    ].filter(Boolean).map(escape).join(' · ');
    return `<button class="transaction" type="button" data-action="${row.type}" data-id="${row.id}">
      <span class="glyph ${theme}">${icon(glyph)}</span><span class="row-copy"><strong>${label}</strong><small>${secondary}</small></span>
      <span class="row-amount ${row.type === 'out' ? '' : 'positive'}">${row.type === 'out' ? '−' : '+'}${pretty(row.amount)}</span>${icon('next')}
    </button>`;
  }).join('')}</div>`;
}

function paymentsView() {
  const open = state.debts.map(debt => ({ debt, ...debtSummary(debt, state.payments) }))
    .filter(row => row.next).sort((a, b) => a.next.localeCompare(b.next));
  if (!open.length) return blank('debts', state.debts.length ? 'Платежей больше нет' : 'График пока пуст', state.debts.length ? 'Все долги погашены.' : 'Добавьте долг, чтобы видеть даты и просрочки.',
    state.debts.length ? '' : button('Добавить долг', 'debt', { glyph: 'plus', style: 'text-button' }));
  return `<div class="rows">${open.map(row => `<button type="button" class="transaction" data-action="payment" data-debt="${row.debt.id}">
    <span class="glyph peach">${icon('debts')}</span><span class="row-copy"><strong>${escape(row.debt.name)}</strong><small>${row.overdue ? 'Просрочено · ' : ''}${formatDate(row.next)}</small></span>
    <span class="row-amount ${row.overdue ? 'warning' : ''}">${pretty(row.overdue || row.dueAmount)}</span>${icon('plus')}
  </button>`).join('')}</div>`;
}

function overview() {
  const income = incomeSummary(state, selectedMonth);
  const overdue = state.debts.reduce((total, debt) => total + debtSummary(debt, state.payments).overdue, 0);
  const recent = [...state.income, ...state.cash, ...state.payments.map(row => ({ ...row, type: 'payment' }))]
    .reverse().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5).reverse();
  return `
    ${hero('Поступило от работы по датам выплат', income.total, [['Фиксированная зарплата', income.salary], ['Выплаты процентов', income.commission]], 'income')}
    <div class="tiles">
      ${tile('Проценты к выплате', income.outstanding, 'По выручке выбранного месяца', 'income', 'mint', 'income')}
      ${tile('Просрочено по долгам', overdue, 'На сегодня', 'debts', 'peach', 'debts')}
      ${tile('Остаток кассы', cashBalance(state), 'Наличные компании', 'cash', 'blue', 'cash')}
    </div>
    <div class="dashboard-sections">
      ${panel('Последние операции', transactionList(recent, 'Здесь появятся внесённые записи.'))}
      ${panel('Платежи по долгам', paymentsView(), `<a class="inline-link" href="#debts" aria-label="Все долги">${icon('arrow')}</a>`)}
    </div>`;
}

function incomePage() {
  const summary = incomeSummary(state, selectedMonth);
  const salary = salarySummary(state, selectedMonth);
  const commissions = state.income.filter(row => row.type === 'commission' && row.date.startsWith(selectedMonth));
  return `
    ${hero('Получено за выбранный месяц', salary.paid + summary.periodPaid, [['Фиксированная зарплата', salary.paid], ['Выплаты процентов', summary.periodPaid]], 'income')}
    ${panel('Фиксированная зарплата', `<dl class="stats">
      <div><dt>Ожидается</dt><dd>${salary.expected === null ? 'Не задано' : pretty(salary.expected)}</dd></div>
      <div><dt>Уже выплачено</dt><dd>${pretty(salary.paid)}</dd></div>
      <div><dt>Осталось получить</dt><dd class="${salary.remaining > 0 ? 'warning' : ''}">${salary.remaining === null ? '—' : pretty(salary.remaining)}</dd></div>
    </dl>
    <div class="salary-actions">
      <p class="form-hint">Обычно аванс приходит 20-го, расчёт — 5-го следующего месяца.</p>
      ${button('Записать выплату', 'salary-for-month', { glyph: 'plus' })}
    </div>
    ${transactionList(salary.payments, 'Сюда попадут выплаты за выбранный месяц.')}`,
    button(salary.expected === null ? 'Задать сумму' : 'Изменить сумму', 'salary-expected', { glyph: 'edit' }))}
    ${panel('Выручка маркетплейсов', `<dl class="stats">
      <div><dt>Маркетплейс 1</dt><dd>${pretty(summary.revenue[0])}</dd></div>
      <div><dt>Маркетплейс 2</dt><dd>${pretty(summary.revenue[1])}</dd></div>
      <div><dt>Начислено (2%)</dt><dd>${pretty(summary.accrued)}</dd></div>
      <div><dt>Выплачено за этот месяц</dt><dd>${pretty(summary.periodPaid)}</dd></div>
      <div><dt>К выплате</dt><dd class="positive">${pretty(summary.outstanding)}</dd></div>
    </dl>`, button('Ввести выручку', 'revenue', { glyph: 'edit' }))}
    ${panel('Поступления процентов по датам выплат', transactionList(commissions, 'Добавьте выплату процентов.'))}`;
}

function debtsPage() {
  const debts = state.debts.map(debt => ({ debt, ...debtSummary(debt, state.payments) }));
  const total = debts.reduce((sum, row) => sum + row.remaining, 0);
  const overdue = debts.reduce((sum, row) => sum + row.overdue, 0);
  return `
    ${hero('Осталось получить по долгам', total, [['Просрочено', overdue], ['Уже погашено', debts.reduce((sum, row) => sum + row.paid, 0)]], 'debts', 'peach-hero')}
    ${debts.length ? `<div class="debt-grid">${debts.map(({ debt, remaining, next, dueAmount, overdue }) =>
      panel(escape(debt.name), `<div class="debt-body">
        <dl class="stats">
          <div><dt>Остаток долга</dt><dd>${pretty(remaining)}</dd></div>
          <div><dt>Просрочено</dt><dd class="${overdue ? 'warning' : ''}">${pretty(overdue)}</dd></div>
          <div><dt>${next ? formatDate(next, longDate) : 'Статус'}</dt><dd>${next ? pretty(dueAmount) : 'Погашен'}</dd></div>
        </dl>
        ${remaining ? `<button type="button" class="button secondary" data-action="payment" data-debt="${debt.id}">${icon('plus')}<span>Записать платёж</span></button>` : ''}
      </div>`, button('', 'debt', { id: debt.id, glyph: 'edit', style: 'icon-button', title: 'Изменить долг' }))
    ).join('')}</div>` : panel('Мои долги', blank('debts', 'Долгов пока нет', 'Добавьте сумму долга, размер платежа и дату первого платежа.'))}
    ${panel('История платежей', transactionList(state.payments.map(row => ({ ...row, type: 'payment' })), 'Здесь будут записанные платежи.'))}`;
}

function cashPage() {
  const sum = type => state.cash.reduce((total, item) => total + (item.type === type ? item.amount : 0), 0);
  return `
    ${hero('Остаток наличных компании', cashBalance(state), [['Всего получено', sum('in')], ['Всего выдано', sum('out')]], 'cash', 'blue-hero')}
    ${panel('Начальный остаток', `<div class="opening"><strong>${pretty(state.opening)}</strong><p>Введите сумму наличных на момент начала учёта.</p></div>`, button('Изменить', 'opening', { glyph: 'edit' }))}
    ${panel('Движение наличных', transactionList(state.cash, 'Добавьте получение наличных или оплату из кассы.'))}`;
}

function settingsPage() {
  return `<div class="settings-grid">
    ${panel('Данные на устройстве', `<div class="settings-body">
      <span class="glyph mint">${icon('lock')}</span><p>Записи хранятся в базе браузера на этом устройстве. Сервер получает запросы за файлами приложения. Финансовые записи остаются в браузере.</p>
      <p>Перед сменой устройства или очисткой данных сайта сохраните резервную копию.</p>
    </div>`)}
    ${panel('Резервная копия', `<div class="settings-body"><p>Копия защищена паролем. Она нужна для переноса и восстановления всех записей.</p>
      <div class="settings-actions">
        ${button('Скачать копию', 'export', { glyph: 'download', style: 'primary' })}
        ${button('Восстановить', 'import', { glyph: 'upload' })}
      </div></div>`)}
    ${panel('На экране iPhone', '<div class="settings-body"><p>Откройте приложение в Safari, нажмите «Поделиться» и выберите «На экран Домой». Начинайте вести учёт из созданной иконки. Если записи уже внесены в Safari, перенесите их через резервную копию.</p></div>')}
  </div>`;
}

function render() {
  const route = currentRoute();
  document.querySelector('#navigation').innerHTML = Object.keys(labels)
    .map(key => navLink(key, route)).join('');
  document.querySelector('#settings-link').innerHTML = navLink('settings', route);
  const page = { overview, income: incomePage, debts: debtsPage, cash: cashPage, settings: settingsPage }[route];
  screen.innerHTML = head(route) + page();
  screen.setAttribute('aria-busy', 'false');
}

function notice(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3600);
}

const defaultDate = () => {
  const now = today();
  return selectedMonth < now.slice(0, 7) ? `${selectedMonth}-${monthEnd(selectedMonth)}` : now;
};
const field = (label, input) => `<label class="field"><span>${label}</span>${input}</label>`;
const amountField = (label, name = 'amount', value) => field(label, `<input name="${name}" inputmode="decimal" placeholder="0,00" value="${fieldAmount(value)}" maxlength="24" required>`);
const dateField = (label, value, future = false) => field(label, `<input name="date" type="date" value="${value}" min="2000-01-01" max="${future ? '2099-12-31' : today()}" required>`);
const periodField = period => field('За какой месяц',
  `<input type="month" name="period" value="${period}" required min="2000-01" max="2099-12">`);
const noteField = value => field('Комментарий (необязательно)', `<input name="note" maxlength="180" value="${escape(value ?? '')}" placeholder="Детали операции">`);

function showDialog(title, body) {
  dialog.innerHTML = `<div class="dialog-inner"><header><h2 id="dialog-title">${title}</h2>${button('', 'close', { glyph: 'close', style: 'icon-button', title: 'Закрыть' })}</header>${body}</div>`;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector('input, select, button').focus();
}

function showForm(type, id, debtId) {
  const fromSalaryMonth = type === 'salary-for-month' && selectedMonth !== today().slice(0, 7);
  if (type === 'salary-for-month') type = 'salary';
  const collection = { salary: 'income', commission: 'income', in: 'cash', out: 'cash', payment: 'payments', debt: 'debts' }[type];
  const row = id ? state[collection].find(item => item.id === id) : null;
  if (id && !row) return notice('Эта запись уже удалена.');
  const transactionFields = (date = today()) => amountField('Сумма', 'amount', row?.amount) +
    dateField('Дата операции', row?.date ?? date);
  const debtOptions = state.debts.filter(debt => debt.id === row?.debtId || debtSummary(debt, state.payments).remaining > 0);
  if (type === 'payment' && !debtOptions.length) {
    if (dialog.open) dialog.close();
    notice('Сначала добавьте долг с непогашенным остатком.');
    return;
  }
  const options = debtOptions.map(debt => `<option value="${debt.id}" ${debt.id === (row?.debtId ?? debtId) ? 'selected' : ''}>${escape(debt.name)}</option>`).join('');
  const salaryDate = row?.date ?? today();
  const salaryMonth = type === 'salary' && row ? salaryPeriod(row)
    : fromSalaryMonth ? selectedMonth : suggestedSalaryPeriod(salaryDate);
  const forms = {
    salary: ['Выплата зарплаты', amountField('Сумма выплаты', 'amount', row?.amount) +
      dateField('Фактическая дата выплаты', salaryDate) + periodField(salaryMonth) + noteField(row?.note)],
    'salary-expected': ['Ожидаемая зарплата', `<p class="form-hint">${formatMonth(selectedMonth)}. Укажите общую сумму за месяц, включая аванс.</p>` +
      field('Сумма за месяц', `<input name="amount" inputmode="decimal" placeholder="0,00" value="${fieldAmount(state.salaryExpected?.[selectedMonth])}" maxlength="24">`) +
      '<p class="form-hint">Чтобы убрать ожидаемую сумму, оставьте поле пустым.</p>'],
    commission: ['Выплата процентов', transactionFields(defaultDate()) + periodField(row?.period ?? selectedMonth) + noteField(row?.note)],
    revenue: ['Выручка за месяц', `<p class="form-hint">${formatMonth(selectedMonth)}. Проценты начисляются по ставке 2%.</p>` +
      amountField('Маркетплейс 1', 'first', state.revenues[selectedMonth]?.[0] ?? 0) +
      amountField('Маркетплейс 2', 'second', state.revenues[selectedMonth]?.[1] ?? 0)],
    debt: [row ? 'Изменить долг' : 'Добавить долг',
      field('Имя или название', `<input name="name" maxlength="60" required value="${escape(row?.name ?? '')}" placeholder="Кто вам должен">`) +
      amountField('Сумма долга', 'principal', row?.principal) +
      amountField('Ежемесячный платёж', 'installment', row?.installment) +
      dateField('Дата первого платежа', row?.first ?? today(), true)],
    payment: ['Платёж по долгу', field('Долг', `<select name="debtId" required>${options}</select>`) +
      transactionFields() + noteField(row?.note)],
    in: ['Приход в кассу', transactionFields() + noteField(row?.note)],
    out: ['Расход из кассы', transactionFields() + noteField(row?.note)],
    opening: ['Начальный остаток', amountField('Наличные на момент начала учёта', 'amount', state.opening)],
    export: ['Скачать резервную копию', '<p class="form-hint">Запомните пароль. Он понадобится для восстановления.</p>' +
      field('Пароль копии', '<input type="password" name="password" minlength="8" required autocomplete="new-password">') +
      field('Повторите пароль', '<input type="password" name="repeat" minlength="8" required autocomplete="new-password">')],
    import: ['Восстановить из копии', field('Файл резервной копии', '<input type="file" name="backup" accept=".rovno,application/json" required>') +
      field('Пароль копии', '<input type="password" name="password" required autocomplete="current-password">') +
      '<label class="checkbox"><input type="checkbox" name="replace" required><span>Заменить текущие записи данными из файла</span></label>']
  };
  if (!Object.hasOwn(forms, type)) return;
  const [title, fields] = forms[type];
  activeForm = { type, id, collection, month: selectedMonth, suggestPeriod: type === 'salary' && !row && !fromSalaryMonth };
  const submitLabel = { export: 'Скачать', import: 'Восстановить' }[type] ?? 'Сохранить';
  showDialog(title, `<form id="editor">${fields}<p class="form-error" role="alert"></p>
    <div class="form-actions">${row ? button('Удалить', 'delete', { style: 'danger' }) : ''}
      <button class="button primary" type="submit">${submitLabel}</button></div></form>`);
}

function chooser(action) {
  const options = {
    choose: ['salary', 'commission', 'revenue', 'payment', 'debt', 'in', 'out'],
    'choose-income': ['salary', 'commission', 'revenue'],
    'choose-cash': ['in', 'out']
  }[action];
  const additional = { revenue: ['Выручка маркетплейсов', 'income', 'blue'], debt: ['Новый долг', 'debts', 'peach'] };
  showDialog('Что добавить?', `<div class="choice-list">${options.map(type => {
    const [label, glyph, theme] = transactions[type] ?? additional[type];
    return `<button type="button" class="transaction" data-action="${type}">
      <span class="glyph ${theme}">${icon(glyph)}</span><span class="row-copy"><strong>${label}</strong></span>${icon('next')}
    </button>`;
  }).join('')}</div>`);
}

async function commit(change) {
  state = await changeState(db, change);
  broadcast?.postMessage('changed');
  render();
}

function positiveAmount(data, name) {
  const value = moneyInput(data.get(name));
  if (value <= 0) throw new Error('Сумма должна быть больше нуля.');
  return value;
}

function updateRecord(current, form, data) {
  const { type, id, collection, month } = form;
  if (type === 'salary-expected') {
    const amount = data.get('amount').trim();
    const expected = current.salaryExpected ??= {};
    if (amount) expected[month] = moneyInput(amount);
    else delete expected[month];
    return current;
  }
  if (type === 'revenue') {
    current.revenues[month] = [moneyInput(data.get('first')), moneyInput(data.get('second'))];
    return current;
  }
  if (type === 'opening') {
    current.opening = moneyInput(data.get('amount'));
    return current;
  }

  const rows = current[collection];
  const index = id ? rows.findIndex(item => item.id === id) : -1;
  if (id && index < 0) throw new Error('Эта запись уже удалена.');
  const row = { id: id ?? crypto.randomUUID() };
  const date = data.get('date');
  if (type === 'debt') {
    const name = data.get('name').trim();
    if (!name) throw new Error('Укажите название долга.');
    const principal = positiveAmount(data, 'principal');
    const installment = positiveAmount(data, 'installment');
    if (installment > principal) throw new Error('Ежемесячный платёж превышает сумму долга.');
    const paid = current.payments.reduce((sum, item) => sum + (item.debtId === id ? item.amount : 0), 0);
    if (paid > principal) throw new Error('Сумма долга меньше уже полученных платежей.');
    Object.assign(row, { name, principal, installment, first: date });
  } else {
    Object.assign(row, { date, amount: positiveAmount(data, 'amount'), note: data.get('note').trim() });
    if (type === 'payment') {
      const debt = current.debts.find(item => item.id === data.get('debtId'));
      if (!debt) throw new Error('Этот долг уже удалён.');
      const paid = current.payments.reduce((sum, item) => sum + (item.id !== id && item.debtId === debt.id ? item.amount : 0), 0);
      if (row.amount > debt.principal - paid) throw new Error('Платёж превышает остаток долга.');
      row.debtId = debt.id;
    } else {
      row.type = type;
      if (type === 'salary' || type === 'commission') {
        row.period = data.get('period');
        if (!validMonth(row.period)) throw new Error('Укажите месяц в формате ГГГГ-ММ.');
      }
    }
  }
  if (index >= 0) rows[index] = row;
  else rows.push(row);
  return current;
}

function downloadBackup(content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `rovno-${today()}.rovno`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function submitEditor(form) {
  if (saving) return;
  saving = true;
  const submit = form.querySelector('[type=submit]');
  const error = form.querySelector('.form-error');
  const data = new FormData(form);
  submit.disabled = true;
  error.textContent = '';
  try {
    let message = 'Сохранено';
    if (activeForm.type === 'export') {
      if (data.get('password') !== data.get('repeat')) throw new Error('Пароли не совпадают.');
      downloadBackup(await encryptBackup(await readState(db), data.get('password')));
      message = 'Резервная копия подготовлена';
    } else if (activeForm.type === 'import') {
      const imported = await decryptBackup(data.get('backup'), data.get('password'));
      await commit(() => imported);
      message = 'Записи восстановлены';
    } else {
      await commit(current => updateRecord(current, activeForm, data));
    }
    dialog.close();
    notice(message);
  } catch (failure) {
    error.textContent = failure instanceof Error ? failure.message : 'Операцию не удалось завершить. Попробуйте ещё раз.';
  } finally {
    submit.disabled = false;
    saving = false;
  }
}

function confirmDelete() {
  if (activeForm.collection === 'debts' && state.payments.some(row => row.debtId === activeForm.id)) {
    dialog.querySelector('.form-error').textContent = 'Сначала удалите связанные платежи.';
    return;
  }
  showDialog('Удалить запись?', `<p class="form-hint">Запись будет удалена из локальной базы.</p><p class="form-error" role="alert"></p>
    <div class="form-actions">${button('Отмена', 'cancel-delete')}${button('Удалить', 'do-delete', { style: 'danger' })}</div>`);
}

async function deleteRecord() {
  saving = true;
  const { collection, id } = activeForm;
  try {
    await commit(current => {
      if (collection === 'debts' && current.payments.some(row => row.debtId === id)) throw new Error('Сначала удалите связанные платежи.');
      current[collection] = current[collection].filter(row => row.id !== id);
      return current;
    });
    dialog.close();
    notice('Запись удалена');
  } catch (error) {
    dialog.querySelector('.form-error').textContent = error.message || 'Удалить запись не удалось.';
  } finally {
    saving = false;
  }
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger || !state || saving) return;
  const { action, id, debt } = trigger.dataset;
  if (action === 'previous' || action === 'next') {
    const month = monthOffset(selectedMonth, action === 'previous' ? -1 : 1);
    if (validMonth(month)) {
      selectedMonth = month;
      render();
      screen.querySelector(`[data-action="${action}"]`).focus({ preventScroll: true });
    }
  } else if (action.startsWith('choose')) chooser(action);
  else if (action === 'close') dialog.close();
  else if (action === 'delete') confirmDelete();
  else if (action === 'cancel-delete') showForm(activeForm.type, activeForm.id);
  else if (action === 'do-delete') void deleteRecord();
  else showForm(action, id, debt);
});

dialog.addEventListener('cancel', event => {
  if (saving) event.preventDefault();
});
dialog.addEventListener('change', ({ target }) => {
  if (!activeForm?.suggestPeriod) return;
  if (target.name === 'period') activeForm.suggestPeriod = false;
  if (target.name === 'date' && target.value) {
    target.form.elements.period.value = suggestedSalaryPeriod(target.value);
  }
});
dialog.addEventListener('submit', event => {
  event.preventDefault();
  void submitEditor(event.target);
});
window.addEventListener('hashchange', () => {
  if (!state) return;
  render();
  window.scrollTo(0, 0);
});

try {
  db = await openDatabase();
  state = await readState(db);
  render();
  broadcast?.addEventListener('message', async () => {
    try {
      state = await readState(db);
      render();
    } catch {
      notice('Не удалось обновить записи из другой вкладки.');
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render();
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => notice('Офлайн-запуск недоступен. Записи по-прежнему сохраняются локально.'));
  }
} catch {
  screen.setAttribute('aria-busy', 'false');
  screen.innerHTML = '<div class="panel section-panel error-state"><h1>Локальная база недоступна</h1><p>Проверьте, разрешено ли этому сайту хранить данные, и перезагрузите страницу.</p></div>';
}
