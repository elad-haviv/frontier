/**
 * Where an entry came from, for Question me (stage 80). Only dated facts, never "an AI wrote
 * this": a session log among the appendices that lists the file as new or updated, a version saved
 * through an AI app ("… · via Claude"), the person's own last version, and the import that hides
 * whatever happened before it.
 */
import type { OriginFact } from "@frontier/schema";
import { isInAppendix, stem } from "@frontier/vault";
import type { Identity, Version } from "../git/gateway.js";
import type { VaultIndex } from "../index/build.js";

/** An entry a session log lists, by the path it has now. */
export interface LogEntry {
  log: string;
  title: string;
  at: string | null;
  path: string;
  how: "new" | "updated";
}

/** Appendix notes that are the record of an AI session, by where they are kept or what they are called. */
const AI_LOG =
  /(^|[/\s_-])(ai|sessions?|conversations?|chats?|claude|chatgpt|gpt|gemini)([/\s_.-]|$)/i;
/** "`Folder/Entry.md` (New)", as the logs list what a session made or changed. */
const LISTED = /`([^`\n]+?\.md)`\s*\(([A-Za-z ]{2,20})\)/g;
const DATE = /(\d{4}-\d{2}-\d{2})/;
/** A version an AI app wrote says so at the end of its line (stage 62). */
export const VIA = / · via (.{1,40})$/;
const IMPORT = /^Import\b/;

/** Every entry the library's AI session logs list. A file since moved is found by its name. */
export function sessionLogs(index: VaultIndex): LogEntry[] {
  const byStem = new Map<string, string[]>();
  for (const n of index.allNotes()) {
    if (isInAppendix(n.path)) continue;
    const key = stem(n.path).toLowerCase();
    byStem.set(key, [...(byStem.get(key) ?? []), n.path]);
  }
  const out: LogEntry[] = [];
  for (const note of index.allNotes()) {
    if (!isInAppendix(note.path) || !AI_LOG.test(note.path)) continue;
    const heading = note.headings[0]?.text ?? stem(note.path);
    const at = DATE.exec(note.path)?.[1] ?? DATE.exec(heading)?.[1] ?? null;
    const title =
      heading
        .replace(/^session log:?\s*/i, "")
        .replace(/^\d{4}-\d{2}-\d{2}\s*[-–:]?\s*/, "")
        .trim() || stem(note.path);
    const seen = new Set<string>();
    for (const m of note.text.matchAll(LISTED)) {
      const how = /new|creat|add/i.test(m[2]!)
        ? "new"
        : /updat|edit|modif|chang|rewr|revis|expan/i.test(m[2]!)
          ? "updated"
          : null;
      if (!how) continue;
      const listed = m[1]!.trim();
      const named = byStem.get(stem(listed).toLowerCase()) ?? [];
      const path = index.note(listed) ? listed : named.length === 1 ? named[0]! : null;
      if (!path || seen.has(path)) continue;
      seen.add(path);
      out.push({ log: note.path, title, at, path, how });
    }
  }
  return out;
}

/**
 * The facts for one entry, from its saved versions (newest first, renames followed) and the
 * session logs. `mine` says whether a version is by the person asked.
 */
export async function originOf(
  path: string,
  versions: readonly Version[],
  logs: readonly LogEntry[],
  mine: (author: Identity) => Promise<boolean>,
): Promise<OriginFact[]> {
  const facts: OriginFact[] = [];
  for (const l of logs) {
    if (l.path === path) {
      facts.push({ kind: "log", how: l.how, at: l.at, title: l.title, path: l.log });
    }
  }
  const via = versions.filter((v) => VIA.test(v.message));
  if (via[0]) {
    facts.push({
      kind: "via",
      app: VIA.exec(via[0].message)![1]!.trim(),
      at: via[0].at,
      times: via.length,
    });
  }
  for (const v of versions) {
    if (VIA.test(v.message) || IMPORT.test(v.message)) continue;
    if (await mine(v.author)) {
      facts.push({ kind: "yours", at: v.at });
      break;
    }
  }
  const first = versions.at(-1);
  if (first && IMPORT.test(first.message)) facts.push({ kind: "import", at: first.at });
  return facts.length ? facts : [{ kind: "unknown" }];
}

const day = (at: string | null): number => (at ? Date.parse(at) || 0 : 0);

/**
 * How much an entry's origin is worth a question, 0 to 3, by the auditor's rule: made by an AI
 * session and not saved by the person since is 3; changed in one, or through an AI app, and not
 * saved by the person since is 2; known only from the import is 1; the person's own since is 0.
 */
export function originRisk(facts: readonly OriginFact[]): number {
  const yours = Math.max(0, ...facts.map((f) => (f.kind === "yours" ? day(f.at) : 0)));
  let risk = 0;
  for (const f of facts) {
    // A log's day has no hour: a version of the same day counts as after it.
    if (f.kind === "log" && day(f.at) + 86_400_000 > yours) {
      risk = Math.max(risk, f.how === "new" ? 3 : 2);
    }
    if (f.kind === "via" && day(f.at) > yours) risk = Math.max(risk, 2);
    if (f.kind === "import" && yours === 0) risk = Math.max(risk, 1);
  }
  return risk;
}

/** How much leans on an entry, 0 to 2, by how many entries link to it. */
export const linkWeight = (links: number): number => (links >= 6 ? 2 : links >= 2 ? 1 : 0);
