import { countCalendarDays, dailyErrorRates, largestWeeklyRise, recentDateRange, selectUsage, sortServiceSummaries, summarize } from './metrics.js';

const byId = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat('en-US');
const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const axisPercent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const approximate = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 2 });
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const withYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const pageSize = 20;
const dayMs = 86_400_000;
const select = byId('service');
const rankPicker = byId('rank');
const periodPicker = byId('period');
const dayPicker = byId('record-day');
const trendPlot = byId('trend-plot');
const daily = byId('daily');
const comparison = byId('comparison');

let usage;
let snapshotRecords;
let filters;
let range;
let summaries;
let orderedServices;
let all;
let visible;
let chartDays;
let dailyRows;
let page = 0;

const asDate = (date) => new Date(date + 'T00:00:00Z');
const formatDay = (date) => day.format(asDate(date));
const formatRange = (format, start, end) => format.formatRange(asDate(start), asDate(end));
const displayRate = (rate) => rate === null ? '—' : percent.format(rate);
const displayCost = (cents) => cents === null ? '—' : currency.format(cents / 100);

function text(id, value) {
  byId(id).textContent = value;
}

function node(tag, content = '', className = '') {
  const element = document.createElement(tag);
  element.append(content);
  if (className) element.className = className;
  return element;
}

function cell(value, { heading = false, numeric = false, className = '' } = {}) {
  const element = node(heading ? 'th' : 'td', value, className);
  if (heading) element.scope = 'row';
  if (numeric) element.classList.add('numeric');
  return element;
}

function filterUrl({ service, days, rank, date }) {
  const url = new URL(location.href);
  for (const [name, value] of [
    ['service', service], ['days', days === 30 ? '' : days],
    ['rank', rank === 'rate' ? '' : rank], ['date', date],
  ]) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }
  return url;
}

function readFilters() {
  const params = new URLSearchParams(location.search);
  return {
    service: params.get('service') ?? '',
    days: Number(params.get('days') ?? 30),
    rank: params.get('rank') ?? 'rate',
    date: params.get('date') ?? '',
  };
}

function normalizeFilters({ service, days, rank, date }) {
  if (!usage.services.includes(service)) service = '';
  if (![7, 14, 30].includes(days)) days = 30;
  if (rank !== 'errors') rank = 'rate';

  const period = recentDateRange(usage.dateRange, days);
  const parsed = new Date(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < period.start || date > period.end
    || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) date = '';
  return { service, days, rank, date };
}

function renderNavigation() {
  const names = orderedServices.map(([service]) => service);
  select.replaceChildren(new Option('All services', ''), ...names.map((service) => new Option(service, service)));
  const links = ['', ...names].map((service) => {
    const link = node('a', node('span', service || 'All services', 'service-name'), 'service-link');
    link.dataset.service = service;
    if (!service) {
      link.classList.add('overview');
      return link;
    }
    const { total, records } = summaries.get(service);
    const value = filters.rank === 'rate' ? displayRate(total.errorRate)
      : records.length ? integer.format(total.errors) : '—';
    link.append(node('span', value, 'service-rate'));
    return link;
  });
  byId('service-links').replaceChildren(...links);
}

function syncNavigation() {
  const { service } = filters;
  select.value = service;
  rankPicker.value = filters.rank;
  periodPicker.querySelector('[value="' + filters.days + '"]').checked = true;

  for (const link of byId('service-links').children) {
    link.href = filterUrl({ ...filters, service: link.dataset.service });
    if (link.dataset.service === service) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const insightLink = byId('insight-link');
  const flaggedService = insightLink.dataset.service;
  byId('insight').hidden = !flaggedService || Boolean(service && service !== flaggedService);
  insightLink.hidden = Boolean(service);
  if (flaggedService) insightLink.href = filterUrl({ ...filters, service: flaggedService, date: '' });
}

function renderInsight() {
  const rise = largestWeeklyRise(usage.records, usage.services, usage.dateRange.end);
  if (!rise) return;
  const previousEnd = new Date(Date.parse(rise.currentStart) - dayMs).toISOString().slice(0, 10);
  const previousRange = formatRange(day, rise.start, previousEnd);
  const currentRange = formatRange(day, rise.currentStart, rise.end);
  text('insight-title', rise.service + ' error rate rose from ' + displayRate(rise.previous.errorRate)
    + ' to ' + displayRate(rise.current.errorRate));
  text('insight-impact', 'About ' + approximate.format(rise.excessErrors)
    + ' more errors than if the prior week’s rate had held.');
  text('insight-detail', previousRange + ' vs ' + currentRange + ' · +'
    + (rise.increase * 100).toFixed(2) + ' percentage points');
  const link = byId('insight-link');
  link.dataset.service = rise.service;
  link.textContent = 'Inspect ' + rise.service;
}

function renderTrend(records) {
  chartDays = dailyErrorRates(records, range.start, range.end);
  const peak = chartDays.reduce((highest, current) => {
    if (current.errorRate === null) return highest;
    return highest === null || current.errorRate > highest.errorRate ? current : highest;
  }, null);
  byId('trend-unavailable').hidden = Boolean(peak);
  byId('trend-note').hidden = !peak || chartDays.every(({ errorRate }) => errorRate !== null);
  text('trend-peak', peak ? 'Peak ' + displayRate(peak.errorRate) + ' on ' + formatDay(peak.date) : '');

  const high = Math.max(0.01, Math.ceil((peak?.errorRate ?? 0) * 100) / 100);
  const axisY = node('div', '', 'axis-y');
  axisY.append(...[high, high / 2, 0].map((value) => node('span', axisPercent.format(value))));
  const plot = node('div', '', 'plot');
  plot.setAttribute('role', 'group');
  plot.setAttribute('aria-label', 'Select a day to view its records');
  plot.style.setProperty('--count', chartDays.length);
  plot.append(...chartDays.map(({ date, errorRate }) => {
    const target = node('button', '', 'bar-target');
    const known = errorRate !== null;
    const description = formatDay(date) + ' · ' + (known ? displayRate(errorRate) : 'No measurable rate');
    target.type = 'button';
    target.dataset.date = date;
    target.title = description;
    target.setAttribute('aria-label', description + '. View records');
    target.setAttribute('aria-controls', 'daily');
    const bar = node('span', '', 'bar');
    bar.setAttribute('aria-hidden', 'true');
    if (known) bar.style.setProperty('--height', 100 * errorRate / high + '%');
    else bar.classList.add('gap');
    if (date === peak?.date) bar.classList.add('peak');
    target.append(bar);
    return target;
  }));
  const axisX = node('div', '', 'axis-x');
  axisX.append(node('span', formatDay(chartDays[0].date)));
  if (chartDays.length > 1) axisX.append(node('span', formatDay(chartDays.at(-1).date)));
  axisY.setAttribute('aria-hidden', 'true');
  axisX.setAttribute('aria-hidden', 'true');
  trendPlot.replaceChildren(axisY, plot, axisX);
  dayPicker.replaceChildren(new Option('All days', ''), ...chartDays.toReversed()
    .map(({ date }) => new Option(formatDay(date), date)));
}

function syncDayControls() {
  const { date } = filters;
  dayPicker.value = date;
  const current = chartDays.find((item) => item.date === date);
  text('day-status', current
    ? formatDay(date) + ' · ' + (current.errorRate === null ? 'No measurable rate' : displayRate(current.errorRate) + ' error rate')
    : '');
  const tabStop = date || chartDays.at(-1).date;
  for (const button of trendPlot.querySelectorAll('.bar-target')) {
    button.tabIndex = button.dataset.date === tabStop ? 0 : -1;
    button.setAttribute('aria-pressed', button.dataset.date === date);
  }
}

function renderDaily() {
  if (!daily.open) return;
  const start = page * pageSize;
  const end = Math.min(start + pageSize, dailyRows.length);
  byId('daily-empty').hidden = dailyRows.length > 0;
  byId('daily-scroll').hidden = !dailyRows.length;
  text('daily-empty', filters.date ? 'No records for ' + formatDay(filters.date) + '.' : 'No records in this period.');

  const rows = dailyRows.slice(start, end).map((record) => {
    const row = document.createElement('tr');
    row.append(
      cell(formatDay(record.date), { heading: true }),
      cell(record.service),
      cell(record.region),
      cell(integer.format(record.requests), { numeric: true }),
      cell(integer.format(record.errors), { numeric: true }),
      cell(displayRate(record.requests ? record.errors / record.requests : null), { numeric: true }),
      cell(record.p95_ms === null ? '—' : integer.format(record.p95_ms), { numeric: true }),
      cell(record.cost_usd === null ? '—' : currency.format(record.cost_usd), { numeric: true }),
    );
    return row;
  });
  byId('daily-rows').replaceChildren(...rows);
  byId('daily-scroll').scrollTop = 0;
  byId('pagination').hidden = dailyRows.length <= pageSize;
  text('page-range', end ? integer.format(start + 1) + '–' + integer.format(end) + ' of ' + integer.format(dailyRows.length) : '');
  byId('previous').setAttribute('aria-disabled', start === 0);
  byId('next').setAttribute('aria-disabled', end === dailyRows.length);
}

function renderComparison() {
  if (!comparison.open || byId('services-rows').children.length) return;
  const span = countCalendarDays(range.start, range.end);
  const rows = orderedServices.map(([service, { records, total }]) => {
    const row = document.createElement('tr');
    const cost = cell(displayCost(total.costCents), { numeric: true });
    if (total.costRows && total.costRows < records.length) cost.append(' ', node('span', 'Partial', 'partial'));
    row.append(
      cell(service, { heading: true }),
      cell(records.length ? integer.format(total.requests) : '—', { numeric: true }),
      cell(records.length ? integer.format(total.errors) : '—', { numeric: true }),
      cell(displayRate(total.errorRate), { numeric: true }),
      cost,
      cell(total.days + ' / ' + span, { numeric: true, className: total.days < span ? 'partial' : '' }),
    );
    return row;
  });
  byId('services-rows').replaceChildren(...rows);
}

function renderView() {
  const { service } = filters;
  visible = summaries.get(service) ?? all;
  const { records, total } = visible;
  const span = countCalendarDays(range.start, range.end);
  text('view-title', service || 'All services');
  text('view-coverage', total.days === span
    ? integer.format(total.days) + (total.days === 1 ? ' day reported' : ' days reported')
    : integer.format(total.days) + ' of ' + integer.format(span) + ' days reported');
  byId('view-coverage').classList.toggle('incomplete', total.days < span);
  text('requests', integer.format(total.requests));
  text('error-rate', displayRate(total.errorRate));
  text('error-detail', total.requests ? integer.format(total.errors) + ' errors' : 'No requests recorded');
  text('cost', displayCost(total.costCents));
  const partial = total.costRows > 0 && total.costRows < records.length;
  text('cost-detail', !total.costRows ? 'Cost unavailable' : partial
    ? 'Partial · ' + integer.format(total.costRows) + ' of ' + integer.format(records.length) + ' priced'
    : '');
  byId('cost-detail').classList.toggle('partial', partial);
  renderTrend(records);
}

function renderQuality({ records, services, dateRange, quality }) {
  const notes = [];
  if (quality.invalidRows) notes.push('Skipped ' + quality.invalidRows + ' records with invalid dates, labels, or counts.');
  if (quality.duplicates) notes.push('Removed ' + quality.duplicates + (quality.duplicates === 1 ? ' duplicate record.' : ' duplicate records.'));
  for (const issue of quality.conflicts) {
    const label = issue.service + ' on ' + formatDay(issue.date);
    notes.push(issue.keptCanonical
      ? 'Kept the record originally labeled ' + label + ' and excluded the conflicting row.'
      : 'Excluded conflicting records for ' + label + '.');
  }
  if (quality.missingLatency) {
    notes.push('Latency is unavailable for ' + quality.missingLatency + ' records. Their counts and valid costs are included.');
  }
  for (const issue of quality.excludedCosts) {
    const label = issue.service + ' on ' + formatDay(issue.date);
    notes.push(issue.amount !== null && issue.amount < 0
      ? 'Excluded an unverified ' + currency.format(issue.amount) + ' charge for ' + label + '. Its traffic and errors are included.'
      : 'Cost is unavailable for ' + label + '.');
  }
  if (dateRange) {
    const observedDates = [...new Set(records.map((row) => row.date))];
    const unreported = countCalendarDays(dateRange.start, dateRange.end) - observedDates.length;
    if (unreported) notes.push('No services reported on ' + unreported + ' days in this snapshot.');
    for (const service of services) {
      const dates = new Set(selectUsage(records, service).map((row) => row.date));
      const missing = observedDates.filter((date) => !dates.has(date));
      if (!missing.length) continue;
      const when = missing.length <= 3 ? missing.map(formatDay).join(', ') : missing.length + ' of the observed days';
      notes.push(service + ' has no records on ' + when + '.');
    }
  }
  byId('quality-notes').replaceChildren(...notes.map((note) => node('li', note)));
  text('quality-count', integer.format(notes.length));
  byId('quality').hidden = !notes.length;
}

function applyFilters(input, push = false) {
  const next = normalizeFilters(input);
  const periodChanged = next.days !== filters?.days;
  const viewChanged = periodChanged || next.service !== filters?.service;
  const orderChanged = periodChanged || next.rank !== filters?.rank;
  const dateChanged = next.date !== filters?.date;
  if (!viewChanged && !orderChanged && !dateChanged) return;

  filters = next;
  if (push) history.pushState(null, '', filterUrl(filters));

  if (periodChanged) {
    range = recentDateRange(usage.dateRange, filters.days);
    const records = snapshotRecords.filter(({ date }) => date >= range.start && date <= range.end);
    all = { records, total: summarize(records) };
    summaries = new Map(usage.services.map((service) => {
      const rows = selectUsage(records, service);
      return [service, { records: rows, total: summarize(rows) }];
    }));
    text('date-range', formatRange(withYear, range.start, range.end));
  }
  if (orderChanged) {
    orderedServices = sortServiceSummaries(summaries, filters.rank);
    renderNavigation();
    byId('services-rows').replaceChildren();
    const sortHeaders = [['compare-errors', 'errors'], ['compare-rate', 'rate']];
    for (const [id, method] of sortHeaders) {
      const header = byId(id);
      if (method === filters.rank) header.setAttribute('aria-sort', 'descending');
      else header.removeAttribute('aria-sort');
    }
    renderComparison();
  }

  syncNavigation();
  if (viewChanged) renderView();
  if (viewChanged || dateChanged) {
    page = 0;
    dailyRows = filters.date ? visible.records.filter(({ date }) => date === filters.date) : visible.records;
    const count = integer.format(dailyRows.length);
    text('row-count', filters.date ? formatDay(filters.date) + ' · ' + count : count);
    text('filter-status', (filters.service || 'All services') + ', ' + count + ' daily records.');
    syncDayControls();
    if (dateChanged && filters.date) daily.open = true;
    renderDaily();
  }
}

function chooseDay(date) {
  applyFilters({ ...filters, date }, true);
  if (date) daily.open = true;
}

async function load() {
  byId('state').hidden = false;
  byId('retry').hidden = true;
  text('state-message', 'Loading usage data…');
  try {
    const source = document.querySelector('meta[name="usage-source"]').content;
    const response = await fetch(source);
    if (!response.ok) throw new Error('Usage API returned ' + response.status);
    usage = await response.json();
    renderQuality(usage);
    if (!usage.records.length) {
      text('state-message', 'There are no usable usage records in this snapshot.');
      return;
    }

    snapshotRecords = usage.records.toSorted((a, b) => b.date.localeCompare(a.date));
    renderInsight();
    applyFilters(readFilters());
    byId('period-tools').hidden = false;
    byId('state').hidden = true;
    byId('dashboard').hidden = false;
  } catch {
    text('state-message', 'Usage data could not be loaded.');
    byId('retry').hidden = false;
  }
}

byId('dashboard').addEventListener('click', (event) => {
  const link = event.target.closest('a[data-service]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const isAlert = link.id === 'insight-link';
  applyFilters({ ...filters, service: link.dataset.service, date: isAlert ? '' : filters.date }, true);
  if (isAlert) byId('view-title').focus();
});
window.addEventListener('popstate', () => {
  if (filters) applyFilters(readFilters());
});
select.addEventListener('change', () => applyFilters({ ...filters, service: select.value }, true));
rankPicker.addEventListener('change', () => applyFilters({ ...filters, rank: rankPicker.value }, true));
periodPicker.addEventListener('change', (event) => applyFilters({ ...filters, days: Number(event.target.value) }, true));
dayPicker.addEventListener('change', () => chooseDay(dayPicker.value));
trendPlot.addEventListener('click', (event) => {
  const button = event.target.closest('.bar-target');
  if (button) chooseDay(button.dataset.date);
});
trendPlot.addEventListener('keydown', (event) => {
  const { key, target } = event;
  if (!target.matches('.bar-target')) return;
  const destination = {
    ArrowLeft: target.previousElementSibling,
    ArrowRight: target.nextElementSibling,
    Home: target.parentElement.firstElementChild,
    End: target.parentElement.lastElementChild,
  };
  if (!Object.hasOwn(destination, key)) return;
  event.preventDefault();
  const next = destination[key];
  if (!next) return;
  target.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
});
daily.addEventListener('toggle', () => {
  if (dailyRows) renderDaily();
});
comparison.addEventListener('toggle', () => {
  if (summaries) renderComparison();
});
for (const [id, offset] of [['previous', -1], ['next', 1]]) {
  const button = byId(id);
  button.addEventListener('click', () => {
    if (button.getAttribute('aria-disabled') === 'true') return;
    page += offset;
    renderDaily();
  });
}
byId('retry').addEventListener('click', load);
load();
