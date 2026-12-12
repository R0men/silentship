# Plan — agreed, not built yet

An index of work agreed in `TECH.md` but not done. Unlike [`../changelog/changelog.md`](../changelog/changelog.md)
("Known issues" — problems in what already works), these are changes that are not in the code yet. Phases —
`../../TECH.md` §4.

| # | Task | Phase | Status | Priority |
|---|---|---|---|---|
| 3 | Weekly digest "What changed in Office.js this week" (email + RSS) | 1 | not started | 🟡 |
| 4 | Customer CI trigger: `repository_dispatch` / generic webhook + a GitHub Action template | 1.5 | not started | 🟠 |
| 5 | Multi-region: crawl from 2–3 locations (EU/US/Asia), compare regions | 1.5 | not started | 🟡 |
| 6 | Playwright bisection (`page.route`, old version from the archive vs. new) | 2 | on demand | 🔵 |
| 7 | Correlation with `OfficeDev/office-js` issues | 2 | on demand | 🔵 |
| 8 | Discord / Teams / Telegram | — | not started | 🟡 |
| 9 | Proxy Umami through the own domain (`/stats/*`) if ad blockers cut the stats | — | only if numbers look low | 🟡 |
| 10 | CDN incidents: show short outages (e.g. a file 404 on most edges for one run) as their own events | 1 | not started | 🟠 nobody else records these |
| 11 | `/reference` hub at scale: pagination or collapsed namespaces, a short cache in `listApiTypes` | — | not started | 🟡 once a big build adds hundreds of types |

Order: **4** next, the rest as signals come in.

## 10. CDN incidents

For an add-in developer a run where most edges answer 404 for a host file is a real outage, however short:
on 2026-10-15 at 16:16 UTC five of eight edges returned 404 for `onenote-winrt-16.00.js` (OneNote on
Windows), and the next run served it again. Its per-run samples leave MongoDB around 2026-11-14 (TTL 30 days); the nightly backup keeps them in `snapshots/2026-10-15.jsonl.gz` if it first runs with that step before then (`../SETUP.md`, "Backups"). Today a one-run 404 creates no rollout at all (a removal needs
the 404 in two runs in a row, `pendingAbsent` in `docs/architecture/rollouts.md`); a one-run new sha is a rollout
that is never confirmed, is abandoned after 24 h without an alert and is hidden on the site
(`docs/architecture/alerts.md`). The evidence of a one-run 404 is only in `snapshots`. Plan:

- Detect it from data we already have: a `pendingAbsent` that is cleared unconfirmed (or a new sha seen in
  exactly one run), or 404 / 5xx on
  ≥ 50% of a file's samples while the stable version keeps being served.
- Show it on the site as its own event, e.g. "CDN incident: onenote-winrt-16.00.js 404 on 5/8 edges,
  16:16 UTC, ~10 min", with edge IPs and locations from `snapshots`; list it in RSS and `llms.txt`.
- Keep it: `snapshots` expire after 30 days (TTL). `readSnapshots` still finds older rows in the backup files on this server, but those are a copy for diagnostics, so an incident record must copy its evidence (sample
  counts, edges, timestamps) into a permanent collection when detected. Do not delete the abandoned rollout
  documents of past incidents.
- Alert on it only once it is clearly an outage (several runs or several files); a single-run event is
  site-only.

## 11. `/reference` hub at scale

Built on 2026-11-20 (`frontend/app/reference/page.js`): the hub is grouped by build, newest first, with a
"new" marker and a "Documented only" filter. Still missing once a build adds hundreds of types:

- **Pagination or collapsed namespaces** once the page gets long; `/api/types` (`listApiTypes`) recomputes the
  whole list on every request, so a large catalogue may also need a short cache there.
- The hub has no live updates (`LiveRefresh`): new types appear on the next page load. Add it if the page
  becomes something people keep open.

## 12. IndexNow

Agreed on 2026-11-21, postponed. Tell Bing (and through it Copilot), Yandex and others about new pages the moment
they appear instead of waiting for a crawl of the sitemap:

- An `INDEXNOW_KEY` in `.env` (and `.env.example`, `docs/SETUP.md`); without it the feature is off.
- The frontend serves the key as a text file (e.g. `/indexnow.txt`, passed as `keyLocation`).
- The backend posts to `https://api.indexnow.org/indexnow` when a release is confirmed, completes or is pulled
  back, and when a new API type page appears: the release page, its type pages, `/`, `/reference`. Failures are
  logged and never retried in a loop.
