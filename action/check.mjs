/**
 * The question behind the action: what is the newest Office.js build that matches the inputs? Reads the public
 * silentship API (no token) and writes step outputs plus a job summary for decide.sh. Whether the build is new
 * to this workflow is decided there, from the cache.
 *
 * No dependencies: runs on the Node.js of any GitHub-hosted runner.
 */
import { createHash } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SEVERITIES = ["low", "medium", "high"];
const APPS = ["Excel", "Word", "PowerPoint", "Outlook", "OneNote", "Visio", "Common"];
/** What a build number may look like; it ends up in a cache key and in the caller's workflow. */
const BUILD_RE = /^[\w.-]{1,80}$/;

/** Validated inputs. A typo throws: a filter that silently matches nothing would look like "no changes". */
export function parseInputs(env) {
  const track = (env.INPUT_TRACK || "prod").trim();
  if (!["prod", "beta"].includes(track)) throw new Error(`track must be prod or beta, not "${track}"`);
  const minShare = Number(env.INPUT_MIN_SHARE || "90");
  if (!(minShare >= 0 && minShare <= 100)) throw new Error(`min-share must be 0-100, not "${env.INPUT_MIN_SHARE}"`);
  const minSeverity = (env.INPUT_MIN_SEVERITY || "low").trim().toLowerCase();
  if (!SEVERITIES.includes(minSeverity)) throw new Error(`min-severity must be low, medium or high, not "${minSeverity}"`);
  const apps = (env.INPUT_APPS || "")
    .split(",")
    .map((a) => a.trim())
    .filter(Boolean)
    .map((a) => {
      const known = APPS.find((k) => k.toLowerCase() === a.toLowerCase());
      if (!known) throw new Error(`Unknown app "${a}"; use ${APPS.join(", ")}`);
      return known;
    });
  const apiUrl = (env.INPUT_API_URL || "https://silentship.dev/api/v1").trim().replace(/\/+$/, "");
  return { track, minShare, minSeverity, apps: [...new Set(apps)].sort(), apiUrl };
}

const rank = (severity) => SEVERITIES.indexOf(severity);

/** Far enough along to test: complete, or served by enough edges. A build Microsoft pulled back never is. */
export function isOut(release, minShare) {
  if (release.status === "complete") return true;
  return release.status === "rolling" && release.share * 100 >= minShare;
}

/**
 * What the build means for these inputs, or null when it does not match. With `apps`, severity and count are
 * those of the matching changes. A removed file or new loader security defaults reach every app.
 */
export function relevance(release, changes, { apps, minSeverity }) {
  const matching = apps.length ? changes.filter((c) => apps.includes(c.app)) : changes;
  const forEveryApp = release.filesRemoved || release.loaderFlagsChanged;
  if (apps.length && !matching.length && !forEveryApp) return null;
  const severity =
    !apps.length || forEveryApp
      ? release.severity
      : matching.reduce((max, c) => (rank(c.severity) > rank(max) ? c.severity : max), "low");
  return rank(severity) >= rank(minSeverity) ? { severity, changes: matching } : null;
}

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    let reason;
    try {
      const res = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "silentship-action" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return await res.json();
      reason = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) throw Object.assign(new Error(reason), { final: true });
    } catch (err) {
      if (err.final) throw err;
      reason ??= err.message;
    }
    if (attempt === 3) throw new Error(reason);
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
}

/** The newest build that matches, as { release, severity, changes }, or null. `load` fetches an API path. */
export async function newestMatch(inputs, load) {
  const { releases } = await load(`/releases?track=${inputs.track}&limit=20`);
  for (const release of releases) {
    if (!BUILD_RE.test(release.build) || !isOut(release, inputs.minShare)) continue;
    // Without an app filter the list already says enough to skip a build; only a match needs its changes.
    if (!inputs.apps.length && rank(release.severity) < rank(inputs.minSeverity)) continue;
    const detail = await load(`/releases/${inputs.track}/${release.build}`);
    const match = relevance(release, detail.changes ?? [], inputs);
    if (match) return { release, ...match };
  }
  return null;
}

const KIND = {
  added: "added",
  removed: "removed",
  renamed: "renamed",
  arityChanged: "signature changed",
  kindChanged: "shape changed",
  enumChanged: "enum values changed",
  bodyChanged: "implementation changed",
};

export function summary({ release, severity, changes }, limit = 20) {
  const share = release.status === "complete" ? "every sampled CDN edge" : `${Math.round(release.share * 100)}% of sampled CDN edges`;
  const sorted = [...changes].sort((a, b) => rank(b.severity) - rank(a.severity));
  const lines = [
    `### Office.js ${release.build} (${release.track === "beta" ? "beta" : "production"})`,
    "",
    `Served by ${share}. Severity: **${severity}**. [All changes](${release.url})`,
    "",
  ];
  if (!sorted.length) lines.push("No public API changes.");
  else {
    lines.push("| API | Change | Severity |", "|---|---|---|");
    for (const c of sorted.slice(0, limit)) lines.push(`| \`${c.path}\` | ${KIND[c.kind] ?? c.kind} | ${c.severity} |`);
    if (sorted.length > limit) lines.push("", `…and ${sorted.length - limit} more.`);
  }
  return `${lines.join("\n")}\n`;
}

/** Other inputs are another question, with a memory of its own. */
export function keyPrefix({ track, minShare, minSeverity, apps }) {
  const hash = createHash("sha256").update(JSON.stringify([minShare, minSeverity, apps])).digest("hex").slice(0, 8);
  return `silentship-${track}-${hash}-`;
}

async function main() {
  const inputs = parseInputs(process.env);
  let match;
  try {
    match = await newestMatch(inputs, (p) => get(inputs.apiUrl + p));
  } catch (err) {
    // Our outage must not turn a customer's scheduled workflow red; the next run asks again.
    console.log(`::warning title=silentship::The silentship API did not answer (${err.message}). Checked nothing.`);
    return;
  }
  if (!match) {
    console.log("No build matches these inputs yet.");
    return;
  }
  const { release, severity, changes } = match;
  const outputs = {
    build: release.build,
    "previous-builds": release.fromBuilds.join(","),
    severity,
    "api-changes": changes.length,
    share: release.status === "complete" ? 100 : Math.round(release.share * 100),
    url: release.url,
    "key-prefix": keyPrefix(inputs),
  };
  // One line per output: a line break in an API value must not be able to add another output.
  const line = ([name, value]) => `${name}=${String(value).replace(/[\r\n]+/g, " ")}\n`;
  appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(line).join(""));
  writeFileSync(path.join(process.env.RUNNER_TEMP, "silentship-summary.md"), summary(match));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.log(`::error title=silentship::${err.message}`);
    process.exitCode = 1;
  });
}
