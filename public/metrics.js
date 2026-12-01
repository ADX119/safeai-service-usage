const dayMs = 86_400_000;

export function selectUsage(records, service) {
  return service ? records.filter((row) => row.service === service) : records;
}

export function summarize(records) {
  let requests = 0;
  let errors = 0;
  let costCents = 0;
  let costRows = 0;
  const days = new Set();

  for (const row of records) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_usd !== null) {
      costCents += Math.round(row.cost_usd * 100);
      costRows += 1;
    }
    days.add(row.date);
  }

  return {
    requests, errors,
    errorRate: requests ? errors / requests : null,
    costCents: costRows ? costCents : null,
    costRows,
    days: days.size,
  };
}

export function countCalendarDays(start, end) {
  return Math.round((Date.parse(end) - Date.parse(start)) / dayMs) + 1;
}

export function largestWeeklyRise(records, services, end) {
  if (!end) return null;
  const day = (daysAgo) => new Date(Date.parse(end) - daysAgo * dayMs).toISOString().slice(0, 10);
  const start = day(13);
  const currentStart = day(6);
  const period = records.filter((row) => row.date >= start && row.date <= end);
  let largest = null;

  for (const service of services) {
    const rows = selectUsage(period, service);
    const regions = new Set(rows.map((row) => row.region));
    // Clean records have one row per day and region, so the full grid has 14 rows per region.
    if (!rows.length || rows.length !== 14 * regions.size) continue;

    const previous = summarize(rows.filter((row) => row.date < currentStart));
    const current = summarize(rows.filter((row) => row.date >= currentStart));
    if (previous.requests < 1_000 || current.requests < 1_000) continue;

    const increase = current.errorRate - previous.errorRate;
    if (increase >= 0.005 && (!largest || increase > largest.increase)) {
      const excessErrors = Math.round(current.errors - current.requests * previous.errorRate);
      largest = { service, previous, current, increase, excessErrors, start, currentStart, end };
    }
  }
  return largest;
}

export function dailyErrorRates(records, start, end) {
  const last = Date.parse(end);
  const first = Math.max(Date.parse(start), last - 29 * dayMs);
  const totals = new Map();

  for (const { date, requests, errors } of records) {
    const total = totals.get(date) ?? { requests: 0, errors: 0 };
    total.requests += requests;
    total.errors += errors;
    totals.set(date, total);
  }

  const days = [];
  for (let time = first; time <= last; time += dayMs) {
    const date = new Date(time).toISOString().slice(0, 10);
    const total = totals.get(date);
    days.push({ date, errorRate: total?.requests ? total.errors / total.requests : null });
  }
  return days;
}

export function recentDateRange({ start, end }, days) {
  const first = Math.max(Date.parse(start), Date.parse(end) - (days - 1) * dayMs);
  return { start: new Date(first).toISOString().slice(0, 10), end };
}

export function sortServiceSummaries(entries, rank) {
  const score = ({ records, total }) => {
    if (!records.length) return -1;
    return rank === 'errors' ? total.errors : (total.errorRate ?? -1);
  };
  return [...entries].sort(([a, aUsage], [b, bUsage]) => score(bUsage) - score(aUsage) || a.localeCompare(b));
}
