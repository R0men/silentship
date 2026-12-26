import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import { ACTION_REF, WORKFLOW } from "@/lib/actionExample";
import { breadcrumbs } from "@/lib/jsonLd";
import { pageMeta, SITE } from "@/lib/site";

const TITLE = "GitHub Action: test your add-in on every Office.js release";
const DESCRIPTION =
  "Run your Office add-in's tests when a new Office.js build reaches Microsoft's CDN. A free GitHub Action, no token or account needed.";

export const metadata = pageMeta({ path: "/github-action", title: TITLE, description: DESCRIPTION });

function Table({ head, rows }) {
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={name}>
            <td>
              <code>{name}</code>
            </td>
            {cells.map((c, i) => (
              <td key={i}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Documentation of action/action.yml. Static; keep the tables in step with its inputs and outputs. */
export default function GithubAction() {
  return (
    <article className="prose post">
      <JsonLd data={breadcrumbs([["GitHub Action", "/github-action"]])} />
      <Link className="back" href="/">
        ← Home
      </Link>
      <h1>Test your add-in on every Office.js release</h1>
      <p className="muted">
        Office.js changes behind a fixed URL, so your tests can fail without a commit of yours. This action asks
        silentship, on your schedule, whether a new build is out, and starts your tests when one is.
      </p>

      <h2>Set it up</h2>
      <p>
        Save this as <code>.github/workflows/office-js.yml</code> on your default branch and replace the last step with
        your own test command:
      </p>
      <pre tabIndex={0}>
        <code>{WORKFLOW}</code>
      </pre>
      <p>
        The first run only remembers the current build. After that <code>changed</code> is <code>true</code> once per
        new build, and the run&apos;s summary lists the API changes. To try the whole chain now, set{" "}
        <code>run-on-first: true</code> under <code>with:</code> and start the workflow by hand.
      </p>

      <h2>Inputs</h2>
      <p>All optional.</p>
      <Table
        head={["Input", "Default", "Meaning"]}
        rows={[
          ["track", "prod", "prod, or beta for an early warning."],
          [
            "min-share",
            "90",
            "Wait until this percentage of sampled CDN edges serves the build. Your tests load Office.js from an edge too: with a low value they may still get the previous build.",
          ],
          ["min-severity", "low", "low (every build), medium or high: the most severe API change a build must have."],
          [
            "apps",
            "empty",
            "Only builds that change these APIs, e.g. Excel, Outlook. Also Word, PowerPoint, OneNote, Visio and Common (the shared Office API). A removed host file or new loader defaults always count.",
          ],
          ["run-on-first", "false", "Report the current build on the very first run as well."],
        ]}
      />

      <h2>Outputs</h2>
      <Table
        head={["Output", "Meaning"]}
        rows={[
          ["changed", "true when there is a build this workflow has not reported yet."],
          ["build", "The newest matching build, e.g. 16.0.20807.15210; empty when there is none."],
          ["previous-builds", "The builds it replaces."],
          ["severity", "low, medium or high."],
          ["api-changes", "Number of public API changes."],
          ["share", "Percentage of sampled edges serving the build."],
          ["url", "The release page with every change."],
        ]}
      />

      <h2>Good to know</h2>
      <ul>
        <li>
          <b>Your code and credentials stay with you.</b> The action sends a few anonymous <code>GET</code> requests to
          the <Link href="/developers">public API</Link>. Tests run in your own workflow.
        </li>
        <li>
          <b>What it cannot trigger on:</b> changes inside native Office (Outlook, Excel on Windows and Mac) that do not
          touch the JavaScript on the CDN.
        </li>
        <li>
          <b>Your tests must load Office.js from the CDN.</b> Tests that only use a mock will not notice a new build.
        </li>
        <li>
          <b>Minutes.</b> GitHub bills each started minute in private repositories; an hourly check is about 720 minutes a
          month. Every six hours is about 120. Public repositories run for free.
        </li>
        <li>
          <b>GitHub pauses schedules</b> in public repositories after 60 days without repository activity.
        </li>
        <li>
          <b>If silentship is down,</b> the step leaves a warning and stays green. The next run asks again.
        </li>
        <li>
          <b>Pinning.</b> Replace <code>@main</code> in <code>{ACTION_REF}</code> with a commit SHA if your policy asks for
          it. The <a href={`${SITE.repo}/tree/main/action`}>source</a> is three short files.
        </li>
      </ul>

      <h2>Without GitHub</h2>
      <p>
        <Link href="/#subscribe">Email alerts</Link>, the <a href="/rss.xml">RSS feed</a> and the{" "}
        <Link href="/developers">JSON API</Link> carry the same releases.
      </p>
    </article>
  );
}
