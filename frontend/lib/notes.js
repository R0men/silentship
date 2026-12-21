import { cache } from "react";
import { apiGet } from "./api";

// Notes live in the database and are written at /admin (backend/src/notes.js); the files in content/notes
// are imported once by the backend. The backend keeps the published ones in memory, so reading is cheap.

/**
 * Every published note, newest first, without the text. Throws when the backend is down: an empty list would
 * tell crawlers and feed readers that the notes are gone.
 */
export const listNotes = cache(async () => (await apiGet("/api/notes")).notes);

/** For pages where notes are an extra: a down backend only hides them. */
export const listNotesOr = async (fallback) => listNotes().catch(() => fallback);

/** One published note with its Markdown `body`, or null. */
export const getNote = cache((slug) => apiGet(`/api/notes/${encodeURIComponent(slug)}`));
