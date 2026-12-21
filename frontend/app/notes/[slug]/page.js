import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import Subscribe from "@/components/Subscribe";
import { breadcrumbs, officeJs, techArticle } from "@/lib/jsonLd";
import { getNote, listNotes } from "@/lib/notes";
import { fmtDay, renderNote } from "@/lib/noteText";
import { NOTES_RSS, ownImage, pageMeta } from "@/lib/site";

// Notes are published from /admin at any time, so a page is read per request; an unknown slug is a 404.
export const dynamic = "force-dynamic";

// The note's own preview, rendered by ./opengraph-image.js.
const ogImage = (note) => ownImage(note.path, note.title);

export async function generateMetadata({ params }) {
  const note = await getNote((await params).slug);
  if (!note) return { title: "Note not found", robots: { index: false } };
  return pageMeta({
    path: note.path,
    title: note.seoTitle || note.title,
    description: note.description,
    type: "article",
    image: ogImage(note),
    keywords: note.keywords,
    article: { publishedTime: note.date, modifiedTime: note.updated || note.date, tags: note.keywords },
    rss: NOTES_RSS,
  });
}

export default async function Note({ params }) {
  const note = await getNote((await params).slug);
  if (!note) notFound();
  const { before, subscribe, after } = renderNote(note.body);
  const others = (await listNotes()).filter((n) => n.slug !== note.slug).slice(0, 3);
  return (
    <article className="prose post">
      <JsonLd
        data={[
          techArticle({
            path: note.path,
            headline: note.title,
            description: note.description,
            datePublished: note.date,
            dateModified: note.updated || undefined,
            about: officeJs(),
            keywords: note.keywords,
            image: ogImage(note).url,
          }),
          breadcrumbs([
            ["Notes", "/notes"],
            [note.title, note.path],
          ]),
        ]}
      />
      <Link className="back" href="/notes">
        ← Notes
      </Link>
      <h1>{note.title}</h1>
      <p className="muted">
        <time dateTime={note.date}>{fmtDay(note.date)}</time>
        {note.updated && note.updated !== note.date && (
          <>
            {" "}
            · updated <time dateTime={note.updated}>{fmtDay(note.updated)}</time>
          </>
        )}
        {note.checked && <span className="faint"> · checked {note.checked}</span>}
      </p>
      <div dangerouslySetInnerHTML={{ __html: before }} />
      {subscribe && (
        <aside className="post-subscribe">
          <p>{subscribe}</p>
          <Subscribe />
        </aside>
      )}
      {after && <div dangerouslySetInnerHTML={{ __html: after }} />}

      {/* Internal links: every note leads to the live data and to the other notes. */}
      <nav className="post-more" aria-label="More from silentship">
        <h2>More from silentship</h2>
        <ul>
          {others.map((n) => (
            <li key={n.slug}>
              <Link href={n.path}>{n.title}</Link>
            </li>
          ))}
          <li>
            <Link href="/#rollouts">Office.js rollouts on the CDN, live</Link>
          </li>
          <li>
            <Link href="/reference">Office.js API changes by type</Link>
          </li>
          <li>
            <a href="/rss.xml">RSS feed of new Office.js builds</a>
          </li>
        </ul>
      </nav>
    </article>
  );
}
