"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { track, trackOnce } from "@/lib/analytics";
import {
  apiChangesText,
  channelLabel,
  CHANNELS,
  divergence,
  groupTitle,
  notYetOn,
  pct,
  plural,
  shortBuild,
  STATUS_LABEL,
} from "@/lib/format";
import { Segmented, Severity, ShareBar, TimeAgo } from "./ui";
import { useToast } from "./Toast";
import { useLive, useLiveEvent } from "./Live";

const keyOf = (g) => `${g.channel}/${g.group}`;

/** Update rows we already show and put new ones on top, keeping pages loaded with "Load more". */
function merge(current, fresh) {
  const byKey = new Map(fresh.map((g) => [keyOf(g), g]));
  const kept = current.map((g) => byKey.get(keyOf(g)) ?? g);
  const known = new Set(current.map(keyOf));
  const added = fresh.filter((g) => !known.has(keyOf(g)));
  return [...added, ...kept].sort((a, b) => new Date(b.firstSeenAt) - new Date(a.firstSeenAt));
}

const PAGE = 30;

/** One rollout: a build on one track. Four facts, one per grid module. */
function Row({ g }) {
  const badge = divergence(g) ?? notYetOn(g);
  // Several builds fit the module only without the last part of their numbers.
  const from = g.fromBuilds.length > 1 ? g.fromBuilds.map(shortBuild) : g.fromBuilds;
  return (
    <Link
      className="rollout-row"
      href={`/rollouts/${g.channel}/${encodeURIComponent(g.group)}`}
      onClick={() => track("open_rollout", { channel: g.channel, severity: g.severity, from: "list" })}
    >
      <span>
        <b className="mono">{groupTitle(g)}</b>
        <small>
          <TimeAgo date={g.firstSeenAt} prefix="started " />
        </small>
      </span>
      <span>
        <b>{channelLabel(g.channel)}</b>
        {g.fromBuilds.length > 0 && <small>from {from.join(", ")}</small>}
      </span>
      <span title={apiChangesText(g)}>
        <b>{g.uniqueApiChanges ? plural(g.uniqueApiChanges, "API change") : "No API changes"}</b>
        <small>{plural(g.files, "file")}</small>
      </span>
      <span>
        <Severity value={g.severity} />
        <small>
          <span className={`rstatus rstatus-${g.status}`}>
            {STATUS_LABEL[g.status]}
            {g.status !== "complete" && ` ${pct(g.share)}`}
          </span>
          {badge && ` · ${badge}`}
        </small>
        {g.status === "rolling" && <ShareBar share={g.share} status={g.status} />}
      </span>
    </Link>
  );
}

/** `initial` is the home snapshot { overview, rollouts, at }: a live one older than it never replaces it. */
export default function Rollouts({ initial }) {
  const toast = useToast();
  const { data } = useLive(initial);
  const stats = data?.overview?.stats;
  const [groups, setGroups] = useState(initial?.rollouts ?? []);
  const [done, setDone] = useState((initial?.rollouts ?? []).length < PAGE);
  const [channel, setChannel] = useState("all");
  const [severity, setSeverity] = useState("all");
  const [loading, setLoading] = useState(false);
  const section = useRef(null);

  // view_rollouts: the list scrolled into view, once per visit.
  useEffect(() => {
    const el = section.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      trackOnce("view_rollouts");
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Live: the snapshot carries the unfiltered first page; with filters on, refetch that view instead.
  useLiveEvent(async (snapshot) => {
    if (channel === "all" && severity === "all") {
      setGroups((current) => merge(current, snapshot.rollouts));
      return;
    }
    const q = new URLSearchParams({ limit: String(PAGE) });
    if (channel !== "all") q.set("channel", channel);
    if (severity !== "all") q.set("severity", severity);
    try {
      const res = await fetch(`/api/rollouts?${q}`);
      if (!res.ok) return;
      const { rollouts: fresh } = await res.json();
      setGroups((current) => merge(current, fresh));
    } catch {
      // Next update will try again.
    }
  });

  async function load({ reset, ch = channel, sev = severity }) {
    setLoading(true);
    const q = new URLSearchParams({ limit: String(PAGE) });
    if (ch !== "all") q.set("channel", ch);
    if (sev !== "all") q.set("severity", sev);
    const last = reset ? null : groups[groups.length - 1];
    if (last) q.set("before", last.firstSeenAt);
    try {
      const res = await fetch(`/api/rollouts?${q}`);
      if (!res.ok) throw new Error();
      const { rollouts: page } = await res.json();
      setGroups(reset ? page : [...groups, ...page]);
      setDone(page.length < PAGE);
    } catch {
      toast("Could not load rollouts.", true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="section rollouts" id="rollouts" aria-labelledby="rollouts-title" ref={section}>
      <div className="rollouts-head grid">
        <div className="rollouts-title">
          <h2 id="rollouts-title">Rollouts</h2>
          {stats && (
            <p>
              {stats.rollouts30d} build{stats.rollouts30d === 1 ? "" : "s"} rolled out in the last 30 days ·{" "}
              {stats.high30d} with high-severity changes
            </p>
          )}
        </div>
        <Segmented
          label="Channel"
          value={channel}
          options={[["all", "All"], ...Object.entries(CHANNELS).map(([c, { label }]) => [c, label])]}
          onChange={(v) => {
            setChannel(v);
            load({ reset: true, ch: v });
          }}
        />
        <Segmented
          label="Severity"
          value={severity}
          options={[
            ["all", "Any"],
            ["high", "High"],
            ["medium", "Medium"],
            ["low", "Low"],
          ]}
          onChange={(v) => {
            setSeverity(v);
            load({ reset: true, sev: v });
          }}
        />
      </div>

      <div className={`rollout-rows${loading ? " is-loading" : ""}`}>
        {groups.length ? (
          groups.map((g) => <Row key={keyOf(g)} g={g} />)
        ) : (
          <div className="empty">
            <b>No rollouts yet.</b> The first crawl records which version every file is on; new builds show up here as
            they spread across the CDN.
          </div>
        )}
      </div>

      {!done && (
        <div className="more">
          <button className="link-btn" type="button" disabled={loading} onClick={() => load({ reset: false })}>
            {loading ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </section>
  );
}
