export const limit = 100_000_000_000_00;
export const emptyState = () => ({ version: 1, revenues: {}, salaryExpected: {}, income: [], debts: [], payments: [], cash: [], opening: 0 });

export function today() {
  const date = new Date();
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function monthOffset(month, offset) {
  const [year, index] = month.split('-').map(Number);
  const position = year * 12 + index - 1 + offset;
  return `${String(Math.floor(position / 12)).padStart(4, '0')}-${String(position % 12 + 1).padStart(2, '0')}`;
}

export function monthEnd(month) {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index, 0)).getUTCDate();
}

export function moneyInput(value) {
  const normalized = value.trim().replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error('Введите сумму с точностью до двух знаков после запятой.');
  const [whole, cents = ''] = normalized.split('.');
  const amount = Number(whole) * 100 + Number(cents.padEnd(2, '0'));
  if (!Number.isSafeInteger(amount) || amount > limit) throw new Error('Сумма слишком большая.');
  return amount;
}

export function incomeSummary(state, month) {
  const revenue = state.revenues[month] ?? [0, 0];
  const received = state.income.filter(item => item.date.startsWith(month));
  const sum = (rows, type) => rows.reduce((total, item) => total + (item.type === type ? item.amount : 0), 0);
  const salary = sum(received, 'salary');
  const commission = sum(received, 'commission');
  const accrued = Math.round((revenue[0] + revenue[1]) / 50);
  const periodPaid = sum(state.income.filter(item => item.period === month), 'commission');
  return { revenue, salary, commission, accrued, periodPaid, outstanding: Math.max(0, accrued - periodPaid), total: salary + commission };
}

export function suggestedSalaryPeriod(date) {
  const month = date.slice(0, 7);
  const previous = monthOffset(month, -1);
  return Number(date.slice(8)) < 20 && validMonth(previous) ? previous : month;
}

export function salaryPeriod(payment) {
  return payment.period ?? (payment.date.endsWith('-05') ? suggestedSalaryPeriod(payment.date) : payment.date.slice(0, 7));
}

export function salarySummary(state, month) {
  const payments = state.income.filter(item => item.type === 'salary' && salaryPeriod(item) === month);
  const expected = state.salaryExpected?.[month] ?? null;
  const paid = payments.reduce((total, item) => total + item.amount, 0);
  return { payments, expected, paid, remaining: expected === null ? null : Math.max(0, expected - paid) };
}

export function debtSummary(debt, payments, asOf = today()) {
  const paid = payments.reduce((total, item) => total + (item.debtId === debt.id && item.date <= asOf ? item.amount : 0), 0);
  const firstMonth = debt.first.slice(0, 7);
  const cutoffMonth = asOf.slice(0, 7);
  const [firstYear, firstIndex] = firstMonth.split('-').map(Number);
  const [cutoffYear, cutoffIndex] = cutoffMonth.split('-').map(Number);
  const preferredDay = Number(debt.first.slice(8));
  const dateForMonth = month => `${month}-${String(Math.min(preferredDay, monthEnd(month))).padStart(2, '0')}`;
  const months = Math.max(0, (cutoffYear - firstYear) * 12 + cutoffIndex - firstIndex +
    Number(dateForMonth(cutoffMonth) < asOf));
  const overdue = Math.max(0, Math.min(debt.principal, months * debt.installment) - paid);
  const remaining = Math.max(0, debt.principal - paid);
  const firstUnpaid = Math.floor(paid / debt.installment);
  const next = remaining > 0 ? dateForMonth(monthOffset(firstMonth, firstUnpaid)) : null;
  const dueAmount = remaining > 0 ? Math.min(remaining, debt.installment - paid % debt.installment) : 0;
  return { paid, remaining, overdue, next, dueAmount };
}

export const cashBalance = state => state.cash.reduce((total, item) => total + (item.type === 'in' ? item.amount : -item.amount), state.opening);

const requestResult = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function openDatabase() {
  const request = indexedDB.open('rovno-finances', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('local');
  return requestResult(request);
}

export async function readState(database) {
  const store = database.transaction('local').objectStore('local');
  return (await requestResult(store.get('finance'))) ?? emptyState();
}

export function changeState(database, change) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('local', 'readwrite');
    const store = transaction.objectStore('local');
    const request = store.get('finance');
    let result;
    let failure;
    request.onsuccess = () => {
      try {
        result = change(request.result ?? emptyState());
        store.put(result, 'finance');
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.onabort = () => reject(failure ?? transaction.error ?? new Error('Изменения не сохранены.'));
    transaction.oncomplete = () => resolve(result);
  });
}

export function validMonth(value) {
  return typeof value === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
}

function validDate(value) {
  return typeof value === 'string' && validMonth(value.slice(0, 7)) &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(8)) >= 1 &&
    Number(value.slice(8)) <= monthEnd(value.slice(0, 7));
}

function validate(state) {
  const amount = (value, min = 0) => Number.isSafeInteger(value) && value >= min && value <= limit;
  const text = (value, max) => typeof value === 'string' && value.length <= max;
  const id = value => typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value);
  const rows = (items, check) => Array.isArray(items) && items.every(item => item && id(item.id) && check(item)) &&
    new Set(items.map(item => item.id)).size === items.length;
  const transaction = item => validDate(item.date) && amount(item.amount, 1) && text(item.note, 180);
  const monthly = (values, check) => values && typeof values === 'object' && !Array.isArray(values) &&
    Object.entries(values).every(([month, value]) => validMonth(month) && check(value));
  if (!(state?.version === 1 && amount(state.opening) &&
    monthly(state.revenues, pair => Array.isArray(pair) && pair.length === 2 && pair.every(value => amount(value))) &&
    (state.salaryExpected === undefined || monthly(state.salaryExpected, value => amount(value))) &&
    rows(state.income, item => transaction(item) &&
      ((item.type === 'salary' && (item.period === undefined || validMonth(item.period))) ||
        (item.type === 'commission' && validMonth(item.period)))) &&
    rows(state.debts, debt => text(debt.name, 60) && debt.name.trim() && validDate(debt.first) &&
      amount(debt.principal, 1) && amount(debt.installment, 1) && debt.installment <= debt.principal) &&
    rows(state.payments, item => transaction(item) && state.debts.some(debt => debt.id === item.debtId)) &&
    rows(state.cash, item => transaction(item) && ['in', 'out'].includes(item.type)))) {
    throw new Error('Файл содержит неподдерживаемые данные.');
  }
  for (const debt of state.debts) {
    const paid = state.payments.filter(item => item.debtId === debt.id).reduce((total, item) => total + item.amount, 0);
    if (paid > debt.principal) throw new Error('Сумма платежей в файле превышает сумму долга.');
  }
  return state;
}

const encoder = new TextEncoder();
const format = 'rovno-backup-v1';

function encodeBytes(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

const decodeBytes = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));

function backupKey(password, salt) {
  return crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
    .then(key => crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600_000, hash: 'SHA-256' },
      key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']));
}

export async function encryptBackup(state, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKey(password, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(format) },
    key, encoder.encode(JSON.stringify(state)));
  return JSON.stringify({ format, salt: encodeBytes(salt), iv: encodeBytes(iv), data: encodeBytes(new Uint8Array(ciphertext)) });
}

export async function decryptBackup(file, password) {
  if (file.size > 20_000_000) throw new Error('Файл резервной копии слишком большой.');
  let plaintext;
  try {
    const backup = JSON.parse(await file.text());
    if (backup.format !== format) throw new Error();
    const salt = decodeBytes(backup.salt);
    const iv = decodeBytes(backup.iv);
    if (salt.length !== 16 || iv.length !== 12) throw new Error();
    const key = await backupKey(password, salt);
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(format) },
      key, decodeBytes(backup.data));
  } catch {
    throw new Error('Не удалось открыть копию. Проверьте файл и пароль.');
  }
  return validate(JSON.parse(new TextDecoder().decode(plaintext)));
}
