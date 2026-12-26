import Section from "./Section";

const STEPS = [
  [
    "Sample the CDN",
    "Every 10 minutes each Office.js file is requested 8 times, on new connections. Edge servers hold different versions at the same time, so a new build shows up while it is still spreading.",
  ],
  [
    "Compare the API",
    "Each new version runs in an isolated process that lists its public API. The diff shows removed members, new parameters and changed enum values.",
  ],
  [
    "Tell you",
    "By email, narrowed to the applications and APIs your add-in uses. Or by RSS, JSON, and a GitHub Action that starts your own tests.",
  ],
];

/** What the site does, for someone who has never seen it. */
export default function HowItWorks() {
  return (
    <Section
      id="how"
      title="The URL never changes. The code behind it does."
      rail={
        <p>
          Microsoft ships Office.js from a fixed address, with no version to pin and no changelog. See whether it changed
          the day your add-in broke.
        </p>
      }
    >
      <ol className="thirds">
        {STEPS.map(([title, text]) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
