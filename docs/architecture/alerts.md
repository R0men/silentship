# Subscriptions, watchlist and alerts

Code: `POST /api/subscribe`, `/confirm`, `/unsubscribe`, `GET|POST /api/settings` — `backend/src/web/server.js`;
validation of settings — `backend/src/notify/settings.js`; applications — `backend/src/analysis/apps.js`; the settings page — `frontend/app/settings/page.js`,
`frontend/components/Settings.js`; sending —
`backend/src/notify/alerts.js` (`notifyPending`, `flushDeliveries`, `pruneUnconfirmed`, `sendPreviewEmails`); delivery —
`backend/src/notify/senders.js`; email HTML — `backend/src/notify/email-templates.js`; matching —
`backend/src/analysis/watchlist.js`.

## Subscription (double opt-in)

- The form (`frontend/components/Subscribe.js`) sends `{ email, beta, source }`. `beta: true` → channels `prod,beta`,
  otherwise `prod`. `minSeverity` defaults to `low`; the subscriber changes it, the channels and the watchlist on `/settings`
  (below).
- `source` — where the subscriber came from, one word stored on the first submit only (`signupSource` in
  `lib/analytics.js` and again in `server.js`): the page's `utm_source`, else the domain of an outside
  referrer, else `direct`; lower case, `[a-z0-9._-]`, ≤ 64. No IP, no URL (`/privacy` says so).
  `node src/cli.js subscribers` (in `backend/`) counts confirmed subscribers per source.
- A confirmation email with a `/confirm?token=…` link. **A GET never changes a subscription:** corporate
  mail gateways (Defender Safe Links, Mimecast) open every link in a message to scan it, which would confirm
  any address someone typed into the form and unsubscribe people. `GET /confirm` shows a page with a button
  (`web/action-page.js`); its `POST /confirm` confirms and redirects (303) to the subscriber's settings,
  `/settings?welcome=1#token=…`, which say "You're subscribed" and remember this browser. A `GET /confirm` of an
  address already confirmed goes to `/settings#token=…` too.
- The first confirmation sends `welcomeEmail` once (`welcomedAt`, set atomically). The confirmation and welcome
  emails carry `Reply-To: MAIL_REPLY_TO` and ask "Reply to this email and tell me what you build with
  Office.js. I read every reply."
- **Abuse protection:** 5 requests per hour per IP; per address at most one email a minute, 3 per 10
  minutes and 10 a day (claimed atomically in MongoDB, so parallel submits cannot slip past; a submit over the limit still
  answers `ok` but sends nothing); a global cap `MAX_CONFIRMATIONS_PER_HOUR` (200). The response is the same whether the address is known or
  not, so the form does not leak subscribers. The IP comes from `X-Forwarded-For`, trusting loopback proxies
  only (`TRUST_PROXY`), and nginx overwrites that header with the real address.
- An address submitted again: a previously unsubscribed one must confirm again; an unconfirmed one gets the
  confirmation again. A confirmed one keeps its settings — if the form adds a channel it lacks (beta), the
  channels wait in `pendingChannels` and a confirmation email applies them on the button; otherwise it gets
  `alreadySubscribedEmail` ("You're already subscribed", with an unsubscribe link). So every submit sends
  an email and the form's "Check your inbox" is always true without revealing who is subscribed. The
  per-address limits cover all of these emails.
- Unconfirmed addresses are deleted after 30 days (`pruneUnconfirmed`, after every crawl).
- Unsubscribe: `GET /unsubscribe?token=…` (the link in emails) shows a page with a button; `POST
  /unsubscribe` unsubscribes. A POST whose body is `List-Unsubscribe=One-Click` (RFC 8058, sent by mail
  clients from the `List-Unsubscribe` + `List-Unsubscribe-Post` headers of every alert) gets a plain 200;
  the button gets a redirect to `/?notice=unsubscribed`.

## Settings page

Every email links "Manage alerts" next to "Unsubscribe": `/settings#token=…` (`settingsUrl` in
`email-templates.js`). The token is in the **fragment**, so the browser never sends it to the server, to
nginx logs, to Umami (`data-exclude-hash`) or in a `Referer`; the static page reads it and calls
`GET /api/settings?token=…` (email, channels, `minSeverity`, `apps`, `watchItems`, the host list, `appList`) and
`POST /api/settings?token=…` with `{ channels, minSeverity, apps, watchItems }`. 404 for an unknown token, 410 for an
unsubscribed address, 403 before confirmation. `parseSettings` (`notify/settings.js`) validates: channels a
non-empty subset of `prod`, `beta`; `minSeverity` one of `low`, `medium`, `high`; `apps` a subset of `APPS` (empty or every one is stored as `[]`, all
applications, so one added later is included); at most 50 patterns of
dotted identifiers with an optional `.*` (≤ 120 characters), hosts from `WATCH_HOSTS`; empty rows and
duplicates (case aside) are dropped. The token proves the inbox, so adding beta here needs no second
confirmation (unlike the form, which anyone can submit for any address). Subscribers from before the page
existed have the same token; their older emails lack the link, so the unsubscribe page (`GET /unsubscribe`)
offers it too: "Too many emails? Only get alerts for the APIs you use". The page is `noindex`, out of the
sitemap and `Referrer-Policy: no-referrer`.

**Reaching it from the site.** "Alerts" in the nav and "Manage your alerts" under the subscribe form open
`/settings`. The page takes the token from the link (and removes it from the address bar), else from this
browser's localStorage (`frontend/lib/account.js`: token and email, saved whenever the settings load, removed
by "Forget this browser" or when the API answers 404/410/403), else it asks for the email (`SignIn.js`):

- `POST /api/signin { email }`: a confirmed, subscribed address gets `signInEmail` — a 6-digit code (subject
  "Your silentship sign-in code: …") and a "Manage alerts" button for the device that reads the mail. Any
  other address goes through the subscribe flow (`subscribeAddress`, channel `prod`): the confirmation email,
  whose button opens the settings. The reply is `{ ok: true }` either way, so the form reveals no subscriber.
  The same per-address email limits as the subscribe form (`claimEmailSlot`), 10 requests per hour per IP,
  and the global confirmation cap.
- `POST /api/signin/verify { email, code }` → `{ token, email }`. The code is stored only as
  sha256(subscriber id + code) in `signInCode`, lives 15 minutes (`CODE_TTL_MS`), allows 5 guesses
  (`CODE_ATTEMPTS`, counted atomically before the comparison) and is removed once used; a new code replaces
  the old one. 30 checks per hour per IP. Any failure is `400 invalid_code`.

No password and no session: the token in every email already gives this access, and reading the inbox
proves the address.

## Applications

A subscriber can narrow alerts to the applications their add-in runs in, several at once (`apps`). An API
path belongs to one application (`appOf`, also the `/reference` filter): its namespace for `Excel`, `Word`,
`PowerPoint`, `Outlook`, `OneNote`, `Visio`; `Outlook` also for `Office.context.mailbox`, `Office.Mailbox*`,
`Office.MailboxEnums`, the items (`Office.MessageRead`, `Office.MessageCompose`, `Office.AppointmentRead`,
`Office.AppointmentCompose`), `Office.cast`, `Office.SeriesTime` and `Office.OutlookBase`; `Common`
("Common API") for the rest — `Office`, `OfficeExtension`, `OfficeCore`,
`OSF`. It works like a watchlist and together with one (a change must match both): only API changes in the
chosen applications count, and the severity is theirs; a rollout with none is not emailed, and neither is a
High build with no API changes (a removed file). The email heading says "API changes in Excel and Word"
(the watchlist's heading wins when both are set). Rollbacks follow the same rule; loader-flags-changed goes
to everyone.

## Outlook changes by email (`OUTLOOK_ALERTS`)

Outlook's API is reflected since 2026-12 (`api-surface.md`, "Outlook: init-time API"). Its changes are on the
site, in RSS and in Slack at once; email gets them only as `OUTLOOK_ALERTS` allows: `off` (the default) —
nobody, `on` — every subscriber, or a comma-separated list of subscriber addresses — only those (a test inbox
for the first real Outlook rollouts). Held back, a subscriber's email is built as if Outlook's API were still
not reflected (`withoutOutlookApi`): an Outlook host file's new version has no API changes and is Low, so a
build that changed only Outlook sends nothing (and no "update"), and a mixed build lists only the rest. A
removed Outlook file stays High, as before. Rollback emails follow the same rule.

## Watchlist

An entry is a `pattern` (`Office.context.ui.displayDialogAsync`, `Excel.Range.*`) plus an optional host
filter (`excel`, `word`, …). Subscribers edit it on `/settings`; the CLI still works for the operator:

```sh
npm run watch -w backend -- you@company.com "Excel.Range.*" excel
```

Matching (`matchesWatch`), case-insensitive:
- exact path;
- a `.*` wildcard — any change inside it;
- an ancestor was removed or changed kind (if `Excel.Range` is gone, that affects `Excel.Range.applyFilter`);
- a change in the DDA name registry for the watched method: `Office.context.ui.displayDialogAsync` hangs
  off runtime objects we cannot reflect, but its name is listed in `OSF.DDA.AsyncMethodNames`.

A subscriber with a watchlist is alerted only on a match, and the severity is computed over the matching
changes only. Without a watchlist — any rollout of the channel **that changed the public API, or is High**
(e.g. a removed file); a new build with zero API changes is not worth an email (`emailWorthy`). Then the
`minSeverity` filter applies. Slack gets every confirmed group regardless.

## Alert batching

**Confirmation first.** A group may alert as a rollout only once one of its files has been sighted in at
least `CONFIRM_RUNS` (2) runs, or has completed (`groupConfirmed`). A single-run sighting is a short CDN
incident, not a release: on 2026-10-15 at 16:16 UTC five of eight edges returned 404 for
`onenote-winrt-16.00.js` — OneNote add-ins on Windows served by those edges would not have loaded — and
every run after served the file again. Before this rule that produced a "files removed" (High) alert, which
was wrong as a *rollout* alert. Unconfirmed groups stay pending and, if never seen again, are abandoned
after 24 h without an alert; the site applies the same rule and never shows them (`listGroups`,
[`web.md`](web.md)). **The data is kept** (the rollout document with its share history; per-run
samples in `snapshots`, TTL 30 days) — surfacing such incidents is planned (`docs/tasks/PLAN.md`, #10).

**Rollbacks always alert.** When every file of a confirmed group has been abandoned (no sampled edge has
served it for 24 h), Microsoft pulled the build back (`groupRolledBack`). `notifyRollback` sends a
"pulled back" email to every subscriber of the channel — also when the build changed no API and regardless
of `minSeverity` — and a Slack line; watchlist subscribers only when the build touched a watched API. The
group gets `rollbackNotifiedAt`, so it alerts once. Only groups abandoned within the last 7 days are
considered. A one-run incident is never confirmed, so it never produces a rollback alert either.

A new version reaches the host files one by one over several runs (prod 16.0.20606: 14 files, then 26). An
alert goes out once the channel has had no new rollouts for `ALERT_QUIET_MINUTES` (20 min): one message per
target build — how many files, what share of edges, which API changes (one line per path with the list of
files). Alerted rollouts get `notifiedAt`. Counts are the site's: unique changes by path and kind first, the
files that carry them second (`countChanges` and `apiChangesLine` in `web/queries.js`) — the subject ends
with "— 12 API changes", the first line of the text and Slack say "12 API changes in 21 files", and the
email's "API changes" fact is the same 12.

**One alert per build, then updates.** Files of a build that reach the CDN after its alert are a new batch
of the same group. A subscriber who already got an email about the group (a `deliveries` row) gets an
**update** only if the batch brought API changes (by path and kind, after their watchlist) that earlier
batches did not — the email lists only those, the subject ends with "— update, N new API changes".
Otherwise the batch is marked notified silently. Once a group has been alerted on, every later email about it
carries only changes not sent before — also to someone who subscribed in between, and for groups alerted
before the queue existed. Slack gets the same: one line per build, then updates
only with new changes.

## Loader security defaults (`loader-flags-changed`)

A new `office.js` whose security-default flags differ from the stable loader's (`loaderFlagsEvent` in
`pipeline/run.js`, flags in [`crawler.md`](crawler.md)) gets `flagsChanged: true` and severity **High**,
whatever its API diff says (`reclassify` never lowers it). The main case: the legacy endpoint adopting the
OneCDN defaults — add-ins that depend on MicrosoftAjax (`Sys.*`, `Type.registerNamespace`) would break
edge by edge. Confirmation is as for every group (`CONFIRM_RUNS`). The alert (subject "loader security
defaults changed"), Slack and the rollout page carry `flagsChangeNotice`: "Office.js loader on <channel>
changed security defaults: isOsfSecurityDefaultsEnabled <old>→<new>, osfLoadMsAjax <old>→<new>. …" with a
link to Microsoft's CDN page. It goes to every subscriber of the channel, watchlist or not, and also when the
group was alerted on before (the loader can change without a new build).

## OneCDN channels: one alert per build

OneCDN serves the same host files as the legacy endpoint, so one build is a group on `prod` and on
`onecdn-prod`. Subscribers choose production or beta, not an endpoint: a OneCDN channel reaches the
subscribers of its legacy channel (`legacyOf`). Alerts and rollbacks — email and Slack alike — go out from
legacy channels as before; a OneCDN channel alerts only for `loader-flags-changed`, or for a build legacy
has not shown (no rollout of that group on the legacy channel and no legacy file stable on that build —
`alertsFromChannel`). A build that reaches OneCDN first is therefore alerted from OneCDN, and once more
when it reaches legacy. A skipped OneCDN batch is still marked notified. Links in every alert go to the
track's page (`/rollouts/prod|beta/<build>`), which shows both endpoints.

## Delivery queue

Alerts are not sent inline: `notifyGroup` and `notifyRollback` render every message and insert it into
`deliveries` (one row per recipient — subscriber email or the Slack webhook — unique by `key` + transport +
subscriber, so a re-run does not queue twice), then mark the rollouts. `flushDeliveries` runs at the end of
`notifyPending` after every crawl: it sends whatever is queued; a failure (Brevo or Slack down) stays queued
with `attempts` and `lastError` and is retried on the next crawl, up to `MAX_ATTEMPTS` (24, about four
hours), then gets `failedAt`. An email to a subscriber who unsubscribed in the meantime is dropped. Rows
expire after 90 days (TTL).

## What the emails look like

`email-templates.js`: `confirmEmail` (double opt-in), `welcomeEmail` (first confirmation), `alertEmail` (rollout) and `rollbackEmail` (pulled back) in the site's style — dark
`#060607` background, white as the only bright accent (button, headline number, share bar), severity
colours (`#ff5b6b` / `#f2b544` / grey), API paths in a monospace font. Email clients ignore `<style>`, web
fonts and flexbox unevenly, so the layout is nested tables with inline styles, colours are repeated as
`bgcolor` attributes, the width is ≤ 560 px, and a hidden preheader sets the inbox preview line. Every email
also has a plain-text part.

An alert shows: severity and channel, the build, a sentence about the release (past tense when complete),
edge share with a bar, files / API changes / status, up to 25 changes (one per path, with hosts; "… and N
more"), a button to the rollout page and a footer with the unsubscribe link. Every email's footer (`layout`)
also carries a quiet "Support silentship on Ko-fi" link (`SUPPORT_URL`), in the footer's faint colour; alert
and rollback plain-text parts end with it too. Change kinds are spelled out
("enum values changed" instead of `enumChanged`).

**Preview with real data** (the newest high-severity group — confirmation, rollout and rollback emails;
dummy tokens, nothing marked as sent):

```sh
node backend/src/cli.js mail-preview you@example.com
```

It needs `BREVO_API_KEY`, so run it where that key is set (on the server).

## Delivery channels

- **Email** — Brevo transactional API (`POST /v3/smtp/email`), sender `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME`;
  in production `silentship <alerts@silentship.dev>`. Without `BREVO_API_KEY` the email is printed to the
  log (development). DNS for deliverability — `docs/SETUP.md`.
- **Slack** — `SLACK_WEBHOOK_URL`, one message per build for the whole channel (not per subscriber; OneCDN only as above), plus
  updates with new API changes. Both go through the delivery queue.
