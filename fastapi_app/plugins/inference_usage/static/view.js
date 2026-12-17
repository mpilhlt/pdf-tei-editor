/**
 * Inference Usage plugin page: loads the usage report of the selected period and user from
 * `/api/plugins/inference-usage/usage` and renders it. Requests to /api/plugins/ are authenticated
 * by the plugin session cookie, which the server sets when the application opens this page.
 */

/**
 * @typedef {object} UsageRow
 * @property {string} provider_id
 * @property {string} provider_label
 * @property {string} model_id
 * @property {string} mode - text, image or pdf
 * @property {number} requests
 * @property {number} failed
 * @property {number} images
 * @property {number} prompt_tokens
 * @property {number} completion_tokens
 * @property {number} total_tokens
 * @property {number} without_tokens - Requests whose service reported no token counts
 */

/**
 * @typedef {object} RateLimitRow
 * @property {string} provider_id
 * @property {string} provider_label
 * @property {string} model_id
 * @property {boolean} own_key
 * @property {Record<string, string>} headers
 * @property {string} updated_at
 */

/**
 * @typedef {object} UsageReport
 * @property {'month'|'year'|'total'} period
 * @property {string|null} since
 * @property {string} user - Username, or `*` for all users
 * @property {string[]} users - Users with recorded calls (admins only)
 * @property {UsageRow[]} rows
 * @property {RateLimitRow[]} rate_limits
 */

const ALL_USERS = '*';

/** Modes of inference with a translated name */
const MODES = ['text', 'image', 'pdf'];

const { t } = pteI18n;

const periodSelect = /** @type {HTMLSelectElement} */ (document.getElementById('period'));
const userSelect = /** @type {HTMLSelectElement} */ (document.getElementById('user'));
const userControl = /** @type {HTMLElement} */ (document.getElementById('user-control'));
const sinceLabel = /** @type {HTMLElement} */ (document.getElementById('since'));
const errorBox = /** @type {HTMLElement} */ (document.getElementById('error'));
const usageBody = /** @type {HTMLTableSectionElement} */ (document.querySelector('#usage-table tbody'));
const usageNote = /** @type {HTMLElement} */ (document.getElementById('usage-note'));
const rateLimitBody = /** @type {HTMLTableSectionElement} */ (document.querySelector('#rate-limit-table tbody'));

/** @type {Intl.NumberFormat} set when the catalogs are loaded, in the page's locale */
let numberFormat = new Intl.NumberFormat('en');

/**
 * @param {string} tag
 * @param {string} text
 * @param {string} [className]
 * @returns {HTMLElement}
 */
function cell(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

/**
 * @param {HTMLTableSectionElement} body
 * @param {number} columns
 * @param {string} text
 */
function emptyRow(body, columns, text) {
  const row = body.insertRow();
  const td = /** @type {HTMLTableCellElement} */ (cell('td', text, 'muted'));
  td.colSpan = columns;
  row.appendChild(td);
}

/**
 * @param {UsageRow[]} rows
 */
function renderUsage(rows) {
  usageBody.replaceChildren();
  if (rows.length === 0) {
    emptyRow(usageBody, 9, t('plugin.inference-usage:usage.empty'));
    usageNote.textContent = '';
    return;
  }
  /** @type {Array<keyof UsageRow>} */
  const numbers = ['requests', 'failed', 'images', 'prompt_tokens', 'completion_tokens', 'total_tokens'];
  const sums = Object.fromEntries(numbers.map(key => [key, 0]));
  let withoutTokens = 0;
  for (const row of rows) {
    const tr = usageBody.insertRow();
    tr.append(cell('td', row.provider_label), cell('td', row.model_id), cell('td', MODES.includes(row.mode) ? t(`plugin.inference-usage:modes.${row.mode}`) : row.mode));
    for (const key of numbers) {
      tr.appendChild(cell('td', numberFormat.format(/** @type {number} */ (row[key])), 'number'));
      sums[key] += /** @type {number} */ (row[key]);
    }
    withoutTokens += row.without_tokens;
  }
  if (rows.length > 1) {
    const tr = usageBody.insertRow();
    tr.className = 'total';
    tr.append(cell('td', t('plugin.inference-usage:usage.total')), cell('td', ''), cell('td', ''));
    for (const key of numbers) {
      tr.appendChild(cell('td', numberFormat.format(sums[key]), 'number'));
    }
  }
  usageNote.textContent = withoutTokens > 0
    ? t('plugin.inference-usage:usage.without_tokens', { count: withoutTokens, number: numberFormat.format(withoutTokens) })
    : '';
}

/**
 * @param {RateLimitRow[]} rows
 */
function renderRateLimits(rows) {
  rateLimitBody.replaceChildren();
  if (rows.length === 0) {
    emptyRow(rateLimitBody, 5, t('plugin.inference-usage:rate_limits.empty'));
    return;
  }
  for (const row of rows) {
    const tr = rateLimitBody.insertRow();
    const headers = Object.entries(row.headers).map(([name, value]) => `${name}: ${value}`).join('\n');
    tr.append(
      cell('td', row.provider_label),
      cell('td', row.model_id),
      cell('td', row.own_key ? t('plugin.inference-usage:rate_limits.own_key') : t('plugin.inference-usage:rate_limits.shared')),
      cell('td', headers, 'headers'),
      cell('td', new Date(row.updated_at).toLocaleString(pteI18n.locale))
    );
  }
}

/**
 * @param {UsageReport} report
 */
function renderUsers(report) {
  if (report.users.length === 0 && userControl.hidden) return;
  userControl.hidden = false;
  const selected = report.user;
  const names = [ALL_USERS, ...report.users];
  if (!names.includes(selected)) names.push(selected);
  userSelect.replaceChildren(...names.map(name => {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name === ALL_USERS ? t('plugin.inference-usage:all_users') : name;
    option.selected = name === selected;
    return option;
  }));
}

async function load() {
  errorBox.textContent = '';
  const params = new URLSearchParams({ period: periodSelect.value });
  if (!userControl.hidden && userSelect.value) params.set('user', userSelect.value);
  try {
    const response = await fetch(`/api/plugins/inference-usage/usage?${params}`);
    if (!response.ok) {
      const error = await response.json().catch(() => ({ detail: response.statusText }));
      throw new Error(error.detail || response.statusText);
    }
    /** @type {UsageReport} */
    const report = await response.json();
    renderUsers(report);
    sinceLabel.textContent = report.since ? t('plugin.inference-usage:since', { date: new Date(report.since).toLocaleDateString(pteI18n.locale) }) : '';
    renderUsage(report.rows);
    renderRateLimits(report.rate_limits);
  } catch (error) {
    errorBox.textContent = t('plugin.inference-usage:load_failed', { error: /** @type {Error} */ (error).message });
  }
}

periodSelect.addEventListener('change', load);
userSelect.addEventListener('change', load);
await pteI18n.ready;
numberFormat = new Intl.NumberFormat(pteI18n.locale);
load();
