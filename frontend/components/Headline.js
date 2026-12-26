"use client";

import { pct } from "@/lib/format";
import { useLive } from "./Live";

/** The rollout to name first: production before beta, then the one with most files. */
export function mainRollout(overview) {
  for (const channel of ["prod", "beta"]) {
    const active = overview?.channels.find((c) => c.channel === channel)?.active ?? [];
    const [g] = [...active].sort((a, b) => b.files - a.files);
    if (g) return g;
  }
  return null;
}

/**
 * The h1. Its first line is what the page is ("Office.js changelog", the phrase people search for) and the state
 * of the CDN right now; the promise under it never changes. Shares are of sampled edges, not of users.
 */
export default function Headline({ initial }) {
  const { data } = useLive(initial);
  const g = mainRollout(data?.overview);
  const state = g
    ? `rolling out${g.channel === "beta" ? " on beta" : ""}, ${pct(g.share)} of sampled edges`
    : data?.overview
      ? "no rollout in progress"
      : "live from the CDN";
  return (
    <h1 className="hero-title">
      <span className="eyebrow">
        <span className={`dot ${g?.severity === "high" ? "dot-bad" : "dot-ok"}`} /> Office.js changelog · {state}{" "}
      </span>
      Know when Office.js changes before your users do.
    </h1>
  );
}
