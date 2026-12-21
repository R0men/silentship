"use client";

import { useCallback, useEffect, useState } from "react";
import { fmtDate } from "@/lib/format";
import { draftFromRelease, EMPTY_NOTE } from "@/lib/noteDraft";
import { fmtDay } from "@/lib/noteText";
import NoteEditor from "./NoteEditor";
import { useToast } from "./Toast";

const ERRORS = {
  invalid_code: "That code is wrong or expired. Send a new one.",
  too_many_requests: "Too many attempts. Try again later.",
  signed_out: "Signed out. Sign in at /admin in another tab, then save here: the text is still in this editor.",
  slug_taken: "Another note has this address.",
  invalid_slug: "The address can only have a-z, 0-9 and single dashes.",
  invalid_note: "A field is too long or malformed.",
  conflict: "This note was changed in another window. Copy your text, then reopen the note.",
  too_large: "The server refused a note this long (nginx client_max_body_size for /api/admin/).",
};
export const errorText = (err) => ERRORS[err.code] ?? "Something went wrong. Please try again.";

/** Calls /api/admin; throws an Error with the API's `code` (and `problems`). */
export async function adminCall(method, path, payload) {
  const res = await fetch(`/api/admin${path}`, {
    method,
    cache: "no-store",
    ...(method !== "GET" && { headers: { "content-type": "application/json" }, body: JSON.stringify(payload ?? {}) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = body.error ?? { 413: "too_large", 429: "too_many_requests" }[res.status];
    throw Object.assign(new Error(code), { code, problems: body.problems, status: res.status });
  }
  return body;
}

export const today = () => new Date().toISOString().slice(0, 10);

function OwnerSignIn({ onDone }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      if (sent) {
        await adminCall("POST", "/signin/verify", { email, code });
        onDone();
      } else {
        await adminCall("POST", "/signin", { email });
        setSent(true);
      }
    } catch (err) {
      toast(err.status === 404 ? "The admin page is off: ADMIN_EMAIL is not set on the server." : errorText(err), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="signin admin-signin" onSubmit={onSubmit}>
      <p className="muted">
        {sent ? "If this is the owner's address, a 6-digit code is on its way." : "A code goes to the owner's address."}
      </p>
      <div className="field">
        {sent ? (
          <input
            key="code"
            className="mono signin-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            placeholder="123456"
            aria-label="Code"
          />
        ) : (
          <input
            key="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            aria-label="Email"
            autoComplete="email"
          />
        )}
        <button className="btn" type="submit" disabled={busy}>
          {sent ? "Sign in" : "Email me a code"}
        </button>
      </div>
      {sent && (
        <p className="fineprint">
          <button
            type="button"
            className="link-button"
            onClick={() => {
              setSent(false);
              setCode("");
            }}
          >
            Start over
          </button>{" "}
          · one code a minute
        </p>
      )}
    </form>
  );
}

/** A new note, blank or started from a recent build. */
function NewNote({ onStart }) {
  const toast = useToast();
  const [releases, setReleases] = useState([]);
  const [pick, setPick] = useState("");

  useEffect(() => {
    fetch("/api/rollouts?limit=30")
      .then((res) => (res.ok ? res.json() : { rollouts: [] }))
      .then(({ rollouts }) => setReleases(rollouts))
      .catch(() => {});
  }, []);

  async function start() {
    if (!pick) return onStart({ ...EMPTY_NOTE, date: today() });
    try {
      const res = await fetch(`/api/rollouts/${pick}`);
      if (!res.ok) throw new Error();
      onStart(draftFromRelease(await res.json(), today()));
    } catch {
      toast("Couldn't load that build. Please try again.", true);
    }
  }

  return (
    <div className="admin-new">
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Start from">
        <option value="">Blank note</option>
        {releases.map((r) => (
          <option key={`${r.channel}/${r.group}`} value={`${r.channel}/${encodeURIComponent(r.group)}`}>
            {r.toBuild ?? r.group} · {r.channel} · {r.uniqueApiChanges ?? 0} API changes
          </option>
        ))}
      </select>
      <button type="button" className="btn" onClick={start}>
        New note
      </button>
    </div>
  );
}

/**
 * The owner's page. Three states: signed out, the list, one note in the editor. The session is an HttpOnly
 * cookie, so whether we are signed in is what the API says, not something stored here.
 */
export default function Admin() {
  const toast = useToast();
  const [notes, setNotes] = useState(null);
  const [status, setStatus] = useState("loading");
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      setNotes((await adminCall("GET", "/notes")).notes);
      setStatus("ready");
    } catch (err) {
      setStatus(err.status === 401 || err.status === 404 ? "signin" : "error");
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (status === "loading") return <p className="muted">Loading…</p>;
  if (status === "error") {
    return (
      <p className="muted">
        The server did not answer.{" "}
        <button type="button" className="link-button" onClick={load}>
          Try again
        </button>
      </p>
    );
  }
  if (status === "signin") return <OwnerSignIn onDone={load} />;

  if (open) {
    return (
      <NoteEditor
        key={open.key}
        initial={open.note}
        start={open.start}
        onClose={() => {
          setOpen(null);
          void load();
        }}
      />
    );
  }

  const openNote = async (slug) => {
    try {
      setOpen({ key: slug, note: await adminCall("GET", `/notes/${slug}`) });
    } catch (err) {
      if (err.status === 401) setStatus("signin");
      toast(errorText(err), true);
    }
  };
  const signOut = async () => {
    await adminCall("POST", "/signout").catch(() => {});
    setNotes(null);
    setStatus("signin");
  };

  return (
    <>
      <NewNote onStart={(start) => setOpen({ key: `new-${Date.now()}`, start })} />
      <ul className="admin-list">
        {notes.map((n) => (
          <li key={n.slug}>
            <button type="button" className="admin-row" onClick={() => openNote(n.slug)}>
              <span className="admin-row-title">{n.title}</span>
              <span className="faint">
                {n.published ? `on the site${n.date ? ` · ${fmtDay(n.date)}` : ""}` : "draft"}
                {n.published && n.hasDraft && <b className="admin-pending"> · unpublished edits</b>} · saved{" "}
                {fmtDate(n.savedAt)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!notes.length && <p className="muted">No notes yet.</p>}
      <p className="fineprint">
        <button type="button" className="link-button" onClick={signOut}>
          Sign out
        </button>
      </p>
    </>
  );
}
