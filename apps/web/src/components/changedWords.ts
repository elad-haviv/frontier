import { diffLines, diffWordsWithSpace } from "diff";
import type { WordPart } from "./Diff.tsx";

/** One piece of the "Only the changes" view (stage 88). */
export type ChangedBlock =
  /** The heading the next change is under. */
  | { kind: "heading"; text: string }
  /** Unchanged lines left out, where no heading says what they are. */
  | { kind: "gap"; lines: number }
  /** A passage with its changes marked. */
  | { kind: "passage"; parts: WordPart[] }
  /** Only spaces or line breaks differ. */
  | { kind: "spacing" };

/** Past this many edits two passages have too little in common to be worth comparing by word. */
const MAX_EDITS = 3000;
/** Under this share of kept words, the old passage and the new one are shown whole. */
const KEPT_ENOUGH = 0.25;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const body = (s: string) => s.replace(/\n$/, "");

/** One passage against another, word by word, in runs a person can read. */
export function passageChanges(before: string, after: string): WordPart[] {
  const whole: WordPart[] = [
    { kind: "del", text: before },
    { kind: "add", text: after },
  ];
  const found = diffWordsWithSpace(before, after, { maxEditLength: MAX_EDITS });
  if (!found) return whole;
  const kept = found.reduce((n, p) => (p.added || p.removed ? n : n + words(p.value)), 0);
  if (kept < KEPT_ENOUGH * Math.min(words(before), words(after))) return whole;

  const out: WordPart[] = [];
  let del = "";
  let add = "";
  const flush = () => {
    if (del) out.push({ kind: "del", text: del });
    if (add) out.push({ kind: "add", text: add });
    del = add = "";
  };
  found.forEach((p, i) => {
    if (p.removed) del += p.value;
    else if (p.added) add += p.value;
    else {
      // A word or two left standing inside a rewritten stretch goes with it, as one change.
      const next = found.slice(i + 1, i + 3);
      const until = next.findIndex((n) => !n.added && !n.removed);
      const after = until < 0 ? next : next.slice(0, until);
      const inside = (del || add) && after.length > 0;
      const rewritten =
        (del || after.some((n) => n.removed)) && (add || after.some((n) => n.added));
      if (inside && rewritten && words(p.value) <= 2 && !p.value.includes("\n")) {
        del += p.value;
        add += p.value;
      } else {
        flush();
        out.push({ kind: "same", text: p.value });
      }
    }
  });
  flush();
  return out;
}

/**
 * What changed between two texts: only the passages with a change in them, each with its removed
 * and added words, and between them the heading they are under or how much was left out.
 */
export function changedBlocks(before: string, after: string): ChangedBlock[] {
  const out: ChangedBlock[] = [];
  const parts = diffLines(before, after);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    const text = body(p.value);
    if (!p.added && !p.removed) {
      const lines = text.split("\n").filter((l) => l.trim() !== "");
      const heading = lines.findLast((l) => /^#{1,6}\s/.test(l));
      if (heading && i < parts.length - 1)
        out.push({ kind: "heading", text: heading.replace(/^#+\s+/, "") });
      else if (lines.length > 0) out.push({ kind: "gap", lines: lines.length });
      continue;
    }
    const next = parts[i + 1];
    let changes: WordPart[];
    if (p.removed && next?.added) {
      changes = passageChanges(text, body(next.value));
      i++;
    } else changes = [{ kind: p.added ? "add" : "del", text }];
    const seen = changes.some((c) => c.kind !== "same" && c.text.trim() !== "");
    out.push(seen ? { kind: "passage", parts: changes } : { kind: "spacing" });
  }
  return out;
}
