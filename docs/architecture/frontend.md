# Frontend (Next.js)

Code: `frontend/` — Next.js 16 (App Router, Turbopack), React 19, JavaScript. Port 3000.

> Next 16 has breaking changes compared with older versions. Before editing, read the docs bundled in
> `node_modules/next/dist/docs/` (see `frontend/AGENTS.md`).

## Pages

| Route | File | Rendering |
|---|---|---|
| `/` | `app/page.js` — first screen: the headline, the subscribe form and the figure fill it; under it the CDN right now in four facts (`components/ChannelStatus.js`); sections (`components/Section.js`): builds (`components/Rollouts.js`), how it works (`components/HowItWorks.js`), the GitHub Action (`components/ActionTeaser.js`), the 3 newest notes (`components/LatestNotes.js`). Data is one `/api/home` snapshot, then `/api/live` | SSR on every request (`force-dynamic`) |
| `/rollouts/[channel]/[group]` | `app/rollouts/[channel]/[group]/page.js` — one release of a track (`prod`, `beta`): a progress bar per endpoint (appsforoffice, onecdn; `legacy`/`onecdn` in the data) with share and completion time, facts, one file table, "Host files byte-identical on both endpoints" or the files of this build that differ, files "not yet on" an endpoint still on an older build, the `loader-flags-changed` notice only when the flags changed. `/rollouts/onecdn-prod/*` and `/rollouts/onecdn-beta/*` → 301 to the track's page (`redirects` in `next.config.mjs`) | SSR on every request |
| `/reference` | `app/reference/page.js` — hub by build, newest first: the types each build changed, with their severity in that build; two filters in `components/HubFilter.js`: the application (All apps, Excel, Word, PowerPoint, Outlook, OneNote, Visio, "Common API"; each type's `app` from `/api/types`, the same rule as alerts; every application is listed, one without changes says so; kept in the hash, `/reference#excel`) and every change by default or "Documented only"; both CSS only, every row stays in the HTML, build headers carry counts and severity per application (`data-for`); the latest 4 builds open, older ones in one `<details>`; "new" on types first changed in the last 7 days; an A–Z index of every changed type at the end. Data: `builds` per type from `/api/types` | SSR on every request |
| `/settings` | `app/settings/page.js`, `components/Settings.js` — a subscriber's channels, minimum severity, applications (checkboxes, all ticked = no filter) and watchlist; token from `#token=…` (then removed from the address bar), from this browser's memory (`lib/account.js`, localStorage) or from a sign-in code (`components/SignIn.js`); `?welcome=1` after confirming shows "You're subscribed"; "Forget this browser" clears the memory ([`alerts.md`](alerts.md)). "Alerts" in the nav (hidden on phones ≤ 420 px) and "Manage your alerts" under the subscribe form lead here; a remembered subscriber sees their address instead of the form (`components/Subscribe.js`). `noindex`, not in the sitemap | static at build time |
| `/reference/[type]` | `app/reference/[type]/page.js` — one API type: state per channel, advice, change history, related types; wording in `lib/apiType.js` ([`seo.md`](seo.md)) | SSR on every request |
| `/notes` | `app/notes/page.js` — every note, newest first | SSR on every request |
| `/notes/[slug]` | `app/notes/[slug]/page.js` — one note: Markdown from `/api/notes/:slug` rendered by `renderNote` (`lib/noteText.js`); unknown slug → 404 | SSR on every request |
| `/admin` | `app/admin/page.js`, `components/Admin.js`, `components/NoteEditor.js` — the owner writes and publishes notes ([`notes.md`](notes.md)). `noindex`, disallowed in `robots.txt`, cannot be framed | static at build time |
| `/developers` | `app/developers/page.js` — documentation of the public API `/api/v1` ([`web.md`](web.md)): basics, limits, the compatibility rule, fields, errors; linked as "API" in the nav (hidden on narrow screens, like RSS was; RSS moved to the footer) | static at build time |
| `/github-action` | `app/github-action/page.js` — how to use the GitHub Action ([`github-action.md`](github-action.md)): the example workflow (`lib/actionExample.js`, also on the home page), inputs, outputs, limits | static at build time |
| `/privacy` | `app/privacy/page.js`; operator details in `lib/site.js` | static at build time |
| `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/opengraph-image` | [`seo.md`](seo.md) | — |

**One UI for both endpoints.** The crawler has four channels, but the site shows two tracks — production and
beta (`CHANNELS` in `lib/format.js`) — because the legacy and OneCDN endpoints serve byte-identical host files
(`ENDPOINTS`: `appsforoffice.microsoft.com`, `officeapis.public.onecdn.static.microsoft`). The home page has
one block for the CDN. On top, four facts: production and beta (the build each track settled on, then "Complete since …", or
the release in flight with a share line and its progress per endpoint, `endpointProgress`: "appsforoffice 44% · onecdn 51% of
edges"), the release in flight or the newest one, and the last check ("Same build on both endpoints" only between
rollouts). Under them, with no divider, the list (`components/Rollouts.js`): a row per rollout, i.e. per build and track, with its four facts on
the module lines (build, track, API changes, severity and status); a row names an endpoint
difference (`divergence`: "N files differ", "loader flags changed") only when the endpoints diverge on the same build, and
a neutral "not yet on onecdn" (`notYetOn`) while one endpoint still serves files on an older build. API counts everywhere
are unique changes first, files second (`apiChangesText`: "5 API changes in 19 files"; a tooltip in the list). There is no
endpoint filter. A build is named per endpoint
only where it is settled ("appsforoffice 16.0.20626 (complete) · onecdn rolling out, 51%"): `endpoints[].build` is one
file, `office.js`, and can finish long before the host files, so it never names an endpoint's build mid-rollout.

A change lowered on some platforms keeps the highest severity on its row, with the reason under it (`loweredText`:
"Medium on Word on iOS and web: WordApiDesktop 1.3 is not GA there."), on rollout and API type pages; the Files tab
shows the file's own severity and `severityNote`.

**A release page explains itself** (`releaseSummary` in `lib/format.js`): one sentence on what rolls out
where, since when and on what share, and a verdict by severity — no public API changes / only preview or
undocumented APIs / no breaking changes to documented APIs / "Documented API changed: N changes", for High
with up to three biggest groups ("Word.LineFormat: 8 members removed"). Then "Get email alerts →" (the home
form, `/#subscribe`) and "Write-up →" for a note whose front matter lists the build in `builds`. Dates in the
facts are relative with the absolute UTC time next to them (`When` in `components/ui.js`). Files one
endpoint has not served yet read from the new version's side: "New version seen on appsforoffice only (8): …",
with a hint that shares are averages over all sampled responses.

## Notes

Write-ups (e.g. a rollout we watched end to end) come from the backend (`lib/notes.js`) and are written at `/admin`:
fields, publishing and the files in `content/notes/` are in [`notes.md`](notes.md). The text is GFM Markdown rendered
with `marked` (`lib/noteText.js`, shared with the admin preview); a line `<!-- subscribe: lead text -->` puts the site's
subscribe form there. Images go to `frontend/public/notes/` (this still needs a deploy) and are linked as
`/notes/<file>`; links to the site are relative. The hub, the home page, rollout pages, the sitemap, `llms.txt` and the
notes feed `/notes/rss.xml` pick a published note up at once. With the backend down, `/notes`, the feed, the sitemap
and `llms.txt` answer with an error rather than without notes; the home and rollout pages only leave them out. Styles:
`.prose.post` and `.post-list` in `globals.css`.

## Talking to the backend

- Server components call the backend directly (`lib/api.js`, `API_URL`, default
  `http://127.0.0.1:$API_PORT`). With `apiGetOr`, a down backend renders an empty page instead of an error.
- Browsers only talk to the frontend's origin; `/api/*`, `/rss.xml`, `/confirm`, `/unsubscribe` and `/health`
  are proxied by rewrites in `next.config.mjs`. No CORS needed.
- `next.config.mjs` loads the root `.env` (`process.loadEnvFile`) — the same one as the backend. `API_URL`
  is resolved when the server starts, not at build time, so one build works with any backend.
- `NEXT_DIST_DIR` — a different build folder (a second instance next to the running one).

## Live updates

One `EventSource` per tab (`components/Live.js`, `LiveProvider`): the headline, facts and the table
update in place; a rollout page calls `router.refresh()` (`LiveRefresh`).

**Nav "Rollouts"** is `SectionLink`: a plain `#rollouts` anchor on the home page, so every click scrolls there
(next/link does nothing when the URL, hash included, is already the target), and a `/#rollouts` link elsewhere.

**The nav badge** (`LiveBadge`) has three states: `connecting` — a dot without a label, which is what the
server-rendered HTML shows (bots and link previews must not read "Offline"); `live` once the stream answers;
`offline` only after a real stream error (EventSource keeps reconnecting).

**Headline** (`components/Headline.js`): the h1 is a fixed promise under a live line, "Office.js changelog · no rollout in
progress" or "… · rolling out, 37% of sampled edges" (`mainRollout`: production first, then beta). Any release the RSS feed
or an alert has (confirmed, rolling on either endpoint) shows there: the headline, facts, table and the "N with
high-severity changes" counter all read one snapshot, and a live snapshot older than the server render never replaces it
(also in the list's counter). The wording is deliberately about the CDN's share, not users': we measure edge responses, and
a user gets the new version when Office next loads the add-in from such an edge.

## Design

Dark and flat: no card backgrounds, hierarchy from type, spacing and hairlines, colour for severity only.

- **Grid** (`.grid`, `.thirds` in `globals.css`): twelve columns with a 24px gap, used as four modules of three. On the
  home page and in the footer every block starts on one of the four module lines: a section has its heading in the first
  module (the rail) and its content in the other three. A new block goes on these lines, not on columns of its own.
- **Dividers** are full-width hairlines only: one above each section and each rollout row. The line under the last row is
  the next section's own. The facts and the rollouts are one block, so no line parts them. A frame is for code only.
- **Dots are the accent, used twice.** The hero figure (`Fog.js`, `lib/fog.js`): a fog of 70 000 dots (26 000 on a phone) that comes up
  out of the dark and fills the whole first screen: a third of the dots drift over it in faint banks, the rest thicken in the slot (`.scene`)
  towards a knot they never quite tie. It is dim behind the words and the nav and parts under the pointer.
  It never becomes a wave and does not react to scroll: the wave belongs to the footer. Plain WebGL, no dependency, one draw call: a dot is 16 bytes that never change, and the vertex
  shader does the rest. It runs in a worker (`lib/fog.worker.js`), because starting WebGL holds a thread long enough to
  cost Lighthouse 25 points on the main one. It stops off screen, caps the pixel ratio at 1.5 and drops dots on a device that cannot keep up;
  without a graphics card and under `prefers-reduced-motion` it is one still frame. The wave (`Wave.js`), the upper edge of the footer on every page: a halftone whose dots grow
  until they merge into the footer's colour; `PAPER` there and `--paper` in `globals.css` must be the same value. It swells
  under the pointer. Dot fields and a dot-matrix face for the data itself were tried and dropped: they were hard to read
  and repeated what the text says.

2D canvas figures (the wave) only draw: sizing, the frame loop (stopped off screen) and the still frame under
`prefers-reduced-motion` are in `lib/useDotCanvas.js`. `--muted` and `--faint` keep at least 4.5:1 on the page's background. The product name in
the UI is **silentship** (`silentship.dev` only as an address).

The footer (`components/Footer.js`, every page) is the only light surface: a link to the subscribe form, three groups of
links (Privacy with `rel="nofollow"`: the page is `noindex`), both endpoints and the scope limit. On a rollout page the
visible labels of its sections are a tab and table column headers, which cannot hold a heading; visually
hidden `<h2>` (`.sr-only`) give the page its outline ("Edges on new version", "API changes (N)" / "Files (N)")
for screen readers and crawlers without changing the look.
