import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";

/** The owner's admin API and what visitors see of a note; env is set before config.js loads. */
const sent = [];
vi.mock("../src/notify/senders.js", () => ({
  sendEmail: vi.fn(async (email) => void sent.push(email)),
  postSlack: vi.fn(async () => {}),
}));

const OWNER = "owner@example.test";
let mongo;
let col;
let app;
let notes;
let config;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.MONGODB_DB = "notes-admin-test";
  process.env.PUBLIC_URL = "https://example.test";
  process.env.ADMIN_EMAIL = "Owner@Example.test";
  ({ config } = await import("../src/config.js"));
  notes = await import("../src/notes.js");
  col = await (await import("../src/db.js")).db();
});
afterAll(async () => {
  await (await import("../src/db.js")).closeDb();
  await mongo?.stop();
});
beforeEach(async () => {
  sent.length = 0;
  config.adminEmail = OWNER;
  for (const c of ["notes", "adminAuth", "adminSessions"]) await col[c].deleteMany({});
  await app?.close();
  // A new server per test: fresh rate limits.
  app = await (await import("../src/web/server.js")).buildServer();
});
afterAll(async () => app?.close());

const post = (url, payload, cookie) =>
  app.inject({ method: "POST", url: `/api/admin${url}`, payload, headers: cookie ? { cookie } : {} });
const codeFromEmail = async () => {
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  return /\d{6}/.exec(sent[0].subject)[0];
};
async function signIn() {
  await post("/signin", { email: OWNER });
  const res = await post("/signin/verify", { email: OWNER, code: await codeFromEmail() });
  return res.headers["set-cookie"].split(";")[0];
}
const NOTE = {
  title: "A build",
  description: "What changed.",
  date: "2026-12-22",
  keywords: ["Office.js"],
  builds: ["16.0.20807.15210"],
  body: "Text **here**.",
};

describe("owner sign-in", () => {
  it("sends a code only to the owner and answers everyone the same", async () => {
    const stranger = await post("/signin", { email: "someone@example.test" });
    const owner = await post("/signin", { email: " OWNER@example.test " });
    expect(stranger.body).toBe(owner.body);
    await codeFromEmail();
    expect(sent.map((m) => m.to)).toEqual([OWNER]);
  });

  it("gives an HttpOnly, Secure, SameSite=Strict cookie for a code that works once", async () => {
    await post("/signin", { email: OWNER });
    const code = await codeFromEmail();
    const res = await post("/signin/verify", { email: OWNER, code });
    expect(res.headers["set-cookie"]).toMatch(/^silentship_admin=[\w-]{43}; Path=\/api\/admin; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/);
    expect((await post("/signin/verify", { email: OWNER, code })).statusCode).toBe(400);
    // Only hashes are stored.
    const token = /=([\w-]+)/.exec(res.headers["set-cookie"])[1];
    expect(JSON.stringify(await col.adminSessions.find().toArray())).not.toContain(token);
  });

  it("stops after five wrong codes, even for the right one", async () => {
    await post("/signin", { email: OWNER });
    const code = await codeFromEmail();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await post("/signin/verify", { email: OWNER, code: wrong })).statusCode).toBe(400);
    expect((await post("/signin/verify", { email: OWNER, code })).statusCode).toBe(400);
  });

  it("sends one code a minute, also under parallel requests", async () => {
    await Promise.all(Array.from({ length: 5 }, () => post("/signin", { email: OWNER })));
    await codeFromEmail();
    await new Promise((r) => setTimeout(r, 200));
    expect(sent).toHaveLength(1);
  });

  it("refuses every notes route without a session, and an expired or foreign one", async () => {
    const calls = [
      ["GET", "/notes"],
      ["GET", "/notes/x"],
      ["POST", "/notes"],
      ["PUT", "/notes/x"],
      ...["publish", "unpublish", "discard", "delete"].map((a) => ["POST", `/notes/x/${a}`]),
      ["POST", "/signout"],
    ];
    for (const [method, url] of calls) {
      const res = await app.inject({ method, url: `/api/admin${url}`, ...(method !== "GET" && { payload: {} }) });
      expect([url, res.statusCode]).toEqual([url, 401]);
    }
    const cookie = await signIn();
    const list = () => app.inject({ url: "/api/admin/notes", headers: { cookie } });
    expect((await list()).statusCode).toBe(200);
    config.adminEmail = "new-owner@example.test";
    expect((await list()).statusCode).toBe(401);
    config.adminEmail = OWNER;
    await col.adminSessions.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await list()).statusCode).toBe(401);
  });

  it("ends the session on sign-out", async () => {
    const cookie = await signIn();
    expect((await post("/signout", {}, cookie)).headers["set-cookie"]).toContain("Max-Age=0");
    expect((await app.inject({ url: "/api/admin/notes", headers: { cookie } })).statusCode).toBe(401);
  });

  it("does not exist without ADMIN_EMAIL, and takes only JSON", async () => {
    const form = await app.inject({
      method: "POST",
      url: "/api/admin/signin",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: `email=${OWNER}`,
    });
    expect(form.statusCode).toBe(415);
    config.adminEmail = undefined;
    expect((await post("/signin", { email: OWNER })).statusCode).toBe(404);
    expect((await app.inject({ url: "/api/admin/notes" })).statusCode).toBe(404);
  });
});

describe("notes", () => {
  const publicNote = (slug) => app.inject({ url: `/api/notes/${slug}` });

  it("goes from draft to site, keeps edits private until published, and comes off again", async () => {
    const cookie = await signIn();
    let note = (await post("/notes", { slug: "a-build", note: { ...NOTE, title: "" } }, cookie)).json();
    expect((await publicNote("a-build")).statusCode).toBe(404);

    const notReady = await post("/notes/a-build/publish", { rev: note.rev, note: { ...NOTE, title: "", date: "2026-02-30" } }, cookie);
    expect(notReady.json()).toEqual({ error: "not_ready", problems: ["title_missing", "date_invalid"] });

    note = (await post("/notes/a-build/publish", { rev: note.rev, note: NOTE }, cookie)).json();
    expect((await publicNote("a-build")).json()).toMatchObject({ slug: "a-build", path: "/notes/a-build", title: "A build", body: NOTE.body });
    const [listed] = (await app.inject({ url: "/api/notes" })).json().notes;
    expect(listed).toMatchObject({ slug: "a-build", builds: NOTE.builds });
    expect(listed).not.toHaveProperty("body");

    const saved = await app.inject({
      method: "PUT",
      url: "/api/admin/notes/a-build",
      headers: { cookie },
      payload: { rev: note.rev, note: { ...NOTE, title: "Edited" } },
    });
    expect((await publicNote("a-build")).json().title).toBe("A build");

    // An editor opened before that save cannot overwrite it.
    expect((await post("/notes/a-build/publish", { rev: note.rev, note: NOTE }, cookie)).statusCode).toBe(409);
    // A published note cannot be deleted in one step.
    note = saved.json();
    expect((await post("/notes/a-build/delete", { rev: note.rev }, cookie)).statusCode).toBe(409);

    note = (await post("/notes/a-build/unpublish", { rev: note.rev }, cookie)).json();
    expect(note).toMatchObject({ live: null, draft: { title: "Edited" } });
    expect((await publicNote("a-build")).statusCode).toBe(404);
    expect((await post("/notes/a-build/delete", { rev: note.rev }, cookie)).json()).toEqual({ ok: true });
    expect((await app.inject({ url: "/api/admin/notes", headers: { cookie } })).json().notes).toEqual([]);
  });

  it("rejects a taken or malformed slug and malformed fields", async () => {
    const cookie = await signIn();
    expect((await post("/notes", { slug: "one", note: NOTE }, cookie)).statusCode).toBe(201);
    expect((await post("/notes", { slug: "one", note: NOTE }, cookie)).json()).toEqual({ error: "slug_taken" });
    for (const slug of ["", "Upper", "a/b", "../x", "a--b", { $ne: 1 }]) {
      expect((await post("/notes", { slug, note: NOTE }, cookie)).json()).toEqual({ error: "invalid_slug" });
    }
    for (const note of [null, [], { ...NOTE, title: { $gt: "" } }, { ...NOTE, builds: "16" }, { ...NOTE, body: "x".repeat(200_001) }]) {
      expect((await post("/notes", { slug: "two", note }, cookie)).json()).toEqual({ error: "invalid_note" });
    }
  });

  it("takes a note far longer than any visitor's request", async () => {
    const cookie = await signIn();
    expect((await post("/notes", { slug: "long", note: { ...NOTE, body: "x".repeat(150_000) } }, cookie)).statusCode).toBe(201);
  });
});

describe("note files", () => {
  let dir;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "notes-"));
  });
  const file = (title) => `---\ntitle: "${title}"\ndescription: D\ndate: 2026-10-20\nbuilds: 16.0.1.2, 16.0.1.3\n---\n\nBody\n`;

  it("imports a file once: an edited note is not overwritten, a deleted one does not return", async () => {
    await writeFile(join(dir, "first.md"), file("First: a note"));
    await writeFile(join(dir, "second.md"), file("Second").replace(/\n/g, "\r\n"));
    await writeFile(join(dir, "bad.md"), file("Bad").replace("2026-10-20", "2026-02-30"));
    const silence = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await notes.importNoteFiles(dir)).toBe(2);
    expect(silence).toHaveBeenCalledWith("Note not imported: bad.md: date_invalid");
    expect(await notes.getPublishedNote("first")).toMatchObject({ title: "First: a note", builds: ["16.0.1.2", "16.0.1.3"], body: "\nBody\n" });

    const first = await notes.getAdminNote("first");
    await notes.publishNote("first", first.rev, { ...first.live, title: "Edited" });
    const second = await notes.unpublishNote("second", 1);
    await notes.deleteNote("second", second.rev);
    expect(await notes.importNoteFiles(dir)).toBe(0);
    expect((await notes.listPublishedNotes()).map((n) => n.title)).toEqual(["Edited"]);
    silence.mockRestore();
    await rm(dir, { recursive: true });
  });

  it("accepts every note file in the repository", async () => {
    const silence = vi.spyOn(console, "error");
    const { readdirSync } = await import("node:fs");
    const files = readdirSync(config.noteFilesDir).filter((f) => f.endsWith(".md"));
    expect(await notes.importNoteFiles(config.noteFilesDir)).toBe(files.length);
    expect(silence).not.toHaveBeenCalled();
    silence.mockRestore();
    await rm(dir, { recursive: true });
  });
});
