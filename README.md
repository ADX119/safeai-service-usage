# Service operations dashboard

A morning view of requests, error rate, and recorded cost across eight services. Choose a 7-, 14-, or 30-day reporting window, then rank services by error rate or error count. Select a bar or pick a date to open the records for that day. The reporting window, ranking, service, and selected day can all be bookmarked.

## Live dashboard

Open the [GitHub Pages demo](https://adx119.github.io/safeai-service-usage/). The Pages build bundles the cleaned snapshot as a static JSON file. GitHub Actions runs the tests and publishes the dashboard on pushes to main. Run `npm run build:pages` to generate the same files locally in `dist/`.

## Run locally

With Node.js 24 or newer, run `npm start` and open [the dashboard](http://127.0.0.1:3000). Run `npm test` to check data cleanup and metrics. The project has no dependencies to install.

The server reads the bundled snapshot at startup. `GET /api/usage` returns the cleaned records, service names, date range, and data-quality details. Each daily record has the original fields, with missing p95 and excluded cost represented by `null`.

## Data decisions

- The [supplied challenge dataset](https://hiring.safeai.global/datasets/service-usage.json) is bundled as provided. The dashboard uses 239 of its 241 rows.
- Service labels are normalized and records are grouped by date, service, and region. An October 12 duplicate was removed. The canonical `payments-api` record was kept for the October 19 conflict. The missing October 19 `web-gateway` record is visible in the coverage and data notes.
- Two missing p95 values display as `—`. An unverified `-$130.28` charge was excluded from cost and the total is labeled partial. The affected rows still contribute requests and errors.
- Error rates divide total errors by total requests. Reporting windows end on the last day of the snapshot and use the available history. Selecting a day narrows the daily records while the totals and chart describe the reporting window.

- The alert compares the latest seven calendar days with the preceding seven, even when the reporting preset is shorter. It requires matching regional coverage every day and at least 1,000 requests per week, and flags the largest increase of at least 0.5 percentage points. For the impact estimate, it applies the previous error rate to the latest request volume and subtracts that expected count from the latest observed errors.

## Loading and verification

The API response is 4,396 bytes with gzip, down from 30,803 bytes uncompressed. The server prepares compressed responses at startup and supports ETag revalidation. Switching services uses the existing snapshot. The daily and comparison tables render when opened, and daily records render 20 at a time.

The expected full-snapshot totals are **44,229,319 requests**, **0.38% error rate**, and **$16,713.25 recorded cost**. The tests cover cleanup, metric calculations, daily trend gaps, reporting windows, rankings, and alert impact. Chrome checks covered chart selection by pointer and keyboard, date and ranking changes, bookmarked filters, paging, 320px and 360px layouts, API retry, and sparse and empty snapshots.

For a much larger history, I’d measure the response and render times, then move reporting-window summaries and daily pagination to the API if downloads or rendering become slow. I’d also reconcile the disputed October records with the source owner.
