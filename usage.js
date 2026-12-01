import { readFile } from 'node:fs/promises';

export async function loadUsageSnapshot() {
  const source = await readFile(new URL('./data/service-usage.json', import.meta.url), 'utf8');
  return cleanUsage(JSON.parse(source.replace(/^\uFEFF/, '')));
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

function validDay(value) {
  if (typeof value !== 'string' || !isoDay.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validIdentityAndCounts(row) {
  return row && validDay(row.date)
    && typeof row.service === 'string' && row.service.trim()
    && typeof row.region === 'string' && row.region.trim()
    && Number.isSafeInteger(row.requests) && row.requests >= 0
    && Number.isSafeInteger(row.errors) && row.errors >= 0 && row.errors <= row.requests;
}

export function cleanUsage(input) {
  if (!Array.isArray(input)) throw new Error('Expected an array of daily usage records.');

  const groups = new Map();
  const quality = { invalidRows: 0, duplicates: 0, conflicts: [], missingLatency: 0, excludedCosts: [] };

  for (const row of input) {
    if (!validIdentityAndCounts(row)) {
      quality.invalidRows += 1;
      continue;
    }
    const service = row.service.trim().toLowerCase();
    const region = row.region.trim();
    const key = JSON.stringify([row.date, service, region]);
    const signature = JSON.stringify([row.requests, row.errors, row.p95_ms, row.cost_usd]);
    const candidates = groups.get(key) ?? new Map();
    groups.set(key, candidates);

    const existing = candidates.get(signature);
    if (existing) quality.duplicates += 1;
    // An identical alias cannot displace an original canonical label.
    if (!existing || row.service === service) candidates.set(signature, row);
  }

  const records = [];
  for (const [key, candidates] of groups) {
    const [date, service, region] = JSON.parse(key);
    const options = [...candidates.values()];
    const canonical = options.filter((row) => row.service === service);
    const row = options.length === 1 ? options[0] : canonical.length === 1 ? canonical[0] : null;

    if (options.length > 1) {
      quality.conflicts.push({ date, service, region, keptCanonical: Boolean(row) });
    }
    if (!row) continue;

    const latency = Number.isFinite(row.p95_ms) && row.p95_ms >= 0 ? row.p95_ms : null;
    if (latency === null) quality.missingLatency += 1;

    const cents = Number.isFinite(row.cost_usd) ? Math.round(row.cost_usd * 100) : null;
    const hasCost = Number.isSafeInteger(cents) && row.cost_usd >= 0;
    if (!hasCost) {
      quality.excludedCosts.push({
        date, service, region,
        amount: Number.isFinite(row.cost_usd) ? row.cost_usd : null,
      });
    }

    records.push({
      date, service, region,
      requests: row.requests,
      errors: row.errors,
      p95_ms: latency,
      cost_usd: hasCost ? cents / 100 : null,
    });
  }

  records.sort((a, b) =>
    a.date.localeCompare(b.date) || a.service.localeCompare(b.service) || a.region.localeCompare(b.region),
  );
  quality.conflicts.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));
  quality.excludedCosts.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  return {
    records,
    services: [...new Set(records.map((row) => row.service))].sort(),
    dateRange: records.length ? { start: records[0].date, end: records.at(-1).date } : null,
    quality,
  };
}
