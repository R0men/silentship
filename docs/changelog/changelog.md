# Changelog — index

## Known issues

- 🟠 **`@babel/parser` 8 is not adopted:** a parser change alters every stored `bodyHash` and would flood the diff
  with false "implementation changed". Dependabot ignores its majors and `parser-pin.test.js` fails on one; the
  upgrade is a deliberate step (`architecture/api-surface.md`, "Body hash and the parser").
- 🟠 **The site partly returns errors for ~20–60 s during a deploy** — `npm run build` writes into the same
  `.next` folder the running Next process serves from (`deploy/deploy.sh`). Moving a finished `.next` from
  another folder does not work: Next 16 bakes the `distDir` name into its chunks. An option is release
  folders behind a symlink, with the unit's `WorkingDirectory` pointing at the symlink.
- 🟠 **After `complete`, older edges cannot be seen:** samples ask `If-Modified-Since` the new version's date, so an
  edge still on an older version answers `304`, which counts for the stable version. Only the unconditional sample
  of a full-refresh run can notice one, so a rollback after `complete` may go unreported. The CDN sends no `ETag`.
- 🟠 **OneCDN releases before this fix have incomplete API diffs:** the worker failed on most of their files, so
  those rollouts hold few API changes. The site and alerts take a release from legacy, which is complete.
- 🔵 **Daily snapshot files are not yet checked with the real `mongoexport`:** tests use stubs. After the first
  nightly run look at `snapshots/` in `BACKUP_DIR`; it must run before 2026-11-14 to keep the 2026-10-15 incident
  (`../tasks/PLAN.md`, #10).
- 🔵 **Outlook API changes are held from email** (`OUTLOOK_ALERTS=off`): after the first Outlook rollout looks
  right on the site, set it to a test address on the server, then to `on`; then answer the user who reported
  Outlook (`../tasks/PLAN.md` #13).
- 🔵 **The 2016 Outlook file (16.0.6807) is reflected without its init:** it needs MicrosoftAjax and builds its
  mailbox another way (`architecture/api-surface.md`, "Outlook: init-time API").
- 🔵 **The private archive has no copy off the server:** set `ARCHIVE_REMOTE` (`../SETUP.md`, "Backups").
- 🔵 **OneCDN edge spread:** compare how many distinct edges each endpoint reaches from the server, by the
  `a=` field of `Akamai-Request-BC` (`architecture/cdn-facts.md`); from one home network both landed on the
  same edge.
- 🔵 **Operator details on `/privacy` are a placeholder** (`frontend/lib/site.js`: `operator`).

## History

- **2026-12-31** — [2026-12-31.md](2026-12-31.md)
  - `[Style]` The first screen is only fog: it no longer rises from a wave or sinks into one
  - `[Bug Fix]` `/reference` lists every application, also Outlook and Visio, which have no changes yet
  - `[Style]` The fog covers the whole first screen as a faint haze, thicker on the right
  - `[Feature]` A line under the subscribe form: every build in Slack through its RSS app

- **2026-12-26** — [2026-12-26.md](2026-12-26.md)
  - `[Feature]` GitHub Action: a new Office.js build starts an add-in's own tests; `/github-action`
  - `[Style]` Home page on one grid: a headline that says what the site is for, four facts and the rollouts as one block, how it works, readable text
  - `[Style]` A fog of dots on the first screen, a halftone wave and a light footer on every page

- **2026-12-22** — [2026-12-22.md](2026-12-22.md)
  - `[Docs]` Note: Microsoft will require the new Office.js URL, what to check before May 2027
  - `[Feature]` Admin page `/admin`: notes are written, previewed and published without a deploy
  - `[Docs]` README, TECH and llms.txt: the new URL is recommended again and will be required by Marketplace

- **2026-12-21** — [2026-12-21.md](2026-12-21.md)
  - `[Docs]` Note: Office.js 16.0.20807, ribbon visibility goes through the host on Windows and Mac behind a switch
  - `[Docs]` Sitemap/Bing known issue closed; task 14: admin panel for notes

- **2026-12-13** — [2026-12-13.md](2026-12-13.md)
  - `[Infra]` A pinned `@babel/parser` major and body-hash corpus guard every stored hash; Dependabot skips its majors
  - `[Feature]` Outlook's API is reflected: the mailbox and the four item types; Outlook changes held from email until `OUTLOOK_ALERTS` allows
  - `[Docs]` Note: Outlook's API only exists after the host starts it, and what that hid

- **2026-12-12** — [2026-12-12.md](2026-12-12.md)
  - `[Bug Fix]` A 404 seen in only one run no longer creates a removal rollout; a removal needs two runs in a row

- **2026-11-25** — [2026-11-25.md](2026-11-25.md)
  - `[Feature]` `/reference` filters by application (Excel, Word, PowerPoint, Outlook, OneNote, Visio, Common API)
  - `[Feature]` Alerts only for the applications a subscriber chooses, several at once
  - `[Feature]` Sign-in to alert settings by an emailed code; confirming opens the settings; the browser remembers the subscriber
  - `[Feature]` Public read-only API `/api/v1` (no key, CORS, rate limited, stable format), documented at `/developers`; API in the nav, RSS in the footer
  - `[Infra]` The frontend listens on 127.0.0.1 only

- **2026-11-21** — [2026-11-21.md](2026-11-21.md)
  - `[Bug Fix]` Microsoft's docs went back to appsforoffice: OneCDN is no longer called recommended, the loader-flags notice links our endpoints note
  - `[Feature]` Notes show when they were updated
  - `[Feature]` SEO: a beta page with the same API changes as production points to it; undocumented API pages are `noindex`
  - `[Bug Fix]` SEO: titles and descriptions fit search results; `/reference` names a single change by its path
  - `[Feature]` SEO: "Office.js changelog" in the home h1, "Office.js <build>" on release pages, own link previews, HSTS
  - `[Docs]` SEO rules and checks; IndexNow planned

- **2026-11-20** — [2026-11-20.md](2026-11-20.md)
  - `[Bug Fix]` A generated `set`/`toJSON` that changed with a new or removed member is Low
  - `[Bug Fix]` Documented APIs reached through an object (`Office.ribbon`, `Office.context.*`) are no longer undocumented
  - `[Feature]` Home headline leads with the latest release when nothing rolls out
  - `[Style]` Release verdict counts only the changes that carry the severity; "Implementation" explained
  - `[Docs]` Privacy and README promise only what exists; notes on 16.0.20710 and 16.0.20626/20702
  - `[Infra]` Umami ignores the URL hash; Next.js 16.4.6; fast-uri fix
  - `[Feature]` Alert settings on `/settings`: channels, minimum severity, watchlist; "Manage alerts" in every email
  - `[Feature]` `/reference` hub grouped by build with a "Documented only" filter; latest notes on the home page

- **2026-11-06** — [2026-11-06.md](2026-11-06.md)
  - `[Bug Fix]` A rollout completes only after 6 runs on 12 different edges (or 36 runs in any case)
  - `[Bug Fix]` OneCDN builds get complete API diffs; a failed diff says so
  - `[Bug Fix]` Home cards name a build only where it is settled
  - `[Feature]` Release and API type pages explain a lowered severity
  - `[Feature]` `/reference` is the Office.js API changelog; its description follows the newest change
  - `[Infra]` Fewer database reads and writes: run cache, informative snapshots only, TTL 30 days
  - `[Infra]` Snapshots outlive the TTL: daily files in the nightly backup, `readSnapshots` joins them with MongoDB
  - `[Infra]` A failed nightly backup pings the healthcheck
  - `[Infra]` `.env.*` and local task files are ignored
  - `[Docs]` Known issues updated

- **2026-10-30** — [2026-10-30.md](2026-10-30.md)
  - `[Docs]` Note: Word.LineFormat lost 8 documented properties in Office.js 16.0.20619
  - `[Feature]` Severity follows the platforms where a requirement set is production; `reclassify --dry-run`
  - `[Docs]` Tests for a stalled rollout that is pulled back
  - `[Style]` Footer links in one style; `/privacy` also sends `X-Robots-Tag: noindex`

- **2026-10-27** — [2026-10-27.md](2026-10-27.md)
  - `[Bug Fix]` Home headline names the release in flight and its severity; cards show both endpoints and the previous build
  - `[Bug Fix]` A release is dated from the endpoint that served it first; dates show UTC next to "ago"
  - `[Bug Fix]` No "not yet on onecdn" on a build OneCDN started on
  - `[Feature]` Release pages explain themselves: summary, verdict, email alerts and write-up links
  - `[Bug Fix]` Emails and Slack count unique API changes, as the site does
  - `[Feature]` Footer contact `hello@`; notes feed `/notes/rss.xml`
  - `[Feature]` Subscriber source, welcome email, Reply-To
  - `[Infra]` Healthcheck ping after every crawl; nightly backups with rotation and off-site copy

- **2026-10-23** — [2026-10-23.md](2026-10-23.md)
  - `[Bug Fix]` Home page and its live updates come from one snapshot, never older than the RSS feed
  - `[Bug Fix]` Endpoints compared only on the build both serve; the rest is "not yet on <endpoint>"
  - `[Feature]` Unique API changes lead everywhere: "5 API changes in 19 files"
  - `[Style]` Header logo is the white arrow

- **2026-10-21** — [2026-10-21.md](2026-10-21.md)
  - `[Feature]` Home page title leads with "Office.js changelog"
  - `[Feature]` `/privacy` is `noindex` and out of the sitemap

- **2026-10-20** — [2026-10-20.md](2026-10-20.md)
  - `[Feature]` Notes: `/notes`, the first note on what the new Office.js CDN endpoint changes
  - `[Feature]` Rollout pages link the endpoints note
  - `[Bug Fix]` A note with an invalid date fails the build instead of the sitemap; sitemap uses `updated`

- **2026-10-19** — [2026-10-19.md](2026-10-19.md)
  - `[Feature]` OneCDN endpoint (`officeapis.public.onecdn.static.microsoft`): channels `onecdn-prod`, `onecdn-beta`; a new channel's first run is a baseline
  - `[Feature]` Loader security-default flags; `loader-flags-changed` is High
  - `[Feature]` One alert per build across both endpoints (email and Slack)
  - `[Feature]` One UI for both endpoints: two tracks, one page per build, divergence shown only when it exists
  - `[Style]` Neutral live badge in server HTML, footer links, both endpoints in the description
  - `[Feature]` Channel card shows the latest release when nothing rolls out
  - `[Style]` Ko-fi support link in the site footer and in emails
  - `[Bug Fix]` "Rollouts" in the nav did nothing on a second click

- **2026-10-17** — [2026-10-17.md](2026-10-17.md)
  - `[Feature]` Umami events: `open_rollout`, `view_rollouts`, `subscribe_start`
  - `[Feature]` API type pages `/reference` with status, advice, error messages and history
  - `[Bug Fix]` Preview API changes saved before classification showed as High
  - `[Bug Fix]` Overlapping crawls created duplicate rollouts: crawl lock in MongoDB, unique rolling index
  - `[Style]` Rollout list columns no longer shift with the counts
  - `[Bug Fix]` SEO: preview image on every page, honest llms.txt and sitemap
  - `[Feature]` Structured data (JSON-LD) on every page

- **2026-10-15** — [2026-10-15.md](2026-10-15.md)
  - `[Infra]` Repository, CI and automatic deploys to the VPS
  - `[Feature]` SEO: generated sitemap.xml, robots.txt, canonical URLs, Open Graph
  - `[Feature]` llms.txt
  - `[Feature]` Umami analytics and the `subscribe` event
  - `[Feature]` Emails go out from `silentship <alerts@silentship.dev>`; subscriptions are open
  - `[Style]` HTML emails in the site's style; `mail-preview` command
  - `[Style]` One product name — silentship; launch banner removed
  - `[Docs]` Documentation restructured and translated to English
  - `[Bug Fix]` Rollout alerts need confirmation and API changes; rollbacks always alert
  - `[Bug Fix]` The site shows only confirmed rollouts; counters count builds
  - `[Bug Fix]` Removals are grouped per file
  - `[Bug Fix]` Email links no longer change a subscription on GET
  - `[Bug Fix]` Alerts are queued and retried; one alert per build, then updates
  - `[Bug Fix]` Subscribing an address that is already subscribed
  - `[Bug Fix]` Size limit on CDN responses
  - `[Bug Fix]` Per-address limits on subscribe emails
