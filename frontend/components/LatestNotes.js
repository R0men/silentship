import Link from "next/link";
import { listNotesOr } from "@/lib/notes";
import { fmtDay } from "@/lib/noteText";
import Section from "./Section";

/** Lets a long host name or API path wrap after a dot instead of in the middle of a word. */
const breakable = (text) => text?.replace(/\.(?=[A-Za-z])/g, ".\u200b");

/**
 * The newest write-ups on the home page, after the rollout feed: a note explains a
 * build in words, which the numbers above it cannot. Server component; without the backend the section is left out.
 */
export default async function LatestNotes({ limit = 3 }) {
  const notes = (await listNotesOr([])).slice(0, limit);
  if (!notes.length) return null;
  return (
    <Section
      id="home-notes"
      title="Notes"
      rail={
        <>
          <p>What changed in recent builds and what it means for add-ins.</p>
          <Link className="lede-link" href="/notes">
            All notes →
          </Link>
        </>
      }
    >
      <div className="thirds">
        {notes.map((n) => (
          <Link className="note-item" href={n.path} key={n.slug}>
            <time dateTime={n.date}>{fmtDay(n.date)}</time>
            <h3>{n.title}</h3>
            <p>{breakable(n.description)}</p>
          </Link>
        ))}
      </div>
    </Section>
  );
}
