import { notFound } from "next/navigation";
import { getNote } from "@/lib/notes";
import { ogCard, OG_SIZE } from "@/lib/ogCard";

export const alt = "silentship note";
export const size = OG_SIZE;
export const contentType = "image/png";

export const dynamic = "force-dynamic";

// A preview per note with its own title.
export default async function Image({ params }) {
  const note = await getNote((await params).slug);
  if (!note) notFound();
  return ogCard({ kicker: "notes", title: note.title, sub: `silentship.dev${note.path}` });
}
