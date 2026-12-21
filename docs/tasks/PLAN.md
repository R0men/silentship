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
| 13 | Outlook API surface: reflect the mailbox API that Outlook host files build only on host init | 1 | deployed 2026-12-13; emails held (`OUTLOOK_ALERTS=off`) | 🔴 Outlook is effectively untracked |
| 14 | Admin panel: write, edit and publish notes from the site instead of a commit per note | — | built 2026-12-22, not deployed ([`notes.md`](../architecture/notes.md)) | 🟠 every note needs a session and a deploy |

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

## 13. Outlook API surface

**Problem (found 2026-12-10, reported by a user: "this doesn't seem to track Outlook").** Outlook host files
are crawled and their rollouts are tracked, but reflection sees no Outlook API at all: `outlook-web-16.01.js`
reflects to 43 paths, every one of them Common API (`Office.auth`, `OSF.DDA.AsyncMethodNames`, …), with no
error. So every Outlook rollout reads as "0 API changes", sends no email, and the Outlook filter on
`/reference` and in alert settings is close to empty. `api-surface.md` and `TECH.md` §5 overstate what we see
("classes, enums and DDA method names").

**Cause.** The whole Outlook module (`MailboxEnums`, `OutlookBase`, the real `OSF.DDA.OutlookAppOm`,
`Office.cast.item`, the item factories) is defined inside
`OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM`, which runs only when a real Outlook
host initializes the add-in. Excel/Word/PowerPoint define their namespaces at load time, so they are not
affected.

**Feasibility, checked in the isolated worker's permission model.** Calling that method after the host file
with a stub context (`get_appName()` → `OSF.AppName.OutlookWebApp`) defines `MailboxEnums` (32 enums),
`OutlookBase`, `Office.cast.item` and the `OutlookAppOm` prototype. It then stops on `Strings is not defined`
(needs `{locale}/office_strings.js`, which the crawler already fetches).

### Workflow

Each step ends with a check; stop and report if it fails. No push until the user asks.

**Step 0 — baseline.** For every Outlook file in the local archive (web, win32 16.00–16.02, mac, ios,
android; prod and beta), record path counts of the current reflection. Keep the scratch harness outside the
repo; it may read the local archive but never copies Microsoft code into the repo or tests.

**Step 1 — run the Outlook init in the sandbox** (`backend/src/analysis/surface.js`).
- New step in `extractSurface`, after the scripts and before `materializeLazyClasses`: if
  `OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM` exists and the file is an Outlook host
  file (pass the host name from the worker; do not guess from the code), call it with a stub `this` and
  context built from `deepStub`, `get_appName` set per platform (`OutlookWebApp`, `Outlook`, `OutlookIOS`,
  `OutlookAndroid`; mac goes through `initializeMacSettings`). Catch and record errors like any script error.
- Load `office_strings.js` before the host file in the Outlook case (the worker gets a third file; widen
  `--allow-fs-read` only to that file — critical rule 1).
- Run it in the loader-only pass too, so `extractHostSurface` still subtracts the loader's own entries.
- Check: `Office.MailboxEnums.*` and `OSF.DDA.OutlookAppOm` members appear for every Outlook platform; Excel,
  Word, PowerPoint, OneNote, Visio surfaces are byte-identical to the baseline.

**Step 2 — expose it under public names.**
- Roots: `Office.MailboxEnums` is already under `Office` once defined (Office === `Microsoft.Office.WebExtension`
  in the sandbox); add `Office.cast` if it is not reached.
- `Office.context.mailbox`: build an `OutlookAppOm` instance with stub initial data and reflect it as
  `Office.context.mailbox.*` (methods such as `getCallbackTokenAsync`, `displayMessageForm`, …).
- Items: the item object is assembled by factories per mode. Build it four times with stub initial data
  (`itemType` message/appointment × read/compose) and reflect each under the `@types/office-js` type name:
  `Office.MessageRead.*`, `Office.MessageCompose.*`, `Office.AppointmentRead.*`,
  `Office.AppointmentCompose.*`. Those names let `api-catalog.js` give GA/preview status and requirement sets
  (Mailbox 1.x) without new mapping. Check how members look (functions vs. getters) and whether `bodyHash` is
  stable between two runs of the same file — factory closures must not leak per-run values.
- Check: a few hundred Outlook paths per file; each matches a member in `@types/office-js(-preview)` or is
  reported as undocumented; two runs of one file give identical JSON.

**Step 3 — application mapping.** Extend `OUTLOOK` in `backend/src/analysis/apps.js` to the item type names
(`Office.(Message|Appointment)(Read|Compose)`, plus any other Outlook-only types that appear), and
`frontend/lib/apiType.js` if type pages need it. Test in `delivery.test.js` / `public-api.test.js`.

**Step 4 — cache and diff safety.**
- Bump `SURFACE_CACHE` in `backend/src/pipeline/run.js` (`surfaces/v2` → `v3`) — critical rule 5.
- Both sides of a diff are re-reflected with the new code, so no mass "added". Prove it: diff two consecutive
  archived Outlook versions with the new code and confirm only real changes; diff a version against itself →
  empty. Confirm `diffReflections` guards still hold (an Outlook file where the init fails must not turn
  into "everything removed" — the error path covers it; add a test).
- Severity: the requirement-set platform rule (`TECH.md` §2B) has no Outlook entries; decide whether any are
  needed (not expected — Mailbox sets are cross-platform).
- Already stored rollouts keep their old (empty) API changes; do not rewrite history. Note on the site is not
  needed.

**Step 5 — tests** (synthetic fixtures only, no Microsoft code): a fixture loader + Outlook-like host file
whose API is defined inside `loadAppSpecificScriptAndCreateOM`; assert enums, mailbox members and the four
item types are reflected, the loader-only subtraction works, and non-Outlook fixtures are unchanged. Run the
whole suite; `parser-pin.test.js` must stay green untouched.

**Step 6 — docs, same task.** `docs/architecture/api-surface.md` (new section "Outlook: init-time API",
replace the Limitation paragraph and the "Outlook ≈ 20–45" figure), `TECH.md` §5 (what is still invisible:
native host behaviour, host-specific values), `docs/architecture/alerts.md` if the app mapping changed,
site texts that mention Outlook only if they now under-promise. Changelog after the user approves.

**Step 7 — rollout.** Local run on the archive copy (never `npm run crawl` against production). After an
explicit deploy request: the first crawl re-reflects into `surfaces/v3` (one-time CPU cost: workers run one
at a time — estimate from Step 0 timings × number of cached surfaces). Watch the next Outlook rollout on
the site and in a test subscriber's email with the Outlook filter. Then answer the user who reported it.

**Out of scope:** native Outlook (Classic/New) behaviour, which no CDN monitor can see (`TECH.md` §0).

### Status (2026-12-13)

Steps 0–6 done locally: the init, the four item types, the app mapping, `surfaces/v3`, tests on synthetic
fixtures, docs (`../architecture/api-surface.md`, "Outlook: init-time API"). Not done: the 2016 Outlook file
(16.0.6807) still stops on `Type is not defined` (needs MicrosoftAjax and builds its mailbox another way).
Added beyond the plan, at the user's request that no subscriber be emailed: `OUTLOOK_ALERTS` (default `off`)
keeps Outlook changes out of every subscriber's email until set to `on` or to a test address
(`../architecture/alerts.md`). The cache is rebuilt lazily: a version is re-reflected only when a new rollout
of its file is analysed (~0.2–0.4 s per Outlook file), so a deploy costs no bulk CPU.

Step 7 (deployed 2026-12-13): watch the next Outlook rollout on the site and in Slack; then set
`OUTLOOK_ALERTS` to a test address on the server, then `on`; then answer the user who reported it.

## 14. Admin panel for notes

**Problem (owner, 2026-12-21).** A note is a Markdown file in `frontend/content/notes/`, read at build time.
Publishing or fixing one means a commit, a push and a full deploy, done through a Claude session each time.

**Goal.** A private admin page where the owner writes a note, previews it as the site will show it, saves a
draft and publishes it without a deploy.

**Built as** [`../architecture/notes.md`](../architecture/notes.md): MongoDB, an emailed code, a draft from a
rollout. Left for the deploy: `ADMIN_EMAIL` in the server's `.env`, the `/api/admin/` location of
`deploy/nginx-silentship.conf` in nginx (without it notes over 16 KB are refused). Remove this section once live.

**Decided before building.**
- Storage: notes in MongoDB (a `notes` collection, served by the API and rendered on request with a short
  cache) or kept in git and committed by the panel through the GitHub API. The first drops the deploy; the
  second keeps history in the repository.
- Access: one owner. Sign-in by an emailed code like the alert settings, limited to an address from
  `.env`, or basic auth in nginx on `/admin`. Nothing under `/admin` in the sitemap or robots-allowed.
- Same rules as now: front matter fields (`title`, `seoTitle`, `description`, `keywords`, `date`,
  `checked`, `builds`) validated as `lib/notes.js` does; no Microsoft code in a note; sitemap, RSS and
  `llms.txt` pick up a published note without a rebuild.
- Helpers worth having: a draft started from a rollout (build, dates, the API change table filled in from
  the data), so the owner writes only the explanation.
- Existing notes move over once, with their slugs and dates unchanged.
