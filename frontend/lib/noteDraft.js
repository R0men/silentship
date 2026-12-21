import { channelLabel, fmtDate, KIND_LABEL, pct, plural, shortBuild } from "./format.js";

/** Rows a draft's table starts with; a bigger build is linked instead. */
const MAX_ROWS = 60;

export const EMPTY_NOTE = {
  title: "",
  seoTitle: "",
  description: "",
  keywords: [],
  date: "",
  updated: "",
  checked: "",
  builds: [],
  body: "",
};

/** "Excel ribbon: what's new" → "excel-ribbon-whats-new" */
export const slugify = (title) =>
  title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/['’\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");

const cell = (s) => String(s).replace(/\|/g, "\\|");

function changeRows(r) {
  const seen = new Map();
  for (const c of r.apiChanges ?? []) {
    const key = `${c.path} ${c.from ?? ""} ${c.kind}`;
    if (!seen.has(key)) seen.set(key, c);
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return [...seen.values()].sort((a, b) => rank[a.severity] - rank[b.severity] || a.path.localeCompare(b.path));
}

function progress(e) {
  if (!e) return "not seen";
  if (e.status === "complete") return e.completedAt ? fmtDate(e.completedAt) : "complete";
  if (e.status === "abandoned") return "pulled back";
  if (e.status === "stable") return "served it from the start";
  return `rolling out, ${pct(e.share)}`;
}

/**
 * A draft from a release (/api/rollouts/:track/:group): the facts filled in from the data, TODO where the
 * owner explains. `today` is YYYY-MM-DD.
 */
export function draftFromRelease(r, today) {
  const build = r.toBuild ?? r.group;
  const short = shortBuild(build);
  const track = channelLabel(r.channel).toLowerCase();
  const rows = changeRows(r);
  const page = `/rollouts/${r.channel}/${encodeURIComponent(r.group)}`;
  const changes = rows.length
    ? [
        "| Change | API | Status | Severity |",
        "|---|---|---|---|",
        ...rows
          .slice(0, MAX_ROWS)
          .map(
            (c) =>
              `| ${KIND_LABEL[c.kind] ?? c.kind} | \`${cell(c.from ? `${c.from} → ${c.path}` : c.path)}\` | ${cell(c.apiStatus ?? "")} | ${c.severity} |`,
          ),
        ...(rows.length > MAX_ROWS ? ["", `And ${rows.length - MAX_ROWS} more on the [rollout page](${page}).`] : []),
      ].join("\n")
    : "No public API changes.";
  return {
    ...EMPTY_NOTE,
    title: `Office.js ${short}: TODO`,
    description: `Office.js ${short} on ${track}: TODO`,
    keywords: [`Office.js ${short}`, "Office add-ins", "Office.js changelog"],
    date: today,
    checked: `${fmtDate(`${today}T00:00:00Z`).split(",")[0]}, build ${build}`,
    builds: r.toBuild ? [r.toBuild] : [],
    body: `Office.js **${build}** was first seen on ${track} on ${fmtDate(r.firstSeenAt)}, in ${plural(r.files, "file")}. TODO: the short answer.

## What changed

TODO

## Every API change

${changes}

## How the rollout went

| | ${channelLabel(r.channel)} |
|---|---|
| First seen | ${fmtDate(r.firstSeenAt)} |
| Complete on appsforoffice | ${progress(r.endpoints?.legacy)} |
| Complete on OneCDN | ${progress(r.endpoints?.onecdn)} |

Full data: [${track} rollout](${page}).

<!-- subscribe: Get an email when Office.js changes an API your add-in uses. -->
`,
  };
}
