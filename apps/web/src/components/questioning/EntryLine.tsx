import type { EntryMarksResponse } from "@frontier/schema";
import { useEffect, useState } from "react";
import { api, questionEntryUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { projectKey } from "../../projectStorage.ts";
import { entryLine } from "./words.ts";
import "./EntryLine.css";

const NAME = "frontier.questionMarks";
/** How many entries' lines this device remembers. */
const KEEP = 300;

type Remembered = Record<string, EntryMarksResponse>;

function remembered(): Remembered {
  try {
    return JSON.parse(window.localStorage.getItem(projectKey(NAME)) ?? "{}") as Remembered;
  } catch {
    return {};
  }
}

/** Remembers an entry's line on this device, or forgets it when there is nothing to show. */
function remember(path: string, marks: EntryMarksResponse): void {
  try {
    const all = remembered();
    delete all[path];
    if (marks.marks.length > 0 || marks.open.length > 0) all[path] = marks;
    const kept = Object.entries(all).slice(-KEEP);
    if (kept.length === 0) window.localStorage.removeItem(projectKey(NAME));
    else window.localStorage.setItem(projectKey(NAME), JSON.stringify(Object.fromEntries(kept)));
  } catch {
    /* storage is full or blocked: the line is asked for each time */
  }
}

/**
 * The quiet line on an entry's page (stage 80): what the person found true of its lines when they
 * were questioned, and, for writers, what the entry keeps open on purpose. It is the person's own:
 * nobody else sees their marks. Nothing is drawn for an entry never asked about.
 *
 * The line is remembered on the device, so on a later visit it is there with the page and the
 * text below does not move when the server answers.
 */
export function EntryQuestionLine({ path, version }: { path: string; version: string }) {
  const [got, setGot] = useState<{ path: string; marks: EntryMarksResponse } | null>(() => {
    const marks = remembered()[path];
    return marks ? { path, marks } : null;
  });
  useEffect(() => {
    let live = true;
    const before = remembered()[path];
    setGot(before ? { path, marks: before } : null);
    // Asked again when the text changes: a mark holds only while its line is still there.
    api.entryMarks(path).then(
      (marks) => {
        remember(path, marks);
        if (live) setGot({ path, marks });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [path, version]);
  if (!got || got.path !== path) return null;
  const line = entryLine(got.marks.marks, got.marks.asked);
  if (!line && got.marks.open.length === 0) return null;
  return (
    <p className="qm-entry-line" data-testid="question-line">
      {line && (
        <span>
          <Link to={questionEntryUrl(path)}>Question me</Link>: {line}
        </span>
      )}
      {got.marks.open.map((o) => (
        <span key={o} className="qm-open">
          Open on purpose: {o}
        </span>
      ))}
    </p>
  );
}
