import { describe, expect, it } from "vitest";
import { draftFromRelease, slugify } from "../../frontend/lib/noteDraft.js";
import { cleanNote, isSlug, publishProblems } from "../src/notes.js";

/** The editor's helpers (frontend/lib/noteDraft.js): what they produce must be accepted by the backend. */
describe("draft from a release", () => {
  const release = {
    channel: "prod",
    group: "16.0.9.1",
    toBuild: "16.0.9.1",
    files: 2,
    firstSeenAt: "2026-12-15T00:10:00Z",
    endpoints: { legacy: { status: "complete", completedAt: "2026-12-18T12:00:00Z" }, onecdn: { status: "rolling", share: 0.5 } },
    apiChanges: [
      { path: "Excel.A.x", kind: "added", severity: "low", apiStatus: "undocumented", file: "a.js" },
      { path: "Excel.A.x", kind: "added", severity: "low", apiStatus: "undocumented", file: "b.js" },
      { path: "Word.New", from: "Word.Old", kind: "renamed", severity: "high", apiStatus: "ga", file: "a.js" },
    ],
  };

  it("fills in the facts, each change once and the worst first", () => {
    const note = draftFromRelease(release, "2026-12-22");
    expect(note).toMatchObject({ date: "2026-12-22", builds: ["16.0.9.1"] });
    const rows = note.body.split("\n").filter((l) => l.startsWith("| ") && l.includes("`"));
    expect(rows).toEqual([
      "| Renamed | `Word.Old → Word.New` | ga | high |",
      "| Added | `Excel.A.x` | undocumented | low |",
    ]);
    expect(note.body).toContain("| Complete on OneCDN | rolling out, 50% |");
    expect(note.body).toContain("/rollouts/prod/16.0.9.1");
    expect(publishProblems(cleanNote(note))).toEqual([]);
  });

  it("copes with a release without a build or changes", () => {
    const note = draftFromRelease({ ...release, toBuild: null, group: "removed-1", apiChanges: [] }, "2026-12-22");
    expect(note.builds).toEqual([]);
    expect(note.body).toContain("No public API changes.");
    expect(publishProblems(cleanNote(note))).toEqual([]);
  });

  it("makes addresses the backend accepts", () => {
    expect(slugify("Office.js 16.0.9: what’s new — déjà vu?")).toBe("office-js-16-0-9-whats-new-deja-vu");
    for (const t of ["x".repeat(79) + " yy", "--a--", "Привіт 5"]) expect([t, isSlug(slugify(t))]).toEqual([t, true]);
  });
});
