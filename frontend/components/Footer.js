import Link from "next/link";
import { SITE } from "@/lib/site";
import SectionLink from "./SectionLink";
import Wave from "./Wave";

/** Every page ends here: the only light surface of the site, with the halftone wave as its upper edge. */
export default function Footer() {
  return (
    <footer className="footer">
      <Wave />
      <div className="footer-body">
        <div className="footer-inner">
          <div className="footer-nav grid">
            <div className="footer-lead">
              <p>Know when Office.js changes.</p>
              <SectionLink id="subscribe" className="btn btn-dark">
                Get email alerts
              </SectionLink>
            </div>
            <nav aria-label="Changelog">
              <p>Changelog</p>
              <SectionLink id="rollouts">Rollouts</SectionLink>
              <Link href="/reference">API changes</Link>
              <Link href="/notes">Notes</Link>
              <a href="/rss.xml">RSS</a>
            </nav>
            <nav aria-label="Developers">
              <p>Developers</p>
              <Link href="/github-action">GitHub Action</Link>
              <Link href="/developers">JSON API</Link>
              <a href={SITE.repo} rel="noopener">
                Source code
              </a>
            </nav>
            <nav aria-label="silentship">
              <p>silentship</p>
              <a href={`mailto:${SITE.contactEmail}`} title={SITE.contactEmail}>
                Contact
              </a>
              <a href={SITE.support} rel="noopener">
                Support on Ko-fi
              </a>
              {/* noindex page: no link equity from every page of the site. */}
              <Link href="/privacy" rel="nofollow">
                Privacy
              </Link>
            </nav>
          </div>
          <p className="footer-legal">
            Watches the JavaScript layer served from <span className="mono">appsforoffice.microsoft.com</span> and{" "}
            <span className="mono">officeapis.public.onecdn.static.microsoft</span>. Breakages inside native hosts
            (Outlook, Excel win32, …) are not visible here. Not affiliated with Microsoft. Metadata and API-surface diffs
            only — no Microsoft code.
          </p>
        </div>
      </div>
    </footer>
  );
}
