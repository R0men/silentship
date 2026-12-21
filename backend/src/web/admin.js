import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { db } from "../db.js";
import { adminSignInEmail } from "../notify/email-templates.js";
import { sendEmail } from "../notify/senders.js";
import {
  cleanNote,
  createDraft,
  deleteNote,
  discardDraft,
  getAdminNote,
  isSlug,
  listAdminNotes,
  publishNote,
  publishProblems,
  saveDraft,
  unpublishNote,
} from "../notes.js";
import { rateLimiter } from "./rate-limit.js";

/**
 * The owner's API behind /admin: sign-in by an emailed code, then notes. One account, ADMIN_EMAIL; without it
 * every route here is a 404.
 *
 * The session is an HttpOnly, SameSite=Strict cookie sent to /api/admin only; the database keeps its hash.
 * Writes must also be JSON, which another site cannot send without a CORS preflight, and none is answered here.
 */
export const CODE_TTL_MS = 15 * 60_000;
const CODE_ATTEMPTS = 5;
/** Codes by email: one a minute, ten a day, so nobody who learns the address can flood the inbox. */
const CODE_EVERY_MS = 60_000;
const CODES_PER_DAY = 10;
const DAY_MS = 24 * 3600_000;
export const SESSION_TTL_MS = 30 * DAY_MS;
const COOKIE = "silentship_admin";
/** A long note with its front matter fields; nginx has the same limit for /api/admin/. */
const BODY_LIMIT = 512 * 1024;

const sha256 = (v) => createHash("sha256").update(v).digest();
const codeHash = (code) => sha256(`${config.adminEmail}:${code}`).toString("hex");
const sameText = (a, b) => timingSafeEqual(sha256(a), sha256(b));

function cookie(value, maxAgeSeconds) {
  const secure = config.publicUrl.startsWith("https:") ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

function sessionId(req) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]{20,100})(?:;|$)`).exec(req.headers.cookie ?? "");
  return m ? sha256(m[1]).toString("hex") : null;
}

/** Stores a new code unless one was sent too recently; false over the limits. Atomic under parallel requests. */
async function claimCode(code) {
  const { adminAuth } = await db();
  const now = Date.now();
  await adminAuth.updateOne({ _id: "code" }, { $setOnInsert: { sent: [] } }, { upsert: true }).catch((err) => {
    // Two first requests at once: the other one created it.
    if (err?.code !== 11000) throw err;
  });
  const sentToday = { $filter: { input: "$sent", cond: { $gt: ["$$this", new Date(now - DAY_MS)] } } };
  const sentJustNow = { $filter: { input: "$sent", cond: { $gt: ["$$this", new Date(now - CODE_EVERY_MS)] } } };
  const { modifiedCount } = await adminAuth.updateOne(
    { _id: "code", $expr: { $and: [{ $lt: [{ $size: sentToday }, CODES_PER_DAY] }, { $eq: [{ $size: sentJustNow }, 0] }] } },
    [
      {
        $set: {
          hash: codeHash(code),
          expiresAt: new Date(now + CODE_TTL_MS),
          attempts: 0,
          sent: { $concatArrays: [sentToday, [new Date(now)]] },
        },
      },
    ],
  );
  return modifiedCount > 0;
}

/** True once for the right code: the attempt is counted before the comparison, the code dies with its use. */
async function useCode(code) {
  const { adminAuth } = await db();
  const row = await adminAuth.findOneAndUpdate(
    { _id: "code", expiresAt: { $gt: new Date() }, attempts: { $lt: CODE_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (!row?.hash || !sameText(row.hash, codeHash(code))) return false;
  const { modifiedCount } = await adminAuth.updateOne(
    { _id: "code", hash: row.hash },
    { $unset: { hash: "", expiresAt: "", attempts: "" } },
  );
  return modifiedCount > 0;
}

export async function adminApi(app) {
  const allowSignIn = rateLimiter(10, 3600_000);
  const allowCodeCheck = rateLimiter(30, 3600_000);

  app.addHook("onRequest", async (req, reply) => {
    reply.header("cache-control", "no-store").header("x-robots-tag", "noindex");
    if (!config.adminEmail) return reply.code(404).send({ error: "not_found" });
    if (req.method !== "GET" && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) {
      return reply.code(415).send({ error: "json_only" });
    }
  });

  // The answer never says whether the address is the owner's; the email goes out after it, so timing does not either.
  app.post("/signin", { bodyLimit: 4096 }, async (req, reply) => {
    if (!allowSignIn(req.ip)) return reply.code(429).send({ error: "too_many_requests" });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (sameText(email, config.adminEmail)) {
      const send = async () => {
        const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
        if (await claimCode(code)) await sendEmail({ to: config.adminEmail, ...adminSignInEmail({ code }) });
        else req.log.warn("admin sign-in code not sent: over the limit");
      };
      send().catch((err) => req.log.error(`admin sign-in email failed: ${String(err)}`));
    }
    return { ok: true };
  });

  app.post("/signin/verify", { bodyLimit: 4096 }, async (req, reply) => {
    if (!allowCodeCheck(req.ip)) return reply.code(429).send({ error: "too_many_requests" });
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const code = String(req.body?.code ?? "").replace(/\s+/g, "");
    if (!sameText(email, config.adminEmail) || !/^\d{6}$/.test(code) || !(await useCode(code))) {
      return reply.code(400).send({ error: "invalid_code" });
    }
    const token = randomBytes(32).toString("base64url");
    const { adminSessions } = await db();
    await adminSessions.insertOne({
      _id: sha256(token).toString("hex"),
      email: config.adminEmail,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });
    return reply.header("set-cookie", cookie(token, SESSION_TTL_MS / 1000)).send({ ok: true });
  });

  app.register(async (owner) => {
    owner.addHook("onRequest", async (req, reply) => {
      const id = sessionId(req);
      const { adminSessions } = await db();
      // The address is compared too: changing ADMIN_EMAIL ends every session of the old one.
      const session = id && (await adminSessions.findOne({ _id: id, email: config.adminEmail, expiresAt: { $gt: new Date() } }));
      if (!session) return reply.code(401).send({ error: "signed_out" });
    });

    owner.post("/signout", async (req, reply) => {
      const { adminSessions } = await db();
      await adminSessions.deleteOne({ _id: sessionId(req) });
      return reply.header("set-cookie", cookie("", 0)).send({ ok: true });
    });

    owner.get("/notes", async () => ({ notes: await listAdminNotes() }));

    owner.get("/notes/:slug", async (req, reply) => {
      const note = await getAdminNote(req.params.slug);
      return note ?? reply.code(404).send({ error: "not_found" });
    });

    owner.post("/notes", { bodyLimit: BODY_LIMIT }, async (req, reply) => {
      const slug = req.body?.slug;
      if (!isSlug(slug)) return reply.code(400).send({ error: "invalid_slug" });
      const draft = cleanNote(req.body?.note);
      if (!draft) return reply.code(400).send({ error: "invalid_note" });
      const note = await createDraft(slug, draft);
      return note ? reply.code(201).send(note) : reply.code(409).send({ error: "slug_taken" });
    });

    /** Null from a write: the note is gone, or its state or revision is not what the editor had. */
    const answer = (reply, note) => note ?? reply.code(409).send({ error: "conflict" });
    const revOf = (req) => (Number.isInteger(req.body?.rev) ? req.body.rev : -1);

    owner.put("/notes/:slug", { bodyLimit: BODY_LIMIT }, async (req, reply) => {
      const draft = cleanNote(req.body?.note);
      if (!draft) return reply.code(400).send({ error: "invalid_note" });
      return answer(reply, await saveDraft(req.params.slug, revOf(req), draft));
    });

    // Publishes the text in the request, not a stored draft: what the owner sees is what goes live.
    owner.post("/notes/:slug/publish", { bodyLimit: BODY_LIMIT }, async (req, reply) => {
      const live = cleanNote(req.body?.note);
      if (!live) return reply.code(400).send({ error: "invalid_note" });
      const problems = publishProblems(live);
      if (problems.length) return reply.code(400).send({ error: "not_ready", problems });
      return answer(reply, await publishNote(req.params.slug, revOf(req), live));
    });

    owner.post("/notes/:slug/unpublish", async (req, reply) => answer(reply, await unpublishNote(req.params.slug, revOf(req))));
    owner.post("/notes/:slug/discard", async (req, reply) => answer(reply, await discardDraft(req.params.slug, revOf(req))));
    owner.post("/notes/:slug/delete", async (req, reply) => {
      const gone = await deleteNote(req.params.slug, revOf(req));
      return gone ? { ok: true } : answer(reply, null);
    });
  });
}
