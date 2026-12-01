import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cleanUsage } from '../usage.js';
import { dailyErrorRates, largestWeeklyRise, recentDateRange, selectUsage, sortServiceSummaries, summarize } from '../public/metrics.js';

const source = JSON.parse(readFileSync(new URL('../data/service-usage.json', import.meta.url), 'utf8'));
const sample = {
  date: '2026-01-01', service: 'auth-api', region: 'ap-south-1',
  requests: 100, errors: 3, p95_ms: 42, cost_usd: 1.25,
};

test('cleanup preserves usable measurements and accounts for suspect records', () => {
  const { records, services, dateRange, quality } = cleanUsage(source);
  assert.equal(records.length, 239);
  assert.equal(services.length, 8);
  assert.deepEqual(dateRange, { start: '2026-10-01', end: '2026-10-30' });
  assert.equal(quality.duplicates, 1);
  assert.equal(quality.missingLatency, 2);
  assert.equal(records.filter((row) => row.p95_ms === null).length, 2);
  assert.deepEqual(quality.conflicts, [
    { date: '2026-10-19', service: 'payments-api', region: 'ap-south-1', keptCanonical: true },
  ]);
  assert.equal(records.find((row) => row.date === '2026-10-19' && row.service === 'payments-api').requests, 95_398);
  assert.equal(records.find((row) => row.date === '2026-10-19' && row.service === 'web-gateway'), undefined);
  assert.deepEqual(quality.excludedCosts, [
    { date: '2026-10-09', service: 'search', region: 'ap-southeast-1', amount: -130.28 },
  ]);
  const search = records.find((row) => row.date === '2026-10-09' && row.service === 'search');
  assert.equal(search.cost_usd, null);
  assert.equal(search.requests, 273_809);
  assert.equal(search.errors, 1_695);

  const cases = [
    { label: 'empty array', input: [], count: 0, invalid: 0 },
    { label: 'impossible date', input: [{ ...sample, date: '2026-02-30' }], count: 0, invalid: 1 },
    { label: 'errors exceed requests', input: [{ ...sample, requests: 0 }], count: 0, invalid: 1 },
    { label: 'equally credible conflict', input: [sample, { ...sample, errors: 4 }], count: 0, invalid: 0 },
    { label: 'distinct regions', input: [sample, { ...sample, region: 'us-east-1' }], count: 2, invalid: 0 },
  ];
  for (const { label, input, count, invalid } of cases) {
    const result = cleanUsage(input);
    assert.equal(result.records.length, count, label);
    assert.equal(result.quality.invalidRows, invalid, label);
    if (!count) {
      assert.deepEqual(result.services, [], label);
      assert.equal(result.dateRange, null, label);
    }
  }
  const malformedCost = cleanUsage([{ ...sample, cost_usd: { valueOf: null, toString: null } }]);
  assert.equal(malformedCost.records[0].cost_usd, null);
  assert.equal(malformedCost.quality.excludedCosts[0].amount, null);
  assert.throws(() => cleanUsage({}), /Expected an array/);
});

test('metrics weight counts, keep known zeroes, and compare complete weeks', () => {
  const { records, services, dateRange } = cleanUsage(source);
  const all = summarize(records);
  assert.equal(all.requests, 44_229_319);
  assert.equal(all.errorRate, 167_518 / 44_229_319);
  assert.equal(all.costCents, 1_671_325);

  const cases = [
    ['all weighted', [
      { ...sample, requests: 1, errors: 1, cost_usd: null },
      { ...sample, requests: 99, errors: 0, cost_usd: 0 },
    ], 100, 0.01, 0],
    ['empty selection', selectUsage(records, 'missing'), 0, null, null],
    ['one service', selectUsage(records, 'payments-api'), 2_450_938, 10_091 / 2_450_938, 242_794],
    ['zero traffic', [{ ...sample, requests: 0, errors: 0, cost_usd: 0 }], 0, null, 0],
    ['missing costs', [{ ...sample, cost_usd: null }], 100, 0.03, null],
  ];
  for (const [label, rows, requests, errorRate, costCents] of cases) {
    const result = summarize(rows);
    assert.equal(result.requests, requests, label);
    assert.equal(result.errorRate, errorRate, label);
    assert.equal(result.costCents, costCents, label);
  }

  const rise = largestWeeklyRise(records, services, dateRange.end);
  assert.equal(rise.service, 'search');
  assert.equal(rise.previous.errorRate, 13_495 / 1_605_568);
  assert.equal(rise.current.errorRate, 42_156 / 1_564_182);
  assert.equal(rise.excessErrors, 29_009);

  const search = selectUsage(records, 'search');
  assert.equal(largestWeeklyRise(search.filter((row) => row.date >= '2026-10-24'), ['search'], dateRange.end), null);
  assert.equal(largestWeeklyRise(search.filter((row) => row.date !== '2026-10-20'), ['search'], dateRange.end), null);
  const mixedRegions = search.map((row) => row.date === '2026-10-20' ? { ...row, region: 'us-east-1' } : row);
  assert.equal(largestWeeklyRise(mixedRegions, ['search'], dateRange.end), null);
  const lowVolume = search.map((row) => ({ ...row, requests: 100, errors: row.date < '2026-10-24' ? 1 : 10 }));
  assert.equal(largestWeeklyRise(lowVolume, ['search'], dateRange.end), null);
});

test('daily trends weight regions, leave reporting gaps, and cap the plotted window', () => {
  const records = [
    { ...sample, date: '2026-01-02', requests: 0, errors: 0 },
    { ...sample, date: '2026-01-03', requests: 1, errors: 1 },
    { ...sample, date: '2026-01-03', region: 'us-east-1', requests: 99, errors: 0 },
    { ...sample, date: '2026-01-04', errors: 0 },
  ];
  assert.deepEqual(dailyErrorRates(records, '2026-01-01', '2026-01-04'), [
    { date: '2026-01-01', errorRate: null },
    { date: '2026-01-02', errorRate: null },
    { date: '2026-01-03', errorRate: 0.01 },
    { date: '2026-01-04', errorRate: 0 },
  ]);
  const longRange = dailyErrorRates(records, '2026-01-01', '2026-03-30');
  assert.equal(longRange.length, 30);
  assert.equal(longRange[0].date, '2026-03-01');
  assert.equal(longRange.at(-1).date, '2026-03-30');
});

test('reporting presets use calendar days and rank services by the chosen metric', () => {
  const { records, services, dateRange } = cleanUsage(source);
  const week = recentDateRange(dateRange, 7);
  assert.deepEqual(week, { start: '2026-10-24', end: '2026-10-30' });
  assert.deepEqual(recentDateRange(dateRange, 14), { start: '2026-10-17', end: '2026-10-30' });
  assert.deepEqual(recentDateRange(dateRange, 30), dateRange);
  const shortSnapshot = { start: '2026-10-30', end: '2026-11-02' };
  assert.deepEqual(recentDateRange(shortSnapshot, 7), shortSnapshot);

  const weeklyRows = records.filter(({ date }) => date >= week.start && date <= week.end);
  assert.equal(weeklyRows.length, 56);
  const summaries = services.map((service) => {
    const rows = selectUsage(weeklyRows, service);
    return [service, { records: rows, total: summarize(rows) }];
  });
  summaries.push(['missing', { records: [], total: summarize([]) }]);
  const byRate = sortServiceSummaries(summaries, 'rate').map(([service]) => service);
  const byCount = sortServiceSummaries(summaries, 'errors').map(([service]) => service);
  assert.equal(byRate[0], 'search');
  assert.equal(byCount[0], 'search');
  assert(byRate.indexOf('reports') < byRate.indexOf('notifications'));
  assert(byCount.indexOf('notifications') < byCount.indexOf('reports'));
  assert.equal(byRate.at(-1), 'missing');
  assert.equal(byCount.at(-1), 'missing');
});
