"use client";

import { useEffect, useMemo, useState } from "react";
import { EMPTY_NOTE, slugify } from "@/lib/noteDraft";
import { fmtDay, renderNote } from "@/lib/noteText";
import { adminCall, errorText, today } from "./Admin";
import { useToast } from "./Toast";

const PROBLEMS = {
  title_missing: "a title",
  description_missing: "a description",
  body_missing: "text",
  date_invalid: "a real date (YYYY-MM-DD)",
  updated_invalid: "a real “updated” date, or none",
  updated_before_date: "an “updated” date not earlier than the date",
  builds_invalid: "build numbers like 16.0.20807.15210",
};
/** Search results cut longer ones; a hint, not a rule (docs/architecture/seo.md). */
const DESCRIPTION_MAX = 160;
const TITLE_MAX = 65;

const splitList = (s) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** The form edits lists as text; the API takes arrays. */
const toForm = (note) => ({ ...EMPTY_NOTE, ...note, keywords: note.keywords.join(", "), builds: note.builds.join(", ") });
const toNote = (form) => ({ ...form, keywords: splitList(form.keywords), builds: splitList(form.builds) });

function Preview({ form }) {
  const { before, subscribe, after } = useMemo(() => renderNote(form.body), [form.body]);
  const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? fmtDay(d) : d);
  return (
    <div className="prose post admin-preview">
      <h1>{form.title || "Untitled"}</h1>
      <p className="muted">
        {day(form.date)}
        {form.updated && form.updated !== form.date && ` · updated ${day(form.updated)}`}
        {form.checked && <span className="faint"> · checked {form.checked}</span>}
      </p>
      <div dangerouslySetInnerHTML={{ __html: before }} />
      {subscribe && (
        <aside className="post-subscribe">
          <p>{subscribe}</p>
          <p className="faint">[subscribe form]</p>
        </aside>
      )}
      {after && <div dangerouslySetInnerHTML={{ __html: after }} />}
    </div>
  );
}

function Field({ label, hint, warn, children }) {
  return (
    <label className="admin-field">
      <span>
        {label}
        {hint && <span className={warn ? "admin-warn" : "faint"}> {hint}</span>}
      </span>
      {children}
    </label>
  );
}

/**
 * One note: fields, Markdown and the preview the site will show. `initial` is a stored note, `start` the
 * text of a new one. Every write sends the revision it started from; the API refuses a stale one.
 */
export default function NoteEditor({ initial, start, onClose }) {
  const toast = useToast();
  const [stored, setStored] = useState(initial ?? null);
  const [form, setForm] = useState(() => toForm(initial?.draft ?? initial?.live ?? start));
  const [slug, setSlug] = useState(initial?.slug ?? "");
  const [clean, setClean] = useState(() => (initial ? JSON.stringify(form) : null));
  const [tab, setTab] = useState("write");
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(form) !== clean;
  const live = Boolean(stored?.live);
  const address = stored?.slug ?? (slug || slugify(form.title));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const accept = (note, sentForm) => {
    setStored(note);
    setClean(JSON.stringify(sentForm));
  };

  async function run(fn) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      const missing = err.problems?.map((p) => PROBLEMS[p] ?? p).join(", ");
      toast(missing ? `Before publishing it needs ${missing}.` : errorText(err), true);
    } finally {
      setBusy(false);
    }
  }

  const write = async () => {
    const note = toNote(form);
    const saved = stored
      ? await adminCall("PUT", `/notes/${stored.slug}`, { rev: stored.rev, note })
      : await adminCall("POST", "/notes", { slug: address, note });
    accept(saved, form);
    return saved;
  };
  const save = () => run(async () => {
    await write();
    toast("Draft saved.");
  });
  const publish = () => {
    const todo = /\bTODO\b/.test(`${form.title} ${form.description} ${form.body}`);
    const ask = `${live ? "Publish these edits" : `Publish at /notes/${address}`}?${todo ? "\n\nThe text still has a TODO." : ""}`;
    if (!window.confirm(ask)) return;
    run(async () => {
      // A new note is stored first, so a problem found on publishing does not lose it.
      const { slug: at, rev } = stored ?? (await write());
      accept(await adminCall("POST", `/notes/${at}/publish`, { rev, note: toNote(form) }), form);
      toast("Published. It is on the site now.");
    });
  };
  const act = (action, question, done) => () => {
    if (!window.confirm(question)) return;
    run(async () => {
      const note = await adminCall("POST", `/notes/${stored.slug}/${action}`, { rev: stored.rev });
      if (action === "delete") {
        toast(done);
        return onClose();
      }
      const next = toForm(note.draft ?? note.live);
      setForm(next);
      accept(note, next);
      toast(done);
    });
  };
  const close = () => {
    if (!dirty || window.confirm("Leave without saving?")) onClose();
  };

  return (
    <div className="admin-editor">
      <div className="admin-bar">
        <button type="button" className="link-button" onClick={close}>
          ← All notes
        </button>
        <span className="faint">
          {live ? (
            <a href={`/notes/${stored.slug}`} target="_blank" rel="noopener">
              on the site
            </a>
          ) : (
            "not published"
          )}
          {live && stored.draft && " · unpublished edits"}
          {dirty && " · not saved"}
        </span>
      </div>

      <div className="admin-tabs" role="tablist">
        {["write", "preview"].map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === "write" ? "Write" : "Preview"}
          </button>
        ))}
      </div>

      {tab === "preview" ? (
        <Preview form={form} />
      ) : (
        <div className="admin-form">
          <Field label="Title">
            <input value={form.title} maxLength={200} onChange={set("title")} />
          </Field>
          <Field label="Address" hint={stored ? "fixed once saved" : "from the title unless you type one"}>
            <input
              className="mono"
              value={stored ? stored.slug : slug}
              placeholder={address || "my-note"}
              maxLength={80}
              disabled={Boolean(stored)}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
            />
          </Field>
          <Field
            label="Description"
            hint={`${form.description.length}/${DESCRIPTION_MAX}`}
            warn={form.description.length > DESCRIPTION_MAX}
          >
            <textarea rows={2} value={form.description} maxLength={400} onChange={set("description")} />
          </Field>
          <Field
            label="Title in search results"
            hint={`optional, ${form.seoTitle.length}/${TITLE_MAX}`}
            warn={form.seoTitle.length > TITLE_MAX}
          >
            <input value={form.seoTitle} maxLength={200} onChange={set("seoTitle")} />
          </Field>
          <div className="admin-pair">
            <Field label="Date">
              <input type="date" value={form.date} onChange={set("date")} />
            </Field>
            <Field label="Updated" hint="optional">
              <input type="date" value={form.updated} onChange={set("updated")} />
            </Field>
            {live && form.updated !== today() && (
              <button type="button" className="link-button" onClick={() => setForm((f) => ({ ...f, updated: today() }))}>
                Updated today
              </button>
            )}
          </div>
          <Field label="Checked" hint="when the facts were verified, e.g. 22 Dec 2026, build 16.0.20807.15210">
            <input value={form.checked} maxLength={200} onChange={set("checked")} />
          </Field>
          <Field label="Builds" hint="comma-separated; their rollout pages link this note">
            <input className="mono" value={form.builds} onChange={set("builds")} />
          </Field>
          <Field label="Keywords" hint="comma-separated">
            <input value={form.keywords} onChange={set("keywords")} />
          </Field>
          <Field label="Text" hint="Markdown; <!-- subscribe: lead text --> places the form">
            <textarea className="mono admin-body" value={form.body} onChange={set("body")} spellCheck />
          </Field>
          <p className="fineprint">Never paste Microsoft&apos;s code: names, metadata and our own words only.</p>
        </div>
      )}

      <div className="admin-actions">
        <button type="button" className="btn" disabled={busy || !address} onClick={publish}>
          {live ? "Publish edits" : "Publish"}
        </button>
        <button type="button" className="admin-secondary" disabled={busy || !dirty || !address} onClick={save}>
          Save draft
        </button>
        {live && stored.draft && (
          <button
            type="button"
            className="link-button"
            disabled={busy}
            onClick={act("discard", "Drop the unpublished edits and go back to the text on the site?", "Edits dropped.")}
          >
            Drop edits
          </button>
        )}
        {live && (
          <button
            type="button"
            className="link-button"
            disabled={busy || dirty}
            onClick={act("unpublish", "Take this note off the site? Links to it will stop working. The text stays as a draft.", "Off the site.")}
          >
            Unpublish
          </button>
        )}
        {stored && !live && (
          <button
            type="button"
            className="link-button"
            disabled={busy}
            onClick={act("delete", "Delete this draft for good?", "Deleted.")}
          >
            Delete
          </button>
        )}
      </div>
    </div>
  );
}
