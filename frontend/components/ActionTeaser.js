import Link from "next/link";
import { WORKFLOW } from "@/lib/actionExample";
import Section from "./Section";

const FACTS = [
  ["No token, no account", "The action reads the public API and remembers the last build in your workflow's cache."],
  ["Your tests, your CI", "It only says when to run. Code and credentials never leave your repository."],
  ["Only what matters to you", "Filter by application, severity and how far the build has rolled out."],
];

/** The GitHub Action on the home page; the full documentation is /github-action. */
export default function ActionTeaser() {
  return (
    <Section
      id="action"
      title="Let a new build run your tests"
      rail={
        <>
          <p>One workflow file in your add-in&apos;s repository. When a new Office.js build is out, your tests start.</p>
          <Link className="lede-link" href="/github-action">
            Set up the GitHub Action →
          </Link>
        </>
      }
    >
      <div className="thirds">
        <pre className="code" tabIndex={0} aria-label="Example workflow">
          <code>{WORKFLOW}</code>
        </pre>
        <ul className="points">
          {FACTS.map(([title, text]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}
