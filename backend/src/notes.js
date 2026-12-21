import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { db } from "./db.js";

/**
 * Notes (write-ups at /notes) in MongoDB, one document per slug:
 *   { _id: slug, live, draft, rev, createdAt, savedAt, publishedAt, deletedAt }
 * `live` is what the site shows (null: not published), `draft` holds edits not published yet (null: none).
 * `rev` grows with every write, so two open editors cannot overwrite each other unnoticed.
 */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MAX = 80;
const LIMITS = { title: 200, seoTitle: 200, description: 400, date: 10, updated: 10, checked: 200, body: 200_000 };
const LIST_MAX = 40;
const LIST_ITEM_MAX = 120;

export const isSlug = (v) => typeof v === "string" && v.length <= SLUG_MAX && SLUG_RE.test(v);

/** A real calendar day: the round trip rejects 2026-02-30, which Date would roll over to March. */
export const isDay = (v) => {
  const d = new Date(`${v}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};

/** Editor input as stored: known fields only, trimmed. Null when a field has the wrong type or is too long. */
export function cleanNote(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const note = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const v = raw[key] ?? "";
    if (typeof v !== "string" || v.length > max) return null;
    note[key] = key === "body" ? v.replace(/\r\n/g, "\n") : v.replace(/\s+/g, " ").trim();
  }
  for (const key of ["keywords", "builds"]) {
    const v = raw[key] ?? [];
    if (!Array.isArray(v) || v.length > LIST_MAX) return null;
    if (v.some((x) => typeof x !== "string" || x.length > LIST_ITEM_MAX)) return null;
    note[key] = v.map((x) => x.trim()).filter(Boolean);
  }
  return note;
}

/** What stops a note from being published: a list of codes, empty when it is ready. A draft may have any. */
export function publishProblems(note) {
  const problems = [];
  if (!note.title) problems.push("title_missing");
  if (!note.description) problems.push("description_missing");
  if (!note.body.trim()) problems.push("body_missing");
  // A bad date would make the sitemap's toISOString() throw.
  if (!isDay(note.date)) problems.push("date_invalid");
  if (note.updated && !isDay(note.updated)) problems.push("updated_invalid");
  else if (note.updated && isDay(note.date) && note.updated < note.date) problems.push("updated_before_date");
  if (note.builds.some((b) => !/^\d+(\.\d+){2,3}$/.test(b))) problems.push("builds_invalid");
  return problems;
}

const unquote = (v) => v.replace(/^(["'])(.*)\1$/, "$2");
const list = (v) => (v ? v.split(",").map((x) => x.trim()) : []);

/** A note file (front matter + Markdown) as a note; throws when it could not be published. */
export function parseNoteFile(text, name) {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const m = src.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) throw new Error(`${name}: no front matter`);
  const meta = Object.fromEntries(
    m[1].split("\n").map((line) => {
      const i = line.indexOf(":");
      return [line.slice(0, i).trim(), unquote(line.slice(i + 1).trim())];
    }),
  );
  const note = cleanNote({ ...meta, keywords: list(meta.keywords), builds: list(meta.builds), body: src.slice(m[0].length) });
  if (!note) throw new Error(`${name}: a field is too long`);
  const problems = publishProblems(note);
  if (problems.length) throw new Error(`${name}: ${problems.join(", ")}`);
  return note;
}

/**
 * Publishes note files whose slug the database has never seen (a deleted note leaves its document behind, so
 * it does not come back). A slug that exists is left alone: from then on the admin page owns it. A bad file is
 * reported and skipped, so it cannot stop the service.
 */
export async function importNoteFiles(dir) {
  const { notes } = await db();
  let imported = 0;
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
    const slug = file.slice(0, -3);
    try {
      if (!isSlug(slug)) throw new Error(`${file}: not a valid slug`);
      const live = parseNoteFile(await readFile(join(dir, file), "utf8"), file);
      const now = new Date();
      const { upsertedCount } = await notes.updateOne(
        { _id: slug },
        { $setOnInsert: { live, draft: null, rev: 1, createdAt: now, savedAt: now, publishedAt: now, deletedAt: null } },
        { upsert: true },
      );
      imported += upsertedCount;
    } catch (err) {
      console.error(`Note not imported: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (imported) forgetPublished();
  return imported;
}

// Published notes are read on almost every page and change only through this module, so they stay in memory.
// The age limit covers a write by another process on the same database.
const PUBLISHED_MAX_AGE_MS = 60_000;
let published = null;
const forgetPublished = () => {
  published = null;
};

async function loadPublished() {
  const { notes } = await db();
  const rows = await notes.find({ live: { $ne: null }, deletedAt: null }).toArray();
  return rows
    .map((r) => ({ slug: r._id, path: `/notes/${r._id}`, ...r.live }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

async function publishedNotes() {
  if (!published || Date.now() - published.at > PUBLISHED_MAX_AGE_MS) {
    const entry = { at: Date.now(), rows: loadPublished() };
    published = entry;
    entry.rows.catch(() => {
      if (published === entry) published = null;
    });
  }
  return published.rows;
}

/** Every published note, newest first, without the body. */
export async function listPublishedNotes() {
  return (await publishedNotes()).map(({ body: _body, ...meta }) => meta);
}

export async function getPublishedNote(slug) {
  return (await publishedNotes()).find((n) => n.slug === slug) ?? null;
}

const adminView = (r) => ({
  slug: r._id,
  rev: r.rev,
  live: r.live,
  draft: r.draft,
  savedAt: r.savedAt,
  publishedAt: r.publishedAt,
});

/** Every note for the admin list, newest date first like the site; undated drafts on top. */
export async function listAdminNotes() {
  const { notes } = await db();
  const rows = await notes.find({ deletedAt: null }).sort({ savedAt: -1, _id: 1 }).toArray();
  const list = rows.map((r) => ({
    slug: r._id,
    title: (r.draft ?? r.live)?.title || r._id,
    date: (r.draft ?? r.live)?.date ?? "",
    published: Boolean(r.live),
    hasDraft: Boolean(r.draft),
    savedAt: r.savedAt,
  }));
  return list.sort((a, b) => (b.date || "9999").localeCompare(a.date || "9999"));
}

export async function getAdminNote(slug) {
  const { notes } = await db();
  const row = await notes.findOne({ _id: slug, deletedAt: null });
  return row ? adminView(row) : null;
}

/** Applies `update` to revision `rev` of a note; null when it is gone or someone saved it since. */
async function change(slug, rev, update, filter = {}) {
  const { notes } = await db();
  const row = await notes.findOneAndUpdate(
    { _id: slug, rev, deletedAt: null, ...filter },
    { ...update, $inc: { rev: 1 } },
    { returnDocument: "after" },
  );
  forgetPublished();
  return row ? adminView(row) : null;
}

/** A new draft; null when the slug is taken. A deleted note's slug can be used again. */
export async function createDraft(slug, draft) {
  const { notes } = await db();
  const now = new Date();
  const fresh = { live: null, draft, createdAt: now, savedAt: now, publishedAt: null, deletedAt: null };
  try {
    const row = await notes.findOneAndUpdate(
      { _id: slug, deletedAt: { $ne: null } },
      { $set: fresh, $inc: { rev: 1 } },
      { upsert: true, returnDocument: "after" },
    );
    return adminView(row);
  } catch (err) {
    // The filter missed because a live document has the slug, so the upsert collided with its _id.
    if (err?.code === 11000) return null;
    throw err;
  }
}

export const saveDraft = (slug, rev, draft) => change(slug, rev, { $set: { draft, savedAt: new Date() } });

/** Puts exactly the given text on the site; the caller has checked publishProblems. */
export const publishNote = (slug, rev, live) =>
  change(slug, rev, { $set: { live, draft: null, savedAt: new Date(), publishedAt: new Date() } });

/** Drops unpublished edits of a published note. */
export const discardDraft = (slug, rev) =>
  change(slug, rev, { $set: { draft: null, savedAt: new Date() } }, { live: { $ne: null } });

/** Takes a note off the site; its text stays as a draft. */
export async function unpublishNote(slug, rev) {
  const note = await getAdminNote(slug);
  if (!note?.live) return null;
  return change(slug, rev, { $set: { draft: note.draft ?? note.live, live: null, savedAt: new Date() } });
}

/** Deletes a note that is not on the site. The document stays, marked, so importNoteFiles skips its slug. */
export const deleteNote = (slug, rev) =>
  change(slug, rev, { $set: { draft: null, deletedAt: new Date() } }, { live: null });
