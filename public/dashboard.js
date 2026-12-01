import { countCalendarDays, dailyErrorRates, largestWeeklyRise, selectUsage, summarize } from './metrics.js';

const byId = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat('en-US');
const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const axisPercent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const withYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const pageSize = 20;
const dayMs = 86_400_000;
const select = byId('service');
const daily = byId('daily');
const comparison = byId('comparison');

let usage;
let summaries;
let all;
let selected = null;
let visible;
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

function serviceUrl(service) {
  const url = new URL(location.href);
  if (service) url.searchParams.set('service', service);
  else url.searchParams.delete('service');
  return url;
}

function readSelection() {
  const service = new URLSearchParams(location.search).get('service');
  return summaries.has(service) ? service : '';
}

function renderNavigation() {
  select.replaceChildren(new Option('All services', ''), ...[...summaries.keys()].map((service) => new Option(service, service)));
  const entries = ['', ...summaries.keys()];
  const links = entries.map((service) => {
    const link = node('a', node('span', service || 'All services', 'service-name'), 'service-link');
    link.href = serviceUrl(service);
    link.dataset.service = service;
    if (!service) link.classList.add('overview');
    if (service) link.append(node('span', displayRate(summaries.get(service).total.errorRate), 'service-rate'));
    return link;
  });
  byId('service-links').replaceChildren(...links);
}

function renderInsight() {
  const rise = largestWeeklyRise(usage.records, usage.services, usage.dateRange.end);
  if (!rise) return;
  const previousEnd = new Date(Date.parse(rise.currentStart) - dayMs).toISOString().slice(0, 10);
  const previousRange = formatRange(day, rise.start, previousEnd);
  const currentRange = formatRange(day, rise.currentStart, rise.end);
  text('insight-title', rise.service + ' error rate rose from ' + displayRate(rise.previous.errorRate)
    + ' to ' + displayRate(rise.current.errorRate));
  text('insight-detail', previousRange + ' vs ' + currentRange + ' · +'
    + (rise.increase * 100).toFixed(2) + ' percentage points');
  const link = byId('insight-link');
  link.href = serviceUrl(rise.service);
  link.dataset.service = rise.service;
  link.textContent = 'Inspect ' + rise.service;
}

function renderTrend(records) {
  const days = dailyErrorRates(records, usage.dateRange.start, usage.dateRange.end);
  const peak = days.reduce((highest, current) => {
    if (current.errorRate === null) return highest;
    return highest === null || current.errorRate > highest.errorRate ? current : highest;
  }, null);
  const chart = byId('trend-plot');
  chart.hidden = !peak;
  byId('trend-unavailable').hidden = Boolean(peak);
  byId('trend-note').hidden = !peak || days.every(({ errorRate }) => errorRate !== null);
  text('trend-peak', peak ? 'Peak ' + displayRate(peak.errorRate) + ' on ' + formatDay(peak.date) : '');
  chart.replaceChildren();
  if (!peak) return;

  const high = Math.max(0.01, Math.ceil(peak.errorRate * 100) / 100);
  const axisY = node('div', '', 'axis-y');
  axisY.append(...[high, high / 2, 0].map((value) => node('span', axisPercent.format(value))));
  const plot = node('div', '', 'plot');
  plot.style.setProperty('--count', days.length);
  plot.append(...days.map(({ date, errorRate }) => {
    const bar = node('span', '', 'bar');
    const known = errorRate !== null;
    bar.title = formatDay(date) + ' · ' + (known ? displayRate(errorRate) : 'No measurable rate');
    if (known) bar.style.setProperty('--height', 100 * errorRate / high + '%');
    else bar.classList.add('gap');
    if (date === peak.date) bar.classList.add('peak');
    return bar;
  }));
  const axisX = node('div', '', 'axis-x');
  axisX.append(node('span', formatDay(days[0].date)));
  if (days.length > 1) axisX.append(node('span', formatDay(days.at(-1).date)));
  for (const part of [axisY, plot, axisX]) part.setAttribute('aria-hidden', 'true');
  chart.append(axisY, plot, axisX);
  chart.setAttribute('aria-label', 'Weighted daily error rates, ' + formatRange(day, days[0].date, days.at(-1).date)
    + '. Peak ' + displayRate(peak.errorRate) + ' on ' + formatDay(peak.date) + '.');
}

function renderDaily() {
  if (!daily.open) return;
  const start = page * pageSize;
  const end = Math.min(start + pageSize, visible.records.length);
  const rows = visible.records.slice(start, end).map((record) => {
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
  byId('pagination').hidden = visible.records.length <= pageSize;
  text('page-range', integer.format(start + 1) + '–' + integer.format(end) + ' of ' + integer.format(visible.records.length));
  byId('previous').setAttribute('aria-disabled', start === 0);
  byId('next').setAttribute('aria-disabled', end === visible.records.length);
}

function renderComparison() {
  if (!comparison.open || byId('services-rows').children.length) return;
  const span = countCalendarDays(usage.dateRange.start, usage.dateRange.end);
  const rows = [...summaries].map(([service, { records, total }]) => {
    const row = document.createElement('tr');
    const cost = cell(displayCost(total.costCents), { numeric: true });
    if (total.costRows && total.costRows < records.length) cost.append(' ', node('span', 'Partial', 'partial'));
    row.append(
      cell(service, { heading: true }),
      cell(integer.format(total.requests), { numeric: true }),
      cell(integer.format(total.errors), { numeric: true }),
      cell(displayRate(total.errorRate), { numeric: true }),
      cost,
      cell(total.days + ' / ' + span, { numeric: true, className: total.days < span ? 'partial' : '' }),
    );
    return row;
  });
  byId('services-rows').replaceChildren(...rows);
}

function renderSelection(service) {
  if (selected === service) return;
  selected = service;
  visible = summaries.get(service) ?? all;
  page = 0;
  select.value = service;

  const insightLink = byId('insight-link');
  const flaggedService = insightLink.dataset.service;
  byId('insight').hidden = !flaggedService || Boolean(service && service !== flaggedService);
  insightLink.hidden = Boolean(service);

  for (const link of byId('service-links').children) {
    if (link.dataset.service === service) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const { records, total } = visible;
  const span = countCalendarDays(usage.dateRange.start, usage.dateRange.end);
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
  text('row-count', integer.format(records.length));
  text('filter-status', (service || 'All services') + ', ' + integer.format(records.length) + ' daily records.');
  renderTrend(records);
  renderDaily();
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

function changeService(service) {
  if (service === selected) return;
  history.pushState(null, '', serviceUrl(service));
  renderSelection(service);
}

async function load() {
  byId('state').hidden = false;
  byId('retry').hidden = true;
  text('state-message', 'Loading usage data…');
  try {
    const response = await fetch('/api/usage');
    if (!response.ok) throw new Error('Usage API returned ' + response.status);
    usage = await response.json();
    renderQuality(usage);
    if (!usage.records.length) {
      text('state-message', 'There are no usable usage records in this snapshot.');
      return;
    }

    const records = usage.records.toSorted((a, b) => b.date.localeCompare(a.date));
    all = { records, total: summarize(records) };
    const sorted = usage.services.map((service) => {
      const rows = selectUsage(records, service);
      return [service, { records: rows, total: summarize(rows) }];
    }).sort(([a, aUsage], [b, bUsage]) =>
      (bUsage.total.errorRate ?? -1) - (aUsage.total.errorRate ?? -1) || a.localeCompare(b),
    );
    summaries = new Map(sorted);
    renderNavigation();
    renderInsight();
    renderSelection(readSelection());
    text('date-range', formatRange(withYear, usage.dateRange.start, usage.dateRange.end));
    byId('date-range').hidden = false;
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
  changeService(link.dataset.service);
  if (link.id === 'insight-link') byId('view-title').focus();
});
window.addEventListener('popstate', () => {
  if (summaries) renderSelection(readSelection());
});
select.addEventListener('change', () => changeService(select.value));
daily.addEventListener('toggle', () => {
  if (visible) renderDaily();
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
