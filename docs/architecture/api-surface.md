# API surface, diff and severity

Code: `backend/src/analysis/` — `surface-runner.js` (isolated process), `surface-worker.js`, `sandbox.js`
(stubs), `surface.js` (traversal), `fn-hash.js` (`bodyHash`), `diff.js`, `classify.js` (renames, status),
`api-catalog.js` (catalogue from `@types`). Called from `analyzeRollout` in `backend/src/pipeline/run.js`.

## Why not a static AST

The code is minified: classes are `n.prototype.applyFilter=function(e){…}` inside closures; rebuilding
`Excel.PivotField.applyFilter` statically would mean interpreting the bundle. Reflecting the live objects
gives the exact tree.

## How the surface is taken

1. The file runs in `node:vm` inside a **child process** with a timeout (90 s) and a memory limit
   (`WORKER_MAX_MB`, 1024). `vm` is not a security boundary: code can easily reach the real `process`
   through outer-realm objects (verified). So the worker is locked down:
   - **empty environment** (`env: {}`; only `SystemRoot` on Windows) — `MONGODB_URI`, `BREVO_API_KEY` and
     other secrets are not there to read;
   - **Node permission model** (`--permission`): it may read only its own code, `node_modules` and the
     files under analysis; writes, child processes, worker threads and native addons are denied (verified
     with an escape script: `ERR_ACCESS_DENIED`);
   - Node 22's permission model does not restrict the network yet — if needed, do it at the OS level (firewall).
   Workers run one at a time: each may use up to `WORKER_MAX_MB`, and small VPSes have little RAM.
2. Global stubs: `window/self/top`, `document` as a "deep" Proxy (any property is a no-op function/object),
   timers are no-ops.
3. Roots traversed: `Office, OfficeExtension, Excel, Word, PowerPoint, OneNote, Visio, OfficeCore, Outlook`
   + `OSF.DDA.AsyncMethodNames/SyncMethodNames` (where names such as `displayDialogAsync` live).
4. Members prefixed with `_` are internal and skipped. Cycles are handled with a `WeakMap` (a repeated
   object is written as a `ref` to its first path).
5. Node kinds:
   - `class` — a function with own prototype members; prototype and static members become children;
   - `function` — `arity` (`fn.length`) + `bodyHash`;
   - `property` — an accessor on a prototype (get/set);
   - `enum` — an object whose values are all strings/numbers; the values are kept;
   - `namespace` — any other object, recursed into (depth ≤ 8);
   - `value` — a primitive; only its type is kept.
6. The result is a flat map `path → node` (`Excel.Range.getCell` …), cached in the archive as
   `surfaces/v3/<sha>[@<loaderSha12>[+outlook-<platform>-<stringsSha12>]].json` together with any execution
   error. When reflection changes, bump the cache version (`SURFACE_CACHE` in `run.js`; v3: the Outlook init).

**`bodyHash` without minifier noise.** Between builds the minifier renames local variables, so a hash of
the raw `fn.toString()` would always change. Normalization: tokenize the body with `@babel/parser`, replace
identifiers with `$` **except** property names after `.` and object keys; strings and numbers stay. The
hash is sha256 of the normalized token stream.

> ⚠️ **Body hash and the parser: never update `@babel/parser` casually, above all to a new major.**
> `bodyHash` is stored with every reflected version in the private archive (`SURFACE_CACHE`). The next
> build is hashed by whatever parser is installed then. If a new parser builds a different AST (other node
> types, positions or identifier handling), **every function** of the new build differs from the stored
> previous build: hundreds of false "Implementation changed" (Medium) on the site, in RSS and in email
> alerts. Tests that diff two versions hashed by one parser cannot see it.
>
> Guards: `backend/test/parser-pin.test.js` pins the major (7) and the hashes of a corpus of function
> shapes, and fails if either changes; `.github/dependabot.yml` ignores `@babel/parser` majors, so a new
> one does not ride along in the weekly group (it did in PR #14, 7 → 8). **Never "fix" the test by
> replacing the expected hashes.** To move to a new parser deliberately: on a branch, update it, bump
> `SURFACE_CACHE` in `pipeline/run.js` (so stored versions are re-reflected with the same parser), diff
> a real build against its predecessor from the archive and confirm no mass `bodyChanged`, then update the
> pinned values and the major in the test, all in one commit. `crawler/loader.js` and
> `analysis/api-catalog.js` use the same parser (the loader's file map, the API catalogue); their tests
> cover the output.

**Loader first.** Host files expect `office.js` to have run already (`OSF._OfficeAppFactory` etc.). Without
the loader PowerPoint web gave 60 paths, with it ~2,000. So the host file runs after the loader, and entries
identical to the loader's own surface are removed from the result (they belong to `office.js`; otherwise
every loader change would repeat in ~40 host files). Both sides of a diff (from and to) are reflected with
the current stable loader, so the difference comes from the host file only. The `document.currentScript`
stub points at the CDN path, because otherwise the loader refuses to initialize. Unknown globals
(`HTMLScriptElement is not defined`) are stubbed automatically and the run is retried.

**Metadata-built classes (since 16.0.20606).** Newer builds no longer describe `Excel.Range` and other
classes in code. Each class is a shared stub that builds its prototype from metadata
(`["getCell","Range",2,…]`) the first time an instance is created. Without handling this, reflection saw 672
`Excel.*` members instead of ~4,000, and 20528 → 20606 would have produced thousands of false "removed". So
before traversal every such stub is instantiated once with dummy arguments (`materializeLazyClasses`).

**Generated wrappers.** Methods of such classes are one and the same function with `length = 0` and a
shared body. If a body is shared by at least 5 members (`GENERIC_MIN_SHARED`), the node is marked `generic`,
and only its appearance and disappearance are compared, not arity or body.

Result on production (2026-10-14): Excel/Word ≈ 5,000–5,500 paths, PowerPoint/OneNote ≈ 2,000, Visio ≈ 1,500;
Outlook ≈ 430–450 since the init below (2026-12, local archive), 20–45 before it.

## Outlook: init-time API

Excel, Word and PowerPoint define their namespaces when the file loads. Outlook host files do not: the whole
Outlook module (`MailboxEnums`, `OutlookBase`, `Office.cast.item`, the real `OSF.DDA.OutlookAppOm`, the item
factories) is defined inside `OSF.InitializationHelper.prototype.loadAppSpecificScriptAndCreateOM`, which only a
real Outlook host calls. Until 2026-12 reflection saw only the Common API in them (23–45 paths, no error), so
every Outlook rollout read as "0 API changes".

So for an Outlook host file the worker does what the host would (`runOutlookInit` in `surface.js`):

1. It runs `office_strings.js` between the loader and the host file, as the loader does. The pipeline passes
   the channel's stable copy for the first `LOCALES` entry, the same for both sides of a diff, so a strings
   rollout never reads as an Outlook change; it is the only extra file the worker may read. The file fills
   `Strings` through MicrosoftAjax's `Type.registerNamespace`, and its fallback writes to a misquoted name, so
   an empty `Strings` is defined first (`STRINGS_PRELUDE`).
2. After the scripts, it calls the init with a stub `this` and a stub context whose `get_appName()` is the
   platform's app (`OUTLOOK_APP_NAME`: web → `OutlookWebApp`, win32 and mac → `Outlook`, ios → `OutlookIOS`,
   android → `OutlookAndroid`). Which files are Outlook and their platform come from the file name in the
   loader's map (`hostReflection` in `run.js`), never from the code.
3. It answers the mailbox's request for initial data once (this defines its members, non-configurable), then
   builds the item of each mode with `initialize({ itemType })`.
4. The mailbox is reflected as `Office.context.mailbox.*`, without what is ours or not API (`initialData`,
   our ready callback, `targetWindow` — the sandbox's global — and `item`). The items are reflected under their
   `@types/office-js` names, `Office.MessageRead`, `Office.AppointmentRead`, `Office.MessageCompose`,
   `Office.AppointmentCompose` (`itemType` 1, 2, 4, 5), so the catalogue gives them a status and a Mailbox
   requirement set without a mapping. Each is walked with its own alias map, so a shared object is reflected
   in full under every name.

All of this runs inside the sandbox (the vm timeout applies) and in the loader-only pass too, so the
subtraction stays like for like. An init error is recorded like a script error (`outlook init: …`); what it
defined before failing is still reflected, and `diffReflections` keeps a failure on one side from turning into
"everything removed" or "everything added".

Checked on the local archive (13 Outlook versions, 2026-12-13): web and win32 452 paths, mac 436, iOS and
Android 429, about 345 of them GA in the catalogue; two runs of one file give identical JSON; a version diffed
against itself is empty; consecutive versions differ by a handful of real body changes (e.g.
`Office.MessageCompose.subject.setAsync`); the 132 other host files and loaders reflect byte-identically to
before.

**Still invisible:** the 2016 Outlook file (`Outlook specific API library`, 16.0.6807) builds its mailbox
another way and needs MicrosoftAjax; its init stops on `Type is not defined`, the same error on both sides, so
it is reflected as before (23 paths). Values that come from the host (the item's subject, the user's address)
are stub data and only their presence is compared, and native Outlook behaviour is out of reach of any CDN
monitor (`TECH.md` §0).

## An incomplete reflection never produces High

In `diffReflections` (`diff.js`):
- the new side failed differently from the old one (error text compared without file names), or shrank by
  more than 40% (`SHRINK_LIMIT`) without an error → `removed` changes are not reported;
- the same for the old side → `added` changes are not reported;
- the reason is stored on the rollout as `apiDiffNote`.

Checked on the live `SensitivityLabelAbac*` case (beta, 20528 → 20606): no errors, no shrinkage, and the
exact names `SensitivityLabelAbacAttribute` / `SensitivityLabelUpdateResult` are absent from the text of
every 20606 file while present in 20528. So the removal is real.

## Diff and severity

| Change | Severity |
|---|---|
| node removed | High |
| `kind` or `arity` changed | High |
| enum value removed or changed | High |
| `bodyHash` of a public function/method changed | Medium |
| `bodyHash` of a generated `set`/`toJSON` whose type gained, lost or renamed a member in the same diff | Low, with `follows` |
| enum value added, new node | Low |
| class constructor (add-ins do not call it) | Low |
| non-host file changed (strings, telemetry, o15 map) | Low (file level) |

**Side effects of a member change.** `set` and `toJSON` of Office.js proxy classes are generated and list
every scalar property of their class, so a property added or removed changes their body and nothing else
(16.0.20710: one more name, `allowTextToOverflow`, in the list of `Excel.ChartDataLabel(s).set`).
`markSideEffects` (`classify.js`) lowers them to Low and records the member paths in `follows`; the member
change itself keeps its own severity (a removal stays High). The site says why under the change
(`followsText` in `frontend/lib/apiType.js`). `reclassifyStored` applies the rule to stored rows.

A rollout's severity is the maximum over its API changes; a removed file is High, a new file Low. A new
`office.js` whose security-default flags changed is High whatever its API changes (`loader-flags-changed`,
[`alerts.md`](alerts.md)). A failed
analysis or a missing previous version in the archive → Low without API changes (logged).

## API status from the official types

`api-catalog.js` builds a catalogue "path → status + requirement set" from `@types/office-js` (GA) and
`@types/office-js-preview` (~17,500 paths, ~800 of them preview; ~0.7 s to parse, once per process). Every
change gets `apiStatus` (`ga` / `preview` / `undocumented`) and `apiSet` (`ExcelApi 1.4`):
- High and Medium remain only for GA APIs;
- changes to preview APIs (`[Api set: … BETA (PREVIEW ONLY)]`, `@beta`) are Low, tagged "preview": Microsoft
  explicitly warns they may change;
- undocumented members (present at runtime, absent from the types) are Low too.

**APIs reached through an object.** Office.js exposes some APIs through objects (`Office.context.ui`,
`Office.ribbon`), while the types declare their members on an interface (`Office.UI`, `Office.Ribbon`). The
catalogue keeps the type each variable and property points to (`refs`), and `typedPath` follows them:
`Office.ribbon.requestUpdate` → `Office.Ribbon.requestUpdate`, `Office.context.ui.displayDialogAsync` →
`Office.UI.displayDialogAsync`. Unions (`Office.context.mailbox.item`) are not followed. Common APIs name their
requirement set in a link (`**Requirement set**: {@link … | RibbonApi 1.1}`), read as well as `[Api set: …]`.
Before this (until 16.0.20710) such changes were tagged undocumented; `reclassifyStored` re-tags stored body
changes of them as GA and raises their rollouts to Medium — the only case where it raises, and never to High.

**Platform of the file.** Some requirement sets are production on some platforms only: `WordApiDesktop`,
`ExcelApiDesktop` and `WordApiHiddenDocument` on Windows and Mac, `WordApiOnline` and `ExcelApiOnline` on the
web (the table `GA_PLATFORMS` in `classify.js`, with the Microsoft Learn source). A GA change in a file whose
`hostPlatform` is not in its set's list drops one level (High → Medium, Medium → Low); every other set counts
as GA on every platform, and a file without a platform (`office.js`) is never lowered. The change keeps
`gaOnPlatform: false`, and the rollout's `apiDiffNote` says why ("WordApiDesktop 1.3 is not GA on ios"). Example:
16.0.20619 removed eight `Word.LineFormat` properties (WordApiDesktop 1.3): High in `word-win32` and `word-mac`,
Medium in `word-ios`, `word-web`, `word-android`. A rollout's and a release's severity is still the maximum
over their files, and so is a row of the API change list. The API says which files sit lower: `lowered` on a
change (`[{ file, severity }]`) and `severityNote` on a file, the platform part of `apiDiffNote`.

The types are updated with the dependencies (`npm update -w backend`).

**Stored changes without a status.** Changes saved before classification existed (the beta rollout of
16.0.20606.15070, first seen 2026-10-14) have no `apiStatus` and keep the raw diff's severity — preview
removals showed as High. `reclassifyStored` (`analysis/reclassify.js`) classifies every row with
`apiStatus: null`, applies the platform rule to GA rows saved before it existed (`gaOnPlatform` missing), marks
side effects of member changes (above) and lowers the severity of their rollouts to match; `npm run reclassify -w backend -- --dry-run` prints what it
would change without writing. It raises only misfiled body changes of APIs reached through an object (above),
and only to Medium, so the guard against High from an incomplete reflection holds. `cli start` runs it at boot; `npm run reclassify -w backend` runs it
alone. Idempotent: a second run finds nothing. Alerts already sent are not resent.

The catalogue is also read by the web API: `/api/types/:type` returns the type's current status, requirement
set and Microsoft Learn page (`learnUrl`: `learn.microsoft.com/en-us/javascript/api/<host>/<type>`, with the
preview view for preview types; only for documented types whose path is all PascalCase after the root, since
functions and objects such as `Office.context.ui` have no page of their own).

## Renames

`classify.js`: a "removed + added" pair with the same parent and the same node kind becomes one `renamed`
change if their enum values match or the names are similar enough (Levenshtein: ≥ 0.75 for classes, enums
and namespaces, ≥ 0.85 for members, because `getItem` / `getItemAt` are different methods). Severity follows
the status of the old name: that is what add-in code depends on.
