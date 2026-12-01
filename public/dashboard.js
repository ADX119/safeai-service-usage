import { countCalendarDays, largestWeeklyRise, selectUsage, summarize } from './metrics.js';

const byId = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat('en-US');
const percent = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const withYear = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const unavailable = '—';
const select = byId('service');
let usage;

const text = (id, value) => { byId(id).textContent = value; };
const asDate = (date) => new Date(date + 'T00:00:00Z');
const displayRate = (rate) => rate === null ? unavailable : percent.format(rate);
const displayCost = (cents) => cents === null ? unavailable : currency.format(cents / 100);
const formatRange = (format, start, end) => format.formatRange(asDate(start), asDate(end));

function cell(value, { heading = false, numeric = false } = {}) {
  const element = document.createElement(heading ? 'th' : 'td');
  if (heading) element.scope = 'row';
  if (numeric) element.classList.add('numeric');
  element.append(value);
  return element;
}

function rateCell(rate, max) {
  const group = document.createElement('span');
  group.className = 'rate-cell';
  if (rate !== null && max > 0) {
    const track = document.createElement('span');
    track.className = 'rate-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'rate-fill';
    fill.style.width = 100 * rate / max + '%';
    track.append(fill);
    group.append(track);
  }
  const value = document.createElement('span');
  value.className = 'rate-text';
  value.textContent = displayRate(rate);
  group.append(value);
  return cell(group, { numeric: true });
}

function renderServices(summaries, calendarDays, maxRate) {
  const rows = summaries.map(({ service, total, recordCount }) => {
    const row = document.createElement('tr');
    const partial = total.costRows > 0 && total.costRows < recordCount;
    const cost = cell(displayCost(total.costCents), { numeric: true });
    if (partial) {
      const label = document.createElement('span');
      label.className = 'partial-cost';
      label.textContent = 'Partial';
      cost.append(' ', label);
    }
    const coverage = cell(total.days + ' / ' + calendarDays, { numeric: true });
    if (total.days < calendarDays) coverage.classList.add('coverage-gap');
    row.append(
      cell(service, { heading: true }),
      cell(integer.format(total.requests), { numeric: true }),
      cell(integer.format(total.errors), { numeric: true }),
      rateCell(total.errorRate, maxRate),
      cost,
      coverage,
    );
    return row;
  });
  byId('services-rows').replaceChildren(...rows);
}

function renderDaily(records) {
  const latestFirst = records.toSorted((a, b) => b.date.localeCompare(a.date));
  byId('daily-rows').replaceChildren(...latestFirst.map((record) => {
    const row = document.createElement('tr');
    row.append(
      cell(day.format(asDate(record.date)), { heading: true }),
      cell(record.service),
      cell(record.region),
      cell(integer.format(record.requests), { numeric: true }),
      cell(integer.format(record.errors), { numeric: true }),
      cell(record.p95_ms === null ? unavailable : integer.format(record.p95_ms), { numeric: true }),
      cell(record.cost_usd === null ? unavailable : currency.format(record.cost_usd), { numeric: true }),
    );
    return row;
  }));
  text('row-count', integer.format(latestFirst.length));
}

function renderInsight(records, services, end) {
  const rise = largestWeeklyRise(records, services, end);
  byId('insight').hidden = !rise;
  if (!rise) return;

  const previousEnd = new Date(Date.parse(rise.currentStart) - 86_400_000).toISOString().slice(0, 10);
  const previous = formatRange(day, rise.start, previousEnd);
  const current = formatRange(day, rise.currentStart, rise.end);
  text('insight-title', rise.service + ' error rate rose to ' + displayRate(rise.current.errorRate));
  text('insight-detail', 'Up ' + (rise.increase * 100).toFixed(2) + ' percentage points from '
    + displayRate(rise.previous.errorRate) + ' (' + previous + ') to ' + displayRate(rise.current.errorRate)
    + ' (' + current + ').');
}

function renderDashboard() {
  const selected = select.value;
  const records = selectUsage(usage.records, selected);
  const services = selected ? [selected] : usage.services;
  const { start, end } = usage.dateRange;
  const total = summarize(records);
  const summaries = services.map((service) => {
    const rows = selectUsage(records, service);
    return { service, total: summarize(rows), recordCount: rows.length };
  }).sort((a, b) => (b.total.errorRate ?? -1) - (a.total.errorRate ?? -1) || a.service.localeCompare(b.service));
  const maxRate = Math.max(0, ...summaries.map(({ total }) => total.errorRate ?? 0));

  text('requests', integer.format(total.requests));
  text('requests-detail', total.days + (total.days === 1 ? ' day reported' : ' days reported'));
  text('error-rate', displayRate(total.errorRate));
  text('error-detail', total.requests ? integer.format(total.errors) + ' errors' : 'No requests recorded');
  text('cost', displayCost(total.costCents));
  text('cost-detail', !total.costRows
    ? 'Cost unavailable'
    : (total.costRows < records.length ? 'Partial · ' : '')
      + integer.format(total.costRows) + ' of ' + integer.format(records.length) + ' records priced');
  byId('cost-detail').classList.toggle('partial', total.costRows < records.length);

  renderInsight(records, services, end);
  renderServices(summaries, countCalendarDays(start, end), maxRate);
  renderDaily(records);
  text('filter-status', (selected || 'All services') + ', ' + integer.format(records.length) + ' daily records.');
}

function renderQuality({ records, services, dateRange, quality }) {
  const notes = [];
  if (quality.invalidRows) {
    notes.push('Skipped ' + quality.invalidRows + ' records with invalid dates, labels, or counts.');
  }
  if (quality.duplicates) {
    notes.push('Removed ' + quality.duplicates + (quality.duplicates === 1 ? ' duplicate record.' : ' duplicate records.'));
  }
  for (const issue of quality.conflicts) {
    const label = issue.service + ' on ' + day.format(asDate(issue.date));
    notes.push(issue.keptCanonical
      ? 'Kept the canonical record for ' + label + ' and excluded the conflicting alias.'
      : 'Excluded conflicting records for ' + label + '.');
  }
  if (quality.missingLatency) {
    notes.push('Latency is unavailable for ' + quality.missingLatency + ' records. Their counts and valid costs are included.');
  }
  for (const issue of quality.excludedCosts) {
    const label = issue.service + ' on ' + day.format(asDate(issue.date));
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
      const when = missing.length <= 3
        ? missing.map((date) => day.format(asDate(date))).join(', ')
        : missing.length + ' of the observed days';
      notes.push(service + ' has no records on ' + when + '.');
    }
  }

  byId('quality-notes').replaceChildren(...notes.map((note) => {
    const item = document.createElement('li');
    item.textContent = note;
    return item;
  }));
  byId('quality').hidden = !notes.length;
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

    select.replaceChildren(new Option('All services', ''), ...usage.services.map((service) => new Option(service, service)));
    text('date-range', formatRange(withYear, usage.dateRange.start, usage.dateRange.end));
    renderDashboard();
    byId('state').hidden = true;
    byId('date-range').hidden = false;
    byId('filter').hidden = false;
    byId('dashboard').hidden = false;
  } catch {
    text('state-message', 'Usage data could not be loaded.');
    byId('retry').hidden = false;
  }
}

select.addEventListener('change', renderDashboard);
byId('retry').addEventListener('click', load);
load();
