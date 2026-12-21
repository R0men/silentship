import Admin from "@/components/Admin";
import { pageMeta } from "@/lib/site";

export const metadata = {
  ...pageMeta({ path: "/admin", title: "Admin", description: "Notes for silentship's owner." }),
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/** The owner's page: write, preview and publish notes. Static; everything comes from /api/admin after sign-in. */
export default function AdminPage() {
  return (
    <article className="admin">
      <h1>Notes admin</h1>
      <Admin />
    </article>
  );
}
