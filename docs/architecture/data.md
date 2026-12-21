# Data: MongoDB and the git archive

Code: `backend/src/db.js` (connection, indexes), `backend/src/archive/git-archive.js`.

## MongoDB

Official `mongodb` driver, no ORM. Database name: `MONGODB_DB`, else the path of `MONGODB_URI`, else
`silentship`. Indexes are created on connect (`ensureIndexes`).

| Collection | What | Indexes |
|---|---|---|
| `runs` | One crawl of a channel: stable loader build, requests, bytes, rollouts created/completed, stale samples, `bootstrap` (the channel's first run, baseline only; its `build` is the endpoint's baseline for the site), `durationMs`, status, error | `{channel, region, startedAt}` |
| `fileStates` | Per file: the stable version (sha, build, `Last-Modified` floor for conditional requests), `retiredShas`, `pendingAbsent` (a first 404 sighting waiting for the next run, or `null`); for `office.js` also `stableFlags` `{securityDefaults, loadMsAjax}` and `stableBodyHashSansFlags` | unique `{channel, region, path}` |
| `rollouts` | channel, region, path, role, hostType/Platform, fromSha/fromBuild → toSha/toBuild, group, status, share, recentShare, peakShare, history[{at, share}] (up to 300 points), fullRuns, fullEdges (edges of the current run streak at 100%), firstSeenAt, lastSeenAt, completedAt, severity, apiChangeCount, apiDiffNote, notifiedAt, rollbackNotifiedAt; for `office.js` also fromFlags, toFlags, bodyHashSansFlags, flagsChanged (`loader-flags-changed`) | `{channel, region, path, status}`, unique `{channel, region, path, toSha}` among `rolling` (one rolling rollout per file version), `{channel, group}`, `{firstSeenAt}`, `{notifiedAt}` |
| `apiChanges` | One row per changed API path in a rollout (there can be thousands): rolloutId, file, path, kind, severity, apiStatus, apiSet, before/after | `{rolloutId}`, `{path}`, `{from}` (the old name of a rename, for `/reference`) |
| `snapshots` | Per file per run, only when informative (`keepSnapshot`: several versions, errors, a rollout in flight or starting, a channel's first run): sample counts, variants `{sha, build, count, lastModified}`, edge IPs, bytes | `{channel, region, path, fetchedAt}`, TTL 30 days (the free database tier holds 512 MB); older ones in the daily files of `deploy/backup.sh` ([`SETUP.md`](../SETUP.md), "Backups"). Read through `readSnapshots` (`archive/snapshot-history.js`), which joins both |
| `subscribers` | email, token, channels[], pendingChannels[] (a channel added by a confirmed address, until the click), minSeverity, `watchItems[]`, createdAt/confirmedAt/unsubscribedAt, welcomedAt, `source` (utm_source / referrer domain / `direct`, first submit), confirmationsSent[] (any subscribe-form email) | unique `{email}`, `{token}` |
| `notes` | One per slug (`_id`): `live` (what the site shows, or null), `draft` (unpublished edits, or null), `rev`, createdAt, savedAt, publishedAt, deletedAt ([`notes.md`](notes.md)) | `_id` |
| `adminAuth` | `{_id: "code"}`: hash of the owner's current sign-in code, its expiry and attempts, times codes were sent | `_id` |
| `adminSessions` | The owner's sessions: `_id` = sha256 of the cookie, email, createdAt, expiresAt | `_id`, TTL at `expiresAt` |
| `locks` | `{_id, owner, expiresAt, takenAt}`: the crawl lock (`_id: "crawl"`), shared by every process on the database ([`README.md`](README.md)) | `_id` |
| `deliveries` | Alert outbox: key (`rollout:<channel>:<group>:<batch>` / `rollback:…`), kind, channel, group, transport (`email`/`slack`), subscriberId, to, rendered message, createdAt, sentAt, attempts, lastError, failedAt ([`alerts.md`](alerts.md)) | unique `{key, transport, subscriberId}`, `{sentAt, failedAt, createdAt}`, `{kind, channel, group, transport}`, TTL 90 days |

No multi-document transactions (they need a replica set). File states are written after rollouts, so a
failure mid-run leads to a retry, not to data loss.

## Git archive (`ARCHIVE_DIR`, default `data/archive`)

A private git repository with every version of every file we have seen. **Never published**: it contains
Microsoft's code (`TECH.md` §3). `/data` is in this repository's `.gitignore`.

```
blobs/ab/<sha256>                    raw content, content-addressed (shared by channels and regions)
surfaces/v3/<key>.json               reflection cache { surface, error }; key = sha, sha@loaderSha12, or for
                                     Outlook sha@loaderSha12+outlook-<platform>-<stringsSha12>
<channel>/<region>/formatted/<file>  prettier version of the newest content, so `git log -p` reads as a changelog
```

One commit per channel run (`prod/eu: 5 new rollout(s), 5 new file version(s)`). The archive cannot be
re-downloaded after the fact — back it up (`docs/SETUP.md`).
