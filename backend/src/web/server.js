import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { config } from "../config.js";
import { db } from "../db.js";
import { SEVERITY_RANK } from "../analysis/diff.js";
import { APPS, appLabel } from "../analysis/apps.js";
import { alreadySubscribedEmail, confirmEmail, signInEmail, welcomeEmail } from "../notify/email-templates.js";
import { sendEmail } from "../notify/senders.js";
import { parseSettings, WATCH_HOSTS } from "../notify/settings.js";
import { esc } from "../util/html.js";
import {
  apiChangesLine,
  crawlerHealth,
  plural,
  getApiType,
  getRelease,
  homeSnapshot,
  isTrack,
  latestNotableChange,
  listApiTypes,
  listReleases,
  overview,
  sitemapReleases,
  TYPE_RE,
} from "./queries.js";
import { createLiveFeed } from "./live.js";
import { createRunCache } from "./run-cache.js";
import { actionPage } from "./action-page.js";
import { publicApi } from "./public-api.js";
import { adminApi } from "./admin.js";
import { rateLimiter } from "./rate-limit.js";
import { getPublishedNote, isSlug, listPublishedNotes } from "../notes.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GROUP_RE = /^[\w.-]{1,80}$/;

const pct = (share) => `${Math.round(share * 100)}%`;

/** A sign-in code lives 15 minutes and allows 5 guesses; codes share the per-address email limits. */
export const CODE_TTL_MS = 15 * 60_000;
export const CODE_ATTEMPTS = 5;
const codeHash = (sub, code) => createHash("sha256").update(`${sub._id}:${code}`).digest();
const normEmail = (raw) =>
  String(raw ?? "")
    .trim()
    .toLowerCase();

export { apiChangesLine };

export function rssFeed(groups, publicUrl) {
  const items = groups
    .map((g) => {
      const link = `${publicUrl}/rollouts/${g.channel}/${encodeURIComponent(g.group)}`;
      const what = g.toBuild ? `build ${g.toBuild}` : g.removal ? "files removed" : "unversioned file change";
      const title = `[${g.severity}] Office.js ${g.channel}: ${what}`;
      const api = apiChangesLine(g);
      const description =
        `${api[0].toUpperCase()}${api.slice(1)}. ` +
        `${plural(g.files, "file")}, ${g.status === "complete" ? "rollout complete" : `on ~${pct(g.share)} of sampled edges`}.` +
        `${g.fromBuilds.length ? ` From ${g.fromBuilds.join(", ")}.` : ""}`;
      return (
        `<item><title>${esc(title)}</title><link>${esc(link)}</link><guid isPermaLink="true">${esc(link)}</guid>` +
        `<pubDate>${new Date(g.firstSeenAt).toUTCString()}</pubDate><description>${esc(description)}</description></item>`
      );
    })
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>silentship — Office.js CDN rollouts</title>` +
    `<link>${esc(publicUrl)}</link><description>New Office.js builds spreading across appsforoffice.microsoft.com and officeapis.public.onecdn.static.microsoft</description>${items}</channel></rss>`
  );
}

/** A subscriber's source as stored: lower case letters, digits, dots and dashes, at most 64; else "direct". */
export function signupSource(raw) {
  const s = String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "")
    .slice(0, 64);
  return s || "direct";
}

export async function buildServer() {
  // `true` would trust the whole X-Forwarded-For header, letting anyone pick their own IP; see config.trustProxy.
  const app = Fastify({ logger: { level: "info" }, trustProxy: config.trustProxy });
  const allowSubscribe = rateLimiter(5, 3600_000);
  const allowSignIn = rateLimiter(10, 3600_000);
  const allowCodeCheck = rateLimiter(30, 3600_000);
  // Global cap on confirmation emails: protects the Brevo quota and sender reputation from a botnet.
  const allowConfirmationEmail = rateLimiter(config.maxConfirmationsPerHour, 3600_000);
  const live = createLiveFeed();
  const cached = createRunCache(() => live.version);

  // The public read-only API (public-api.js): its own shapes, limits, CORS and cache, so its traffic cannot
  // push the site's pages out of the cache above.
  await app.register(publicApi({ cached: createRunCache(() => live.version, 200) }), { prefix: "/api/v1" });
  await app.register(adminApi, { prefix: "/api/admin" });

  /** For uptime monitors: 503 unless every channel finished a crawl recently and none is stuck. */
  app.get("/health", async (_req, reply) => {
    const report = await crawlerHealth();
    return reply.code(report.ok ? 200 : 503).send(report);
  });

  app.get("/api/overview", async () => live.snapshot?.overview ?? overview());

  /** The home page in one call: the same snapshot /api/live pushes. */
  app.get("/api/home", async () => live.snapshot ?? homeSnapshot());

  /** Releases (one per track and build, both endpoints), newest first; `channel` is the track. */
  app.get("/api/rollouts", async (req) => {
    const before = req.query.before ? new Date(req.query.before) : null;
    const args = {
      track: isTrack(req.query.channel) ? req.query.channel : null,
      severity: SEVERITY_RANK[req.query.severity] !== undefined ? req.query.severity : null,
      before: before && !Number.isNaN(before.getTime()) ? before : null,
      limit: Math.min(Math.max(Number(req.query.limit) || 30, 1), 100),
    };
    return { rollouts: await cached(`rollouts:${JSON.stringify(args)}`, () => listReleases(args)) };
  });

  app.get("/api/rollouts/:channel/:group", async (req, reply) => {
    const { channel, group } = req.params;
    if (!isTrack(channel) || !GROUP_RE.test(group)) return reply.code(404).send({ error: "not_found" });
    const detail = await cached(`release:${channel}/${group}`, () => getRelease(channel, group));
    if (!detail) return reply.code(404).send({ error: "not_found" });
    return detail;
  });

  /** Every API type changed by a confirmed rollout and the newest change that matters: the /reference hub. */
  app.get("/api/types", async () =>
    cached("types", async () => {
      const [types, latest] = await Promise.all([listApiTypes(), latestNotableChange()]);
      return { types, latest };
    }),
  );

  /** One type's change history; `type` in the reply is the canonical spelling (lookup is case-insensitive). */
  app.get("/api/types/:type", async (req, reply) => {
    const { type } = req.params;
    if (type.length > 200 || !TYPE_RE.test(type)) return reply.code(404).send({ error: "not_found" });
    const detail = await cached(`type:${type}`, () => getApiType(type));
    if (!detail) return reply.code(404).send({ error: "not_found" });
    return detail;
  });

  /** Keys and dates of every rollout and API type page; the frontend renders /sitemap.xml from it. */
  app.get("/api/sitemap", async () =>
    cached("sitemap", async () => {
      const [rollouts, types] = await Promise.all([sitemapReleases(), listApiTypes()]);
      // `docs`: the frontend keeps undocumented types out of the sitemap (they are noindex).
      return { rollouts, types: types.map((t) => ({ type: t.type, docs: t.docs?.status ?? null, lastModified: t.lastModified })) };
    }),
  );

  /** Published notes, newest first, without the text; the frontend renders /notes, its feed and the sitemap from it. */
  app.get("/api/notes", async () => ({ notes: await listPublishedNotes() }));

  /** One published note with its Markdown `body`. */
  app.get("/api/notes/:slug", async (req, reply) => {
    const note = isSlug(req.params.slug) ? await getPublishedNote(req.params.slug) : null;
    return note ?? reply.code(404).send({ error: "not_found" });
  });

  app.get("/rss.xml", async (_req, reply) => {
    const feed = await cached("rss", async () => rssFeed(await listReleases({ limit: 50 }), config.publicUrl));
    reply.type("application/rss+xml; charset=utf-8").send(feed);
  });

  /**
   * Claims one email to this address: one a minute, 3 per 10 minutes, 10 a day, so no form can be used to
   * flood an inbox. Atomic: parallel submits must not all pass the check before any of them records it.
   */
  async function claimEmailSlot(email) {
    const { subscribers } = await db();
    const now = new Date();
    const ago = (ms) => new Date(now.getTime() - ms);
    const sentToday = { $filter: { input: { $ifNull: ["$confirmationsSent", []] }, cond: { $gt: ["$$this", ago(24 * 3600_000)] } } };
    const sentSince = (ms) => ({ $size: { $filter: { input: sentToday, cond: { $gt: ["$$this", ago(ms)] } } } });
    const { modifiedCount } = await subscribers.updateOne(
      {
        email,
        $expr: {
          $and: [
            { $lt: [{ $size: sentToday }, 10] },
            { $lt: [sentSince(10 * 60_000), 3] },
            { $eq: [sentSince(60_000), 0] },
          ],
        },
      },
      [{ $set: { confirmationsSent: { $concatArrays: [sentToday, [now]] } } }],
    );
    return modifiedCount > 0;
  }

  /**
   * The subscribe form, and a sign-in by an address that is not subscribed. Every call gets an email within
   * claimEmailSlot's limits, so "check your inbox" is true and the reply leaks nothing. False over the global cap.
   */
  async function subscribeAddress(email, channels, source) {
    const { subscribers } = await db();
    const existing = await subscribers.findOne({ email });
    let sub;
    if (!existing) {
      sub = {
        email,
        token: randomBytes(24).toString("base64url"),
        // First touch only: utm_source, a referrer's domain or "direct" — one word, no IP, no URL.
        source: signupSource(source),
        createdAt: new Date(),
        confirmedAt: null,
        unsubscribedAt: null,
        minSeverity: "low",
        channels,
        watchItems: [],
      };
      await subscribers.insertOne(sub);
    } else {
      // Anyone can submit any address, so a previously unsubscribed one must confirm again, and a confirmed
      // one keeps its settings: a channel it does not have yet waits in pendingChannels for the click.
      const addsChannel = channels.some((c) => !(existing.channels ?? []).includes(c));
      const update = existing.unsubscribedAt
        ? { channels, unsubscribedAt: null, confirmedAt: null }
        : !existing.confirmedAt
          ? { channels }
          : addsChannel
            ? { pendingChannels: [...new Set([...(existing.channels ?? []), ...channels])] }
            : {};
      sub = { ...existing, ...update };
      if (Object.keys(update).length) await subscribers.updateOne({ _id: existing._id }, { $set: update });
    }
    if (await claimEmailSlot(email)) {
      if (!allowConfirmationEmail("global")) return false;
      const link = `${config.publicUrl}/confirm?token=${sub.token}`;
      const message =
        !sub.confirmedAt || sub.pendingChannels
          ? { ...confirmEmail({ link, channels: sub.pendingChannels ?? sub.channels ?? channels }), replyTo: config.mailReplyTo }
          : alreadySubscribedEmail({
              channels: sub.channels,
              unsubscribe: `${config.publicUrl}/unsubscribe?token=${sub.token}`,
            });
      await sendEmail({ to: email, ...message });
    }
    return true;
  }

  app.post("/api/subscribe", { bodyLimit: 4096 }, async (req, reply) => {
    const email = normEmail(req.body?.email);
    if (!EMAIL_RE.test(email) || email.length > 254) return reply.code(400).send({ error: "invalid_email" });
    if (!allowSubscribe(req.ip)) return reply.code(429).send({ error: "too_many_requests" });
    const channels = req.body?.beta ? ["prod", "beta"] : ["prod"];
    if (!(await subscribeAddress(email, channels, req.body?.source))) {
      return reply.code(429).send({ error: "too_many_requests" });
    }
    // Same answer whether or not the address was already known, so the form does not leak subscribers.
    return { ok: true };
  });

  // Sign-in on /settings, no password: whoever reads the inbox owns the address. A subscribed address gets
  // a 6-digit code and the settings button; any other address gets the confirmation email, as from the
  // subscribe form (confirming opens the settings too). The reply is the same either way.
  app.post("/api/signin", { bodyLimit: 4096 }, async (req, reply) => {
    const email = normEmail(req.body?.email);
    if (!EMAIL_RE.test(email) || email.length > 254) return reply.code(400).send({ error: "invalid_email" });
    if (!allowSignIn(req.ip)) return reply.code(429).send({ error: "too_many_requests" });
    const { subscribers } = await db();
    const sub = await subscribers.findOne({ email });
    if (!sub?.confirmedAt || sub.unsubscribedAt) {
      if (!(await subscribeAddress(email, ["prod"], req.body?.source))) {
        return reply.code(429).send({ error: "too_many_requests" });
      }
      return { ok: true };
    }
    if (await claimEmailSlot(email)) {
      if (!allowConfirmationEmail("global")) return reply.code(429).send({ error: "too_many_requests" });
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      await subscribers.updateOne(
        { _id: sub._id },
        { $set: { signInCode: { hash: codeHash(sub, code), expiresAt: new Date(Date.now() + CODE_TTL_MS), attempts: 0 } } },
      );
      await sendEmail({ to: email, ...signInEmail({ code, settings: `${config.publicUrl}/settings#token=${sub.token}` }) });
    }
    return { ok: true };
  });

  /** The code from the sign-in email in exchange for the subscriber's token, which the browser keeps. */
  app.post("/api/signin/verify", { bodyLimit: 4096 }, async (req, reply) => {
    if (!allowCodeCheck(req.ip)) return reply.code(429).send({ error: "too_many_requests" });
    const email = normEmail(req.body?.email);
    const code = String(req.body?.code ?? "").replace(/\s+/g, "");
    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return reply.code(400).send({ error: "invalid_code" });
    const { subscribers } = await db();
    // The attempt is counted first and atomically, so parallel guesses cannot exceed the limit.
    const sub = await subscribers.findOneAndUpdate(
      {
        email,
        confirmedAt: { $ne: null },
        unsubscribedAt: null,
        "signInCode.expiresAt": { $gt: new Date() },
        "signInCode.attempts": { $lt: CODE_ATTEMPTS },
      },
      { $inc: { "signInCode.attempts": 1 } },
      { returnDocument: "after" },
    );
    const stored = sub?.signInCode?.hash;
    const expected = stored ? Buffer.from(stored.buffer ?? stored) : null;
    const given = sub ? codeHash(sub, code) : null;
    if (!expected || expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return reply.code(400).send({ error: "invalid_code" });
    }
    await subscribers.updateOne({ _id: sub._id }, { $unset: { signInCode: "" } });
    return reply.header("cache-control", "no-store").send({ token: sub.token, email: sub.email });
  });

  // Email links: GET only shows a page with a button (mail scanners open every link), POST changes state.
  async function subscriberByToken(req) {
    const token = typeof req.query.token === "string" ? req.query.token : null;
    if (!token) return null;
    const { subscribers } = await db();
    return subscribers.findOne({ token });
  }
  const notice = (reply, name) => reply.redirect(`${config.publicUrl}/?notice=${name}`, 303);
  /** A confirmed subscriber lands on their settings; `welcome` shows "you're subscribed" there. */
  const toSettings = (reply, sub, welcome) =>
    reply.redirect(`${config.publicUrl}/settings${welcome ? "?welcome=1" : ""}#token=${sub.token}`, 303);
  const page = (reply, args) => reply.type("text/html; charset=utf-8").header("cache-control", "no-store").send(actionPage(args));

  app.get("/confirm", async (req, reply) => {
    const sub = await subscriberByToken(req);
    if (!sub) return notice(reply, "invalid-link");
    if (sub.confirmedAt && !sub.unsubscribedAt && !sub.pendingChannels) return toSettings(reply, sub, false);
    const channels = sub.pendingChannels ?? sub.channels ?? ["prod"];
    return page(reply, {
      title: "Confirm your subscription",
      text: `Alerts about Office.js rollouts on the ${channels.includes("beta") ? "production and beta channels" : "production channel"} will go to ${sub.email}.`,
      button: "Confirm",
      action: `/confirm?token=${encodeURIComponent(sub.token)}`,
    });
  });

  app.post("/confirm", async (req, reply) => {
    const sub = await subscriberByToken(req);
    if (!sub) return notice(reply, "invalid-link");
    const { subscribers } = await db();
    const channels = sub.pendingChannels ?? sub.channels;
    await subscribers.updateOne(
      { _id: sub._id },
      {
        $set: { confirmedAt: sub.confirmedAt ?? new Date(), unsubscribedAt: null, channels },
        $unset: { pendingChannels: "" },
      },
    );
    // A welcome once, on the first confirmation; an atomic flag so a double click does not send two.
    const { modifiedCount } = sub.confirmedAt
      ? { modifiedCount: 0 }
      : await subscribers.updateOne({ _id: sub._id, welcomedAt: null }, { $set: { welcomedAt: new Date() } });
    if (modifiedCount) {
      const unsubscribe = `${config.publicUrl}/unsubscribe?token=${sub.token}`;
      await sendEmail({
        to: sub.email,
        ...welcomeEmail({ channels: channels ?? ["prod"], unsubscribe }),
        replyTo: config.mailReplyTo,
        headers: { "List-Unsubscribe": `<${unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }).catch((err) => req.log.error(`welcome email to subscriber failed: ${String(err)}`));
    }
    return toSettings(reply, sub, true);
  });

  app.get("/unsubscribe", async (req, reply) => {
    const sub = await subscriberByToken(req);
    if (!sub) return notice(reply, "invalid-link");
    if (sub.unsubscribedAt) return notice(reply, "unsubscribed");
    return page(reply, {
      title: "Unsubscribe",
      text: `Stop Office.js alerts to ${sub.email}.`,
      button: "Unsubscribe",
      action: `/unsubscribe?token=${encodeURIComponent(sub.token)}`,
      // Too many emails? Fewer may do. Also the way in for emails sent before "Manage alerts" existed.
      ...(sub.confirmedAt && {
        aside: {
          text: "Too many emails?",
          link: "Only get alerts for the APIs you use",
          href: `${config.publicUrl}/settings#token=${sub.token}`,
        },
      }),
    });
  });

  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) =>
    done(null, body),
  );
  // The button on the page above, and RFC 8058 one-click unsubscribe: mail clients POST
  // "List-Unsubscribe=One-Click" to the header URL and expect a plain 200, not a redirect.
  app.post("/unsubscribe", async (req, reply) => {
    const sub = await subscriberByToken(req);
    if (sub) {
      const { subscribers } = await db();
      await subscribers.updateOne({ _id: sub._id }, { $set: { unsubscribedAt: sub.unsubscribedAt ?? new Date() } });
    }
    if (String(req.body ?? "").includes("List-Unsubscribe=One-Click")) return reply.code(200).send({ ok: true });
    return notice(reply, sub ? "unsubscribed" : "invalid-link");
  });

  // Alert settings, reached by the token in every email (like /unsubscribe): channels, minimum severity,
  // applications and the watchlist. The token proves the inbox, so a new channel needs no second confirmation here.
  const settingsOf = (sub) => ({
    email: sub.email,
    channels: sub.channels ?? ["prod"],
    minSeverity: sub.minSeverity ?? "low",
    apps: sub.apps ?? [],
    appList: APPS.map((a) => [a, appLabel(a)]),
    watchItems: (sub.watchItems ?? []).map((w) => ({ pattern: w.pattern, hosts: w.hosts ?? [] })),
    hosts: WATCH_HOSTS,
  });
  async function settingsSubscriber(req, reply) {
    const sub = await subscriberByToken(req);
    if (!sub) return void reply.code(404).send({ error: "invalid_link" });
    if (sub.unsubscribedAt) return void reply.code(410).send({ error: "unsubscribed" });
    if (!sub.confirmedAt) return void reply.code(403).send({ error: "not_confirmed" });
    return sub;
  }

  app.get("/api/settings", async (req, reply) => {
    const sub = await settingsSubscriber(req, reply);
    if (!sub) return reply;
    return reply.header("cache-control", "no-store").send(settingsOf(sub));
  });

  app.post("/api/settings", { bodyLimit: 16384 }, async (req, reply) => {
    const sub = await settingsSubscriber(req, reply);
    if (!sub) return reply;
    const parsed = parseSettings(req.body);
    if (parsed.error) return reply.code(400).send(parsed);
    const { subscribers } = await db();
    await subscribers.updateOne(
      { _id: sub._id },
      { $set: { ...parsed.settings, settingsUpdatedAt: new Date() }, $unset: { pendingChannels: "" } },
    );
    return reply.header("cache-control", "no-store").send(settingsOf({ ...sub, ...parsed.settings }));
  });

  // Live updates (Server-Sent Events): a fresh snapshot whenever a crawl starts or finishes.
  app.get("/api/live", (req, reply) => live.handle(req, reply));
  app.addHook("onReady", async () => live.start());
  app.addHook("preClose", async () => live.stop());

  return app;
}

export async function startServer() {
  const app = await buildServer();
  await app.listen({ port: config.port, host: config.host });
  return app;
}
