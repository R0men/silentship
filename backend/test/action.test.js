import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isOut, keyPrefix, newestMatch, parseInputs, relevance, summary } from "../../action/check.mjs";

const release = (o) => ({
  track: "prod",
  build: "16.0.9.1",
  fromBuilds: ["16.0.8.1"],
  filesRemoved: false,
  loaderFlagsChanged: false,
  status: "complete",
  severity: "medium",
  share: 1,
  url: "https://example.test/rollouts/prod/16.0.9.1",
  ...o,
});
const change = (path_, app, severity) => ({ path: path_, app, severity, kind: "bodyChanged" });
const inputs = (env = {}) => parseInputs(env);

/** An API with these releases (newest first) and changes per build; records what was asked. */
function api(releases, changes = {}) {
  const asked = [];
  const load = async (p) => {
    asked.push(p);
    if (p.startsWith("/releases?")) return { releases };
    return { changes: changes[p.split("/").pop()] ?? [] };
  };
  return { load, asked };
}

describe("action inputs", () => {
  it("has defaults and normalizes apps", () => {
    expect(inputs()).toEqual({
      track: "prod",
      minShare: 90,
      minSeverity: "low",
      apps: [],
      apiUrl: "https://silentship.dev/api/v1",
    });
    expect(inputs({ INPUT_APPS: "word, excel,Excel" }).apps).toEqual(["Excel", "Word"]);
    expect(inputs({ INPUT_MIN_SHARE: "0" }).minShare).toBe(0);
  });

  it("refuses a typo instead of matching nothing forever", () => {
    expect(() => inputs({ INPUT_TRACK: "production" })).toThrow(/track/);
    expect(() => inputs({ INPUT_APPS: "Exel" })).toThrow(/Exel/);
    expect(() => inputs({ INPUT_MIN_SEVERITY: "critical" })).toThrow(/min-severity/);
    expect(() => inputs({ INPUT_MIN_SHARE: "lots" })).toThrow(/min-share/);
  });

  it("keeps a separate memory per track and filter", () => {
    const keys = [{}, { INPUT_TRACK: "beta" }, { INPUT_APPS: "Excel" }, { INPUT_MIN_SEVERITY: "high" }].map((e) => keyPrefix(inputs(e)));
    expect(new Set(keys).size).toBe(4);
    expect(keyPrefix(inputs({ INPUT_APPS: "Word,Excel" }))).toBe(keyPrefix(inputs({ INPUT_APPS: "excel, word" })));
  });
});

describe("which build the action reports", () => {
  it("waits for the share, and never reports a build that was pulled back", () => {
    expect(isOut(release({ status: "rolling", share: 0.5 }), 90)).toBe(false);
    expect(isOut(release({ status: "rolling", share: 0.9 }), 90)).toBe(true);
    expect(isOut(release({ status: "complete", share: 0.97 }), 100)).toBe(true);
    expect(isOut(release({ status: "pulledBack", share: 1 }), 0)).toBe(false);
  });

  it("takes the newest build that is far enough along", async () => {
    const { load } = api([release({ build: "16.0.10.1", status: "rolling", share: 0.2 }), release(), release({ build: "16.0.8.1" })]);
    expect((await newestMatch(inputs(), load)).release.build).toBe("16.0.9.1");
  });

  it("reports a build without API changes unless asked for an app or a severity", async () => {
    const quiet = [release({ severity: "low" })];
    expect(await newestMatch(inputs(), api(quiet).load)).toMatchObject({ severity: "low", changes: [] });
    expect(await newestMatch(inputs({ INPUT_APPS: "Excel" }), api(quiet).load)).toBeNull();
    const severe = api(quiet);
    expect(await newestMatch(inputs({ INPUT_MIN_SEVERITY: "medium" }), severe.load)).toBeNull();
    expect(severe.asked).toHaveLength(1); // the list was enough
  });

  it("judges a build by the chosen apps only", () => {
    const changes = [change("Excel.Range.a", "Excel", "low"), change("Word.Body.b", "Word", "high")];
    const r = release({ severity: "high" });
    expect(relevance(r, changes, inputs({ INPUT_APPS: "Excel" }))).toEqual({ severity: "low", changes: [changes[0]] });
    expect(relevance(r, changes, inputs({ INPUT_APPS: "Excel", INPUT_MIN_SEVERITY: "medium" }))).toBeNull();
    expect(relevance(r, changes, inputs({ INPUT_APPS: "Outlook" }))).toBeNull();
  });

  it("lets a removed file or new loader defaults through every app filter", () => {
    const only = inputs({ INPUT_APPS: "Outlook", INPUT_MIN_SEVERITY: "high" });
    expect(relevance(release({ severity: "high", filesRemoved: true }), [], only)).toMatchObject({ severity: "high" });
    expect(relevance(release({ severity: "high", loaderFlagsChanged: true }), [], only)).toMatchObject({ severity: "high" });
  });

  it("summarizes the most severe changes first", () => {
    const changes = [change("Excel.A", "Excel", "low"), change("Excel.B", "Excel", "high"), change("Excel.C", "Excel", "low")];
    const text = summary({ release: release(), severity: "high", changes }, 2);
    expect(text.indexOf("Excel.B")).toBeLessThan(text.indexOf("Excel.A"));
    expect(text).toContain("…and 1 more.");
    expect(text).toContain("every sampled CDN edge");
  });
});

describe("decide.sh", () => {
  const script = fileURLToPath(new URL("../../action/decide.sh", import.meta.url));
  const run = (env) => {
    const dir = mkdtempSync(path.join(tmpdir(), "silentship-action-")).replaceAll("\\", "/");
    const file = (name, text = "") => (writeFileSync(`${dir}/${name}`, text), `${dir}/${name}`);
    file("silentship-summary.md", "SUMMARY\n");
    const GITHUB_OUTPUT = file("out");
    const GITHUB_STEP_SUMMARY = file("summary");
    // Script on stdin: the same on Linux and with any bash on Windows, which read paths differently.
    execFileSync("bash", ["-s"], {
      input: readFileSync(script, "utf8").replaceAll("\r\n", "\n"),
      env: { ...process.env, PREFIX: "p-", MATCHED: "", RUN_ON_FIRST: "false", RUNNER_TEMP: dir, SEEN_DIR: `${dir}/seen`, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, ...env },
    });
    return { out: readFileSync(GITHUB_OUTPUT, "utf8"), summary: readFileSync(GITHUB_STEP_SUMMARY, "utf8") };
  };

  it("remembers the first build without reporting it, unless told to", () => {
    expect(run({ BUILD: "2" })).toEqual({ out: "changed=false\nremember=true\n", summary: "" });
    expect(run({ BUILD: "2", RUN_ON_FIRST: "true" })).toEqual({ out: "changed=true\nremember=true\n", summary: "SUMMARY\n" });
  });

  it("reports a build once", () => {
    expect(run({ BUILD: "2", MATCHED: "p-1" })).toEqual({ out: "changed=true\nremember=true\n", summary: "SUMMARY\n" });
    expect(run({ BUILD: "2", MATCHED: "p-2" }).out).toBe("changed=false\nremember=false\n");
  });

  it("says nothing changed when there is no build to look at", () => {
    expect(run({ BUILD: "" }).out).toBe("changed=false\nremember=false\n");
  });
});
