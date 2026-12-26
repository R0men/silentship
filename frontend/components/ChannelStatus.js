"use client";

import Link from "next/link";
import { track } from "@/lib/analytics";
import {
  channelLabel,
  endpointProgress,
  ENDPOINTS,
  fmtDate,
  groupTitle,
  plural,
  shortBuild,
  STATUS_LABEL,
} from "@/lib/format";
import { mainRollout } from "./Headline";
import { useLive } from "./Live";
import { Severity, ShareBar, TimeAgo } from "./ui";

const hrefOf = (channel, g) => `/rollouts/${channel}/${encodeURIComponent(g.group)}`;

/** One track: the build it settled on, and the release in flight or how the newest one ended. */
function Track({ c }) {
  const [g] = c.active;
  const last = c.latest;
  return (
    <div className="stat">
      <h3>{channelLabel(c.channel)}</h3>
      <p className="stat-value mono">{c.build ?? "—"}</p>
      {g ? (
        <Link className="stat-note" href={hrefOf(c.channel, g)}>
          <ShareBar share={g.share} status={g.status} />
          <span className="stat-next">→ {groupTitle(g)}</span>
          {endpointProgress(g)}
          {c.active.length > 1 && `, and ${c.active.length - 1} more`}
        </Link>
      ) : (
        last && (
          <Link className="stat-note" href={hrefOf(c.channel, last)}>
            {last.status === "complete" && last.completedAt
              ? `Complete since ${fmtDate(last.completedAt).split(",")[0]}`
              : `${STATUS_LABEL[last.status]}: ${groupTitle(last)}`}
          </Link>
        )
      )}
    </div>
  );
}

/** What the newest release does to the API: the one in flight, else the latest on production. */
function Release({ overview }) {
  const rolling = mainRollout(overview);
  const g = rolling ?? overview.channels.map((c) => c.latest).find(Boolean);
  if (!g) return null;
  return (
    <div className="stat">
      <h3>{rolling ? "Rolling out" : "Latest release"}</h3>
      <p className="stat-value">{g.uniqueApiChanges ? plural(g.uniqueApiChanges, "API change") : "No API changes"}</p>
      <Link
        className="stat-note"
        href={hrefOf(g.channel, g)}
        onClick={() => track("open_rollout", { channel: g.channel, severity: g.severity, from: "headline" })}
      >
        <Severity value={g.severity} /> <span className="stat-more">What changed →</span>
      </Link>
    </div>
  );
}

/**
 * Whether production is the same on both endpoints. Only between rollouts: an endpoint's build is that of one file,
 * office.js, which can finish long before the host files.
 */
function endpointsNote(prod) {
  const { legacy, onecdn } = prod.endpoints ?? {};
  if (prod.active.length || !legacy?.build || !onecdn?.build) return null;
  if (legacy.build === onecdn.build) return "Same build on both endpoints";
  return `${ENDPOINTS.legacy.label} ${shortBuild(legacy.build)}, ${ENDPOINTS.onecdn.label} ${shortBuild(onecdn.build)}`;
}

function Check({ prod }) {
  return (
    <div className="stat">
      <h3>Last check</h3>
      <p className="stat-value">
        {prod.lastStatus === "failed" ? "Failed" : prod.lastStatus === "running" ? "Running now" : <TimeAgo date={prod.lastCrawlAt} />}
      </p>
      <p className="stat-note">{endpointsNote(prod) ?? "Every file sampled every 10 minutes"}</p>
    </div>
  );
}

/** The CDN right now, one fact per grid module. The top of the rollouts block: no divider between it and the table. */
export default function ChannelStatus({ initial }) {
  const { data } = useLive(initial);
  const overview = data?.overview;
  return (
    <section className="stats" id="status" aria-labelledby="status-title">
      <h2 className="sr-only" id="status-title">
        Office.js on the CDN right now
      </h2>
      {overview ? (
        <>
          {overview.channels.map((c) => (
            <Track key={c.channel} c={c} />
          ))}
          <Release overview={overview} />
          <Check prod={overview.channels[0]} />
        </>
      ) : (
        <p className="muted">Monitor API is unreachable right now.</p>
      )}
    </section>
  );
}
