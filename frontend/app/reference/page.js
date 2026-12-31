import Link from "next/link";
import { cache } from "react";
import JsonLd from "@/components/JsonLd";
import HubFilter from "@/components/HubFilter";
import { ChannelTag, Severity } from "@/components/ui";
import { apiGetOr } from "@/lib/api";
import { statusLabel, typeHref } from "@/lib/apiType";
import { fmtDate, KIND_LABEL, latestChangeText, plural, shortBuild } from "@/lib/format";
import { breadcrumbs, collectionPage } from "@/lib/jsonLd";
import { pageMeta } from "@/lib/site";

// New types appear after every rollout with API changes; never prerender at build time.
export const dynamic = "force-dynamic";

const TITLE = "Office.js API changelog: changes in each CDN build";
const SUMMARY = "Every Office.js API added, removed or renamed on Microsoft's CDN, per build.";

/** One backend call per request, shared by the metadata and the page. */
const load = cache(() => apiGetOr("/api/types", { types: [], latest: null }));

/** The newest change that matters comes first, so the snippet updates itself with every such build. */
// The summary goes when both would not fit in a search result (160 characters).
const describe = (latest) => {
  if (!latest) return SUMMARY;
  const text = latestChangeText(latest);
  return text.length + 1 + SUMMARY.length <= 160 ? `${text} ${SUMMARY}` : `${text} Every Office.js API change on the CDN, per build.`;
};

export async function generateMetadata() {
  const { latest } = await load();
  return pageMeta({ path: "/reference", title: TITLE, description: describe(latest) });
}

const DAY = 24 * 60 * 60 * 1000;
/** A type whose first change we saw this recently is marked "new". */
const NEW_FOR = 7 * DAY;
/** Builds shown open; older ones fold into one <details>. */
const OPEN_BUILDS = 4;

const SEV_RANK = { low: 0, medium: 1, high: 2 };
/** A row of a build is documented when one of its changes in that build touched a documented API. */
const documented = (row) => row.build.documented;
/** A type for the A–Z index and the filter count: documented in any build. */
const everDocumented = (t) => t.builds.some((b) => b.documented);

/**
 * Applications in the order of the filter. A type's `app` comes from the API (backend/src/analysis/apps.js,
 * the same rule as the subscriber's "Applications" setting): host namespaces, Outlook's `Office.Mailbox*`,
 * `Office.context.mailbox` and item types (`Office.MessageRead`, …), and "Common" for the rest of Office,
 * OfficeExtension and OfficeCore.
 */
const APP_ORDER = ["Excel", "Word", "PowerPoint", "Outlook", "OneNote", "Visio", "Common"];
const APP_LABEL = { Common: "Common API" };
const HOSTS = APP_ORDER.slice(0, -1);
/** Added to the "nothing yet" text of an application whose API is compared for less time than its files. */
const TRACKED_SINCE = { Outlook: " Outlook's own API is compared since 13 December 2026." };
/** Before the API sent `app`: the namespace decides. */
const appOf = (t) => t.app ?? (HOSTS.includes(t.namespace) ? t.namespace : "Common");

/** What a build header shows for a set of its rows: documented and undocumented counts, top documented severity. */
function stats(rows) {
  const shown = rows.filter(documented);
  return {
    documented: shown.length,
    internal: rows.length - shown.length,
    severity: shown.reduce((m, r) => (SEV_RANK[r.build.severity] > SEV_RANK[m] ? r.build.severity : m), "low"),
  };
}

/**
 * The hub by build, newest first: what each Office.js build changed, type by type. A visitor comes for what
 * is current, so the builds lead and the A–Z index of every type comes last.
 */
function byBuild(types, now) {
  const builds = new Map();
  for (const t of types) {
    const firstEver = t.builds.at(-1)?.firstSeenAt;
    const isNew = firstEver && now - new Date(firstEver).getTime() < NEW_FOR;
    for (const b of t.builds) {
      let e = builds.get(b.group);
      if (!e) {
        e = { group: b.group, firstSeenAt: b.firstSeenAt, channels: new Set(), rows: [] };
        builds.set(b.group, e);
      }
      if (b.firstSeenAt < e.firstSeenAt) e.firstSeenAt = b.firstSeenAt;
      for (const c of b.channels) e.channels.add(c);
      e.rows.push({ ...t, app: appOf(t), build: b, isNew: isNew && b === t.builds.at(-1) });
    }
  }
  return [...builds.values()]
    .map((e) => {
      const rows = e.rows.sort(
        (a, b) =>
          SEV_RANK[b.build.severity] - SEV_RANK[a.build.severity] ||
          Number(documented(b)) - Number(documented(a)) ||
          a.type.localeCompare(b.type),
      );
      const apps = APP_ORDER.filter((a) => rows.some((r) => r.app === a));
      return {
        ...e,
        rows,
        apps,
        // The header for every application filter; the hub shows the one chosen (`data-for`).
        views: [["all", stats(rows)], ...apps.map((a) => [a, stats(rows.filter((r) => r.app === a))])],
        // Prefer the production page: both tracks share one build number and the same API changes.
        href: `/rollouts/${e.channels.has("prod") ? "prod" : "beta"}/${encodeURIComponent(e.group)}`,
      };
    })
    .sort((a, b) => new Date(b.firstSeenAt) - new Date(a.firstSeenAt));
}

function BuildSection({ b }) {
  return (
    <section className="hub-build" data-apps={b.apps.join(" ")}>
      <div className="hub-build-head">
        <h2>
          <Link className="mono" href={b.href}>
            {shortBuild(b.group)}
          </Link>
        </h2>
        <span className="faint">{fmtDate(b.firstSeenAt)}</span>
        {b.views.map(([app, v]) => (
          <span className="hub-view" data-for={app} key={app}>
            {v.documented > 0 && <Severity value={v.severity} />}
            <span className="hub-build-count muted">
              {v.documented ? plural(v.documented, "documented type") : "no documented types"}
              {v.internal > 0 && <span className="hub-internal-count"> · {v.internal} undocumented</span>}
            </span>
          </span>
        ))}
      </div>
      <div className="table type-hub">
        {b.rows.map((t) => (
          <div className={`tr${documented(t) ? "" : " hub-undocumented"}`} key={t.type} data-app={t.app}>
            <div>
              <Link className="path" href={typeHref(t.type)}>
                {t.type}
              </Link>
              {t.isNew && <span className="hub-new">new</span>}
              <div className="detail">
                {documented(t) ? (
                  <span className={`api-status api-${t.docs.status}`}>{statusLabel(t.docs)}</span>
                ) : (
                  <span className="api-status api-undocumented">Undocumented</span>
                )}{" "}
                ·{" "}
                {t.build.kinds.map((k) => (KIND_LABEL[k] ?? k).toLowerCase()).join(", ")}
              </div>
            </div>
            <div className="hub-channels">
              {t.build.channels.map((c) => (
                <ChannelTag key={c} channel={c} />
              ))}
            </div>
            <div>
              <Severity value={t.build.severity} />
            </div>
          </div>
        ))}
        {b.views
          .filter(([, v]) => v.documented === 0)
          .map(([app]) => (
            <div className="hub-only-internal faint" data-for={app} key={app}>
              Only undocumented APIs changed in this build.
            </div>
          ))}
      </div>
    </section>
  );
}

export default async function ReferenceHub() {
  const { types, latest } = await load();
  const now = Date.now();
  const builds = byBuild(types, now);
  const byNamespace = new Map();
  for (const t of [...types].sort((a, b) => a.type.localeCompare(b.type))) {
    if (!byNamespace.has(t.namespace)) byNamespace.set(t.namespace, []);
    byNamespace.get(t.namespace).push(t);
  }
  const namespaces = [...byNamespace.keys()].sort();
  const open = builds.slice(0, OPEN_BUILDS);
  const older = builds.slice(OPEN_BUILDS);
  const olderApps = APP_ORDER.filter((a) => older.some((b) => b.apps.includes(a)));
  const counts = (list) => ({ all: list.length, documented: list.filter(everDocumented).length });
  // Every application is in the filter, also one without changes: a missing name would read as "not tracked".
  const apps = APP_ORDER.map((a) => [a, APP_LABEL[a] ?? a, counts(types.filter((t) => appOf(t) === a))]);
  const changed = apps.filter(([, , c]) => c.all).map(([a]) => a);

  return (
    <article className="release">
      <JsonLd
        data={[
          collectionPage({
            path: "/reference",
            name: TITLE,
            description: describe(latest),
            items: types.map((t) => [t.type, typeHref(t.type)]),
          }),
          breadcrumbs([["Office.js API changelog", "/reference"]]),
        ]}
      />
      <h1 className="type-title">Office.js API changelog</h1>
      <p className="type-lede">
        What each Office.js build on the Microsoft CDN changed in the public API, newest build first. Undocumented
        changes are internals that add-ins should not rely on, but they often show what Microsoft is building next.
      </p>

      {builds.length ? (
        <HubFilter apps={apps} counts={counts(types)}>
          {apps
            .filter(([a]) => !changed.includes(a))
            .map(([a, label]) => (
              <div className="empty" data-for={a} key={a}>
                <b>No {label} API changes recorded yet.</b> The {label} files are checked every 10 minutes like the
                others; a change appears here once its rollout is confirmed.{TRACKED_SINCE[a]}
              </div>
            ))}
          {open.map((b) => (
            <BuildSection b={b} key={b.group} />
          ))}
          {older.length > 0 && (
            <details className="hub-older" data-apps={olderApps.join(" ")}>
              <summary>
                {[["all", older], ...olderApps.map((a) => [a, older.filter((b) => b.apps.includes(a))])].map(
                  ([app, list]) => (
                    <span data-for={app} key={app}>
                      Older builds ({list.length}): {list.map((b) => shortBuild(b.group)).join(", ")}
                    </span>
                  ),
                )}
              </summary>
              {older.map((b) => (
                <BuildSection b={b} key={b.group} />
              ))}
            </details>
          )}

          <section className="type-section hub-index" data-apps={changed.join(" ")}>
            <h2>Every changed type, A–Z</h2>
            {namespaces.map((ns) => (
              <div
                className={`hub-index-ns${byNamespace.get(ns).some(everDocumented) ? "" : " hub-undocumented"}`}
                key={ns}
                data-apps={[...new Set(byNamespace.get(ns).map(appOf))].join(" ")}
              >
                <h3>{ns}</h3>
                <ul>
                  {byNamespace.get(ns).map((t) => (
                    <li key={t.type} className={everDocumented(t) ? "" : "hub-undocumented"} data-app={appOf(t)}>
                      <Link className="mono" href={typeHref(t.type)}>
                        {t.type.slice(ns.length + 1)}
                      </Link>{" "}
                      <span className={`sev-dot sev-${t.severity}`} title={`${t.severity} severity`} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </HubFilter>
      ) : (
        <div className="empty">
          <b>No API changes recorded yet.</b> Types appear here once a rollout that changes the public API is
          confirmed on the CDN.
        </div>
      )}
    </article>
  );
}
