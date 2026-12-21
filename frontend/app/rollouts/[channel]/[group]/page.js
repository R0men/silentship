import Link from "next/link";
import { notFound } from "next/navigation";
import RolloutView from "@/components/RolloutView";
import JsonLd from "@/components/JsonLd";
import { LiveRefresh } from "@/components/Live";
import { ChannelTag, Severity, ShareBar, When } from "@/components/ui";
import { apiGet } from "@/lib/api";
import {
  apiChangesText,
  channelLabel,
  CHANNELS,
  ENDPOINTS,
  fmtDate,
  groupTitle,
  pct,
  plural,
  releaseSummary,
  shortBuild,
  STATUS_LABEL,
} from "@/lib/format";
import { listNotesOr } from "@/lib/notes";
import { breadcrumbs, officeJs, techArticle } from "@/lib/jsonLd";
import { ENDPOINTS_NOTE, ownImage, pageMeta } from "@/lib/site";

export const dynamic = "force-dynamic";

async function load(params) {
  const { channel, group } = await params;
  if (!(channel in CHANNELS)) return null;
  return apiGet(`/api/rollouts/${channel}/${encodeURIComponent(decodeURIComponent(group))}`);
}

const pathOf = (channel, group) => `/rollouts/${channel}/${encodeURIComponent(group)}`;

/**
 * Path, canonical, title and description: one source for the metadata and the structured data. A beta
 * release with the same API changes as production names the production page as canonical.
 */
function describe(r) {
  const channel = channelLabel(r.channel).toLowerCase();
  const changes = r.uniqueApiChanges
    ? `${plural(r.uniqueApiChanges, "API change")} in ${r.apiChangeFiles} of ${plural(r.files, "host file")}`
    : `no public API changes in ${plural(r.files, "host file")}`;
  const state =
    r.status === "complete"
      ? "rollout complete"
      : r.status === "abandoned"
        ? "pulled back"
        : `rolling out, on ${pct(r.share)} of sampled edges`;
  const build = r.toBuild ? shortBuild(r.toBuild) : groupTitle(r);
  return {
    path: pathOf(r.channel, r.group),
    canonical: pathOf(r.canonicalTrack ?? r.channel, r.group),
    title: `Office.js ${build} (${channel}): ${r.uniqueApiChanges ? plural(r.uniqueApiChanges, "API change") : "no API changes"}`,
    description: `Office.js ${groupTitle(r)} on the ${channel} CDN: ${changes}, ${r.severity} severity; ${state}. First seen ${fmtDate(r.firstSeenAt)}.`,
  };
}

function jsonLd(r) {
  const { canonical, title, description } = describe(r);
  return [
    techArticle({
      path: canonical,
      headline: title,
      description,
      datePublished: r.firstSeenAt,
      dateModified: r.completedAt ?? r.lastSeenAt,
      about: officeJs(r.toBuild),
      image: ownImage(canonical, title).url,
    }),
    breadcrumbs([[title, canonical]]),
  ];
}

/** loader-flags-changed: the notice and a link to the endpoints note. */
function FlagsNotice({ flags }) {
  return (
    <p className="flags-notice">
      {flags.notice} <Link href={ENDPOINTS_NOTE}>What the flags do and who can break</Link>
    </p>
  );
}

/** One endpoint's progress: share, bar and when it completed, or why there is no bar. */
function EndpointProgress({ name, e }) {
  const label = ENDPOINTS[name];
  const head = (
    <div className="endpoint-head">
      <span className="endpoint-name">{label.label}</span>
      <span className="faint mono">{label.host}</span>
    </div>
  );
  if (!e || e.status === "stable") {
    return (
      <div className="endpoint">
        {head}
        <div className="muted">{e ? "served it when monitoring of this endpoint began" : "not seen yet"}</div>
      </div>
    );
  }
  return (
    <div className="endpoint">
      {head}
      <div className="endpoint-figure">
        <b>{pct(e.share)}</b>
        <span className="muted">
          {e.status === "complete"
            ? `complete${e.completedAt ? ` ${fmtDate(e.completedAt)}` : ""}`
            : e.status === "abandoned"
              ? "pulled back"
              : "of sampled edges (average over the last hour)"}
        </span>
      </div>
      <ShareBar share={e.share} status={e.status} />
    </div>
  );
}

const LOADER_NOTE = {
  identical: "office.js is identical too.",
  "flags-only": "office.js is identical except the security-default flags.",
  different: "office.js differs beyond the security-default flags.",
};

const FileList = ({ files }) =>
  files.map((f, i) => (
    <span key={f}>
      {i > 0 && ", "}
      <span className="mono">{f}</span>
    </span>
  ));

/** The other endpoint: a file in notYetOn.onecdn has the new version on legacy only, and the other way round. */
const OTHER = { legacy: "onecdn", onecdn: "legacy" };

const SHARES_HINT =
  "Shares are averages over all sampled responses; a file listed here hasn't served the new version on the other endpoint in any sample yet.";

/**
 * Whether the endpoints serve the same host files for this build. Only files both serve on it are compared;
 * a file one endpoint still serves on an older build is listed under the endpoint that has the new version.
 */
function EndpointFiles({ r }) {
  if (!r.onecdnCrawled) return null;
  if (!r.endpoints.legacy || !r.endpoints.onecdn) {
    return <p className="note">Seen on {ENDPOINTS[r.endpoints.legacy ? "legacy" : "onecdn"].label} only so far.</p>;
  }
  const late = Object.keys(ENDPOINTS).filter((e) => r.notYetOn?.[e]?.length);
  return (
    <p className={`note ${r.differentFiles.length ? "endpoints-differ" : ""}`}>
      {r.differentFiles.length ? (
        <>
          Host files that differ between endpoints on this build: <FileList files={r.differentFiles} />.
        </>
      ) : late.length ? (
        "Host files both endpoints serve on this build are byte-identical."
      ) : (
        "Host files byte-identical on both endpoints."
      )}
      {late.map((e) => (
        <span key={e} title={SHARES_HINT}>
          {" "}
          New version seen on {ENDPOINTS[OTHER[e]].label} only ({r.notYetOn[e].length}): <FileList files={r.notYetOn[e]} />.
        </span>
      ))}
      {late.length > 0 && <span className="faint"> {SHARES_HINT}</span>}
      {LOADER_NOTE[r.loader] && <span className="faint"> {LOADER_NOTE[r.loader]}</span>}{" "}
      <Link className="faint-link" href={ENDPOINTS_NOTE}>
        What differs between the endpoints
      </Link>
    </p>
  );
}

/** What this page is, from its data: where the build rolls out, since when, and what it does to the API. */
async function Summary({ r }) {
  const { lead, verdict, highlights } = releaseSummary(r);
  const notes = (await listNotesOr([])).filter((n) => r.toBuild && n.builds?.includes(r.toBuild));
  return (
    <div className="release-summary">
      <p>
        {lead} {verdict}
      </p>
      {highlights.length > 0 && (
        <ul>
          {highlights.map((h) => (
            <li key={h} className="mono">
              {h}
            </li>
          ))}
        </ul>
      )}
      <p className="release-links">
        <Link href="/#subscribe">Get email alerts →</Link>
        {notes.map((n) => (
          <Link key={n.slug} href={n.path}>
            Write-up →
          </Link>
        ))}
      </p>
    </div>
  );
}

export async function generateMetadata({ params }) {
  const r = await load(params).catch(() => null);
  if (!r) return { title: "Rollout not found", robots: { index: false } };
  const { canonical, title, description } = describe(r);
  return pageMeta({ path: canonical, title, description, type: "article", image: ownImage(canonical, title) });
}

export default async function RolloutPage({ params }) {
  const r = await load(params);
  if (!r) notFound();
  const share = r.status === "complete" ? 1 : r.share;

  return (
    <article className="release">
      <JsonLd data={jsonLd(r)} />
      <LiveRefresh />
      <Link className="back" href="/#rollouts">
        ← Rollouts
      </Link>
      <div className="release-tags">
        <Severity value={r.severity} />
        <ChannelTag channel={r.channel} />
        <span className={`rstatus rstatus-${r.status}`}>{STATUS_LABEL[r.status]}</span>
      </div>
      <h1 className="release-build">
        <span className="release-build-product">Office.js </span>
        {groupTitle(r)}
      </h1>
      {r.fromBuilds.length > 0 && <p className="note">from {r.fromBuilds.join(", ")}</p>}
      <Summary r={r} />
      {r.canonicalTrack && (
        <p className="note">
          Production got this build with the same API changes:{" "}
          <Link href={pathOf(r.canonicalTrack, r.group)}>Office.js {groupTitle(r)} on production →</Link>
        </p>
      )}
      {r.flags.map((f) => (
        <FlagsNotice key={f.endpoint} flags={f} />
      ))}

      <h2 className="sr-only">Edges on new version</h2>
      {r.onecdnCrawled ? (
        <div className="endpoints">
          <EndpointProgress name="legacy" e={r.endpoints.legacy} />
          <EndpointProgress name="onecdn" e={r.endpoints.onecdn} />
        </div>
      ) : (
        <div className="rollout-progress">
          <div className="rollout-figure">
            <span className="big">{pct(share)}</span>
            <span className="muted">
              {r.status === "complete"
                ? "of sampled edges — rollout complete"
                : "of sampled edges serve the new version (average over the last hour)"}
            </span>
          </div>
          <ShareBar share={share} status={r.status} />
        </div>
      )}
      <EndpointFiles r={r} />

      <dl className="facts">
        <div>
          <dt>First seen</dt>
          <dd>
            <When date={r.firstSeenAt} />
          </dd>
        </div>
        <div>
          <dt>{r.status === "complete" ? "Completed" : "Last seen"}</dt>
          <dd>
            <When date={r.status === "complete" && r.completedAt ? r.completedAt : r.lastSeenAt} />
          </dd>
        </div>
        <div>
          <dt>Files</dt>
          <dd>
            {r.files}
            {Object.keys(ENDPOINTS)
              .filter((e) => r.notYetOn?.[e]?.length)
              .map((e, i) => (
                <span key={e} className="faint" title={SHARES_HINT}>
                  {" "}
                  · {r.notYetOn[e].length} {i === 0 ? "seen " : ""}on {ENDPOINTS[OTHER[e]].label} only
                </span>
              ))}
          </dd>
        </div>
        <div>
          <dt>API changes</dt>
          <dd>
            {r.uniqueApiChanges}
            {r.uniqueApiChanges > 0 && <span className="faint"> in {plural(r.apiChangeFiles, "file")}</span>}
          </dd>
        </div>
        <div>
          <dt>Observed from</dt>
          <dd>{r.region}</dd>
        </div>
      </dl>
      <RolloutView rollout={r} />
    </article>
  );
}
