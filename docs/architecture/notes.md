# Notes and the admin page

Code: `backend/src/notes.js` (store), `backend/src/web/admin.js` (the owner's API), `frontend/components/Admin.js`,
`NoteEditor.js` (the page), `frontend/lib/{notes,noteText,noteDraft}.js`. Tests: `notes-admin.test.js`,
`note-draft.test.js`.

## A note

One document per slug in the `notes` collection ([`data.md`](data.md)). `live` is the text on the site, `draft` holds edits
that are not published, so a published note can be edited in peace. Fields of both:

| Field | |
|---|---|
| `title`, `description`, `date`, `body` | required to publish; `date` is a real `YYYY-MM-DD`; a description over 160 characters is cut in search results (the editor warns) |
| `seoTitle` | the `<title>` when it should differ from the h1 |
| `updated` | shown as "· updated …" when it differs from `date`; not before it |
| `checked` | when the facts were last verified |
| `keywords` | list, for metadata |
| `builds` | full build numbers whose rollout pages link the note as "Write-up →" |

- **`rev` guards against overwriting.** Every write names the revision it started from; a stale one gets 409.
- **Publishing sends the text**, so what is on the owner's screen is what goes live, also without saving first.
- **Unpublish** keeps the text as a draft; only an unpublished note can be deleted. A slug is fixed once saved.
- Published notes are kept in the backend's memory: every write drops them, and they are re-read after a minute at most
  (a write by another process).

## Files in `frontend/content/notes/`

`start` and `dev` publish every `<slug>.md` (front matter with the fields above, then Markdown) **whose slug the
database has never seen** (`importNoteFiles`). After that the database owns the note: changing the file changes nothing, and
a deleted note does not come back, because its document stays with `deletedAt`. A bad file is logged and skipped.
`serve` never imports, so it does not write to a production database it only reads.

## `/admin`

One owner: `ADMIN_EMAIL`. Without it every `/api/admin` route is a 404.

- **Sign-in** (`POST /signin`, `/signin/verify`): a 6-digit code by email, valid once, for 15 minutes and 5 attempts; one code
  a minute, ten a day, plus limits per IP. The reply is the same for any address, and the email is sent after it.
- **Session:** a random token in a cookie (`HttpOnly`, `SameSite=Strict`, `Secure` on https, `Path=/api/admin`, 30 days); the
  database has only its hash. Changing `ADMIN_EMAIL` ends the sessions of the old address.
- **Cross-site requests:** besides `SameSite`, every write must be `application/json`, which another site cannot send without
  a preflight, and none is answered. `/admin` cannot be framed (`frame-ancestors 'none'`).
- **HTML in a note is not sanitised:** only the owner writes, as with the files before.
- **Body limit:** 512 KB here and in nginx for `/api/admin/` (`deploy/nginx-silentship.conf`); the rest of the site keeps 16 KB.

"New note" starts blank or from a recent build: `draftFromRelease` fills in the build, dates, the table of API changes and
the rollout's timing, and leaves `TODO` where the owner explains. Publishing with a `TODO` asks first.

Never in a note: Microsoft's code (`TECH.md` §3). Images still go to `frontend/public/notes/` with a deploy.
