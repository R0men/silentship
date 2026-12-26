# GitHub Action: a new build runs the customer's tests

Code: `action/action.yml` (inputs, outputs, steps), `action/check.mjs` (which build matches), `action/decide.sh` (is it
new to this workflow); tests in `backend/test/action.test.js`. Public documentation: `/github-action`
(`frontend/app/github-action/page.js`; the example workflow is `frontend/lib/actionExample.js`, repeated in
`action/README.md`).

## Why it polls

`TECH.md` §2C planned a push: `repository_dispatch` to the customer's repository. That needs a token with write access
to every customer's repository, stored on our server. The action turns it around: the customer's scheduled workflow asks
the public API `/api/v1` ([`web.md`](web.md)). We store nothing, and a workflow file is the whole setup. The price is
the schedule's delay, which does not matter next to rollouts that take days.

## One run

1. **`check.mjs`** reads the newest 20 releases of the track and takes the first that is far enough along: `complete`, or
   `rolling` with a share of at least `min-share`; a pulled-back one never. Its changes come from
   `/releases/{track}/{build}`. With `apps`, severity and count are those of the matching changes; a removed file or new
   loader flags concern every app.
2. **The cache is the memory.** `actions/cache/restore` looks for the key `silentship-<track>-<hash of the filters>-<build>`
   with that prefix as the restore key. An exact hit means the build was reported; a hit on the prefix means it is new;
   nothing means the first run.
3. **`decide.sh`** sets `changed`, adds the API changes to the job summary, and asks for the key to be saved. The key is
   saved before the customer's tests run, so a build is reported once whether they pass or not.

## Rules

- **Our outage is not their failure.** No answer after three attempts → a warning, `changed` is `false`, the step is green.
  A wrong input is an error: a filter with a typo would otherwise look like "no changes" forever.
- **`min-share` defaults to 90.** Tests load Office.js from an edge as well, so an early signal may test the old build.
- API values reach the shell only through the environment; a build has to match `BUILD_RE`, and line breaks are removed
  from outputs.
- GitHub deletes a cache entry nobody read for 7 days. A workflow that runs less often than weekly takes every run for the
  first one.
- `apps`, `track` and severity values are those of `/api/v1`, which only grows. A renamed value would break workflows
  already in customers' repositories; the same goes for the inputs and outputs of `action.yml` and its path.
- Requests carry the user agent `silentship-action`.
