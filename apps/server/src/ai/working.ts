/**
 * Reads an AI answer while it is still being written (stage 85), to tell the author what is going
 * on: which given entries the model's thinking names, and what of the answer's JSON is there so
 * far. Nothing here decides the answer; that is made from the whole text once it is in.
 */
import type { AiWorkEvent } from "@frontier/schema";
import type { CompleteInput } from "./provider.js";

export type OnWork = (event: AiWorkEvent) => void;

/** A name as it is compared: "The Great Library" and "Great Library" are one entry's name. */
export const sameName = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/^(?:the|an?)\s+(?=\S)/, "");

/** A whole JSON string. A quote inside one is escaped, so this never starts in the middle. */
const STRING = String.raw`"(?:[^"\\]|\\.)*"`;

const unquoted = (json: string): string => {
  try {
    return JSON.parse(json) as string;
  } catch {
    return "";
  }
};

/** The strings written so far for a key, such as each proposal's "name". Whole ones only. */
export function valuesOf(json: string, key: string): string[] {
  return [...json.matchAll(new RegExp(`"${key}"\\s*:\\s*(${STRING})`, "gs"))].map((m) =>
    unquoted(m[1]!),
  );
}

/** The strings written so far in a list of strings, or null when the list has not begun. */
export function listOf(
  json: string,
  key: string,
): { items: string[]; begun: number; closed: boolean } | null {
  const start = new RegExp(`"${key}"\\s*:\\s*\\[`).exec(json);
  if (!start) return null;
  const item = new RegExp(`\\s*,?\\s*(${STRING})`, "ys");
  item.lastIndex = start.index + start[0].length;
  const items: string[] = [];
  let end = item.lastIndex;
  for (let m = item.exec(json); m; m = item.exec(json)) {
    items.push(unquoted(m[1]!));
    end = item.lastIndex;
  }
  const rest = json.slice(end);
  return {
    items,
    /** With the one being written now, if one is. */
    begun: items.length + (/^\s*,?\s*"/.test(rest) ? 1 : 0),
    closed: /^\s*\]/.test(rest),
  };
}

/** Finds the given entries named in a text, in the order they come. */
export function namesIn(titles: readonly string[]): (text: string) => string[] {
  const byName = new Map<string, string>();
  for (const title of titles) {
    const bare = title.replace(/^(?:The|An?)\s+(?=\S)/, "");
    if (bare !== "") byName.set(bare, title);
  }
  if (byName.size === 0) return () => [];
  // The longest first, so "Salt Road Keeper" is not read as "Salt Road".
  const names = [...byName.keys()]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return (text) => [...new Set([...text.matchAll(re)].map((m) => byName.get(m[0])!))];
}

/** How much of the newest thinking is looked through for names. */
const TAIL = 600;

/**
 * Listens to a streamed answer: tells `read` first and again if the call is sent again, then what
 * the thinking is about, and hands the answer's JSON so far to `written` as it grows.
 */
export function listen(
  o: { entries: string[]; of: number },
  tell: OnWork,
  /** Made anew for each time the call is sent. */
  written: () => (json: string) => void,
): NonNullable<CompleteInput<unknown>["onStream"]> {
  const named = namesIn(o.entries);
  let thought = "";
  let json = "";
  let about: string | null = null;
  let look = written();
  const start = () => {
    thought = "";
    json = "";
    about = null;
    look = written();
    tell({ type: "read", entries: o.entries, of: o.of });
  };
  start();
  return (piece) => {
    if (piece.again) return start();
    if (piece.reasoning) {
      thought = (thought + piece.reasoning).slice(-TAIL);
      // The newest sentence that names an entry: what it is on now.
      const now =
        thought
          .split(/(?<=[.!?])\s+|\n+/)
          .reverse()
          .map(named)
          .find((names) => names.length > 0) ?? [];
      const key = now.join("\n");
      if (about === null || (key !== "" && key !== about)) {
        about = key;
        tell({ type: "thinking", about: now });
      }
    }
    if (piece.content) {
      json += piece.content;
      look(json);
    }
  };
}
