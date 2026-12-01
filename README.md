# Service operations dashboard

A morning view of requests, error rate, and recorded cost across eight services. Select a service to update the totals and inspect its daily records. The page highlights the largest recent increase in error rate when there are two complete, comparable weeks.

## Run locally

With Node.js 24 or newer, run `npm start` and open [the dashboard](http://127.0.0.1:3000). Run `npm test` to check the data cleanup and metrics. The project has no dependencies to install.

The server reads the bundled snapshot at startup. `GET /api/usage` returns the cleaned records, service names, date range, and data-quality details. Each daily record has the original fields, with missing p95 and excluded cost represented by `null`.

## Data decisions

- The [supplied challenge dataset](https://hiring.safeai.global/datasets/service-usage.json) is bundled as provided. The dashboard uses 239 of its 241 rows.
- Service labels are normalized and records are grouped by date, service, and region. An October 12 duplicate was removed. The canonical `payments-api` record was kept for the October 19 conflict. The missing October 19 `web-gateway` record is visible in the coverage and data notes.
- Two missing p95 values display as `—`. An unverified `-$130.28` charge was excluded from cost and the total is labeled partial. The affected rows still contribute requests and errors.
- Error rates divide total errors by total requests. The weekly comparison requires matching regional coverage every day and at least 1,000 requests in each window. It flags the largest increase of at least 0.5 percentage points.

## Checks and next step

The tests verify the cleanup decisions, totals, filtering, empty and zero-traffic cases, and weekly comparison. The expected full-snapshot totals are **44,229,319 requests**, **0.38% error rate**, and **$16,713.25 recorded cost**.

A Chrome run also verified the service filter, keyboard focus, daily rows, weekly alert, narrow layout, API retry, and empty and one-day snapshots.

I’d next reconcile disputed records with the source owner so the gateway gap and possible billing adjustment can be resolved. If the history grows enough to slow the page down, the same validation and metric rules can support server-side filters, summary queries, and paginated daily records.
