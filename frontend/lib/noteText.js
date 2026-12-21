import { marked } from "marked";

// Shared by the note page and the admin preview, so the preview is what the site will show. No server imports.

// `<!-- subscribe: lead text -->` on its own line places the subscribe form there.
const SUBSCRIBE = /<!--\s*subscribe:\s*(.*?)\s*-->\n?/;

/** "20 Oct 2026" from a YYYY-MM-DD date. */
export const fmtDay = (date) =>
  new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * A note's Markdown as HTML: `before`, and when it has a subscribe marker, its `subscribe` lead and the
 * `after` part. Only the owner writes notes, so the HTML is trusted.
 */
export function renderNote(body) {
  const [before, subscribe, after] = body.split(SUBSCRIBE);
  const html = (md) => marked.parse(md, { gfm: true });
  return { before: html(before), subscribe, after: after === undefined ? undefined : html(after) };
}
