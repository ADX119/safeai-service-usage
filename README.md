# Service operations dashboard

A morning view of requests, error rate, and recorded cost across eight services. Start with the fleet-wide trend and weekly alert, then select a service to see its daily pattern. You can bookmark a service view, page through its daily records, or open the comparison table to check cost and coverage across services.

## Run locally

With Node.js 24 or newer, run `npm start` and open [the dashboard](http://127.0.0.1:3000). Run `npm test` to check data cleanup and metrics. The project has no dependencies to install.

The server reads the bundled snapshot at startup. `GET /api/usage` returns the cleaned records, service names, date range, and data-quality details. Each daily record has the original fields, with missing p95 and excluded cost represented by `null`.

## Data decisions

- The [supplied challenge dataset](https://hiring.safeai.global/datasets/service-usage.json) is bundled as provided. The dashboard uses 239 of its 241 rows.
- Service labels are normalized and records are grouped by date, service, and region. An October 12 duplicate was removed. The canonical `payments-api` record was kept for the October 19 conflict. The missing October 19 `web-gateway` record is visible in the coverage and data notes.
- Two missing p95 values display as `—`. An unverified `-$130.28` charge was excluded from cost and the total is labeled partial. The affected rows still contribute requests and errors.
- Error rates divide total errors by total requests. The chart plots up to the latest 30 calendar days and leaves gaps when a rate cannot be calculated. The weekly comparison requires matching regional coverage every day and at least 1,000 requests in each window. It flags the largest increase of at least 0.5 percentage points.

## Loading and verification

The API response is 4,396 bytes with gzip, down from 30,803 bytes uncompressed. The server prepares compressed responses at startup and supports ETag revalidation. Switching services uses the existing snapshot. The daily and comparison tables render when opened, and daily records render 20 at a time.

The expected full-snapshot totals are **44,229,319 requests**, **0.38% error rate**, and **$16,713.25 recorded cost**. The tests cover cleanup, metric calculations, and daily trend gaps. Chrome checks covered keyboard drill-down, browser history, paging, 320px and 360px layouts, API retry, and sparse and empty snapshots.

For a much larger history, I’d measure the response and render times, then move summaries and daily pagination to the API if downloads or rendering become slow. I’d also reconcile the disputed October records with the source owner.
