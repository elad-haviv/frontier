import { describe, expect, it } from "vitest";
import type { AiWorkEvent } from "@frontier/schema";
import { began, HOLD, lineOf, paced, type Work, worked, wordsOf } from "./aiWork.ts";

const start = began("missing", "Harbor", 0);
const after = (w: Work, ...events: [number, AiWorkEvent][]) =>
  events.reduce((x, [at, e]) => worked(x, e, at), w);
const says = (w: Work, now: number) => {
  const line = lineOf(w, now);
  return [line.step, wordsOf(line)];
};
const READ: AiWorkEvent = { type: "read", entries: ["Harbor", "Mira", "Salt Road"], of: 3 };

describe("what the AI is said to be doing", () => {
  it("counts the entries it reads, and says when there are more", () => {
    expect(says(start, 9000)).toEqual([0, "Looking up what Harbor is linked with"]);
    expect(says(after(start, [0, READ]), 10)).toEqual([0, "Reading Harbor and 2 linked entries"]);
    const many = after(start, [0, { ...READ, of: 12 } as AiWorkEvent]);
    expect(says(many, 10)[1]).toBe("Reading Harbor and 2 of its 11 linked entries");
    const alone = after(start, [0, { type: "read", entries: ["Harbor"], of: 1 }]);
    expect(says(alone, 10)[1]).toBe("Reading Harbor, which is linked with nothing yet");
  });

  it("names the entries a thought is about, then turns through what it was asked", () => {
    const w = after(start, [0, READ], [1000, { type: "thinking", about: ["Mira"] }]);
    expect(says(w, 1000)[0]).toBe(0);
    expect(says(w, 3000)).toEqual([1, "Thinking about Mira"]);
    expect(says(w, 8000)).toEqual([1, "Pondering all 3 entries"]);
    expect(says(w, 12000)).toEqual([1, "Looking for names that have no entry"]);
    const two = after(w, [2000, { type: "thinking", about: ["Mira", "Salt Road"] }]);
    expect(says(two, 3000)[1]).toBe("Connecting Mira and Salt Road");
    expect(two.seen).toEqual(["Mira", "Salt Road"]);
    const three = after(w, [2000, { type: "thinking", about: ["Mira", "Salt Road", "Harbor"] }]);
    expect(says(three, 3000)[1]).toBe("Connecting Mira, Salt Road and 1 more");
  });

  it("goes on without the model's thinking, naming no entry", () => {
    const w = after(start, [0, READ]);
    expect(says(w, 3000)).toEqual([1, "Pondering all 3 entries"]);
    expect(says(w, 7000)).toEqual([1, "Looking for names that have no entry"]);
    expect(says(w, 3000 + 4 * 4000)).toEqual([1, "Pondering all 3 entries"]);
  });

  it("tells what is found, what exists already, and the questions", () => {
    let w = after(start, [0, READ], [10, { type: "found", name: "Tide Bell", exists: false }]);
    expect(says(w, 20)).toEqual([2, "Tide Bell has no entry yet"]);
    w = after(w, [30, { type: "found", name: "Library", exists: true }]);
    expect(says(w, 40)).toEqual([2, "Library exists already, left out"]);
    expect(says(w, 9000)).toEqual([2, "Looking for more"]);
    w = after(w, [50, { type: "question", count: 0 }]);
    expect(says(w, 60)).toEqual([3, "Asking what the entry leaves open"]);
    w = after(w, [70, { type: "question", count: 1 }]);
    expect(says(w, 80)).toEqual([3, "1 question so far, 2 at most"]);
    // Sent again: what was found does not count.
    expect(after(w, [90, READ]).found).toEqual([]);
  });

  it("follows a draft", () => {
    const draft = began("draft", "Tide Bell", 0);
    expect(says(after(draft, [0, { type: "read", entries: ["Mira"], of: 1 }]), 1)[1]).toBe(
      "Reading 1 entry that may go with Tide Bell",
    );
    const w = after(draft, [0, { type: "writing", paragraph: 2 }]);
    expect(says(w, 1)).toEqual([2, "Writing Tide Bell, paragraph 2"]);
    expect(says(after(w, [2, { type: "checking" }]), 3)[0]).toBe(3);
  });

  it("keeps each line long enough to read", () => {
    const first = { line: lineOf(start, 0), at: 0 };
    const count = lineOf(after(start, [0, READ]), 10);
    expect(paced(first, count, 10)).toEqual({ line: count, at: 10 });
    const next = lineOf(after(start, [0, READ], [1, { type: "thinking", about: ["Mira"] }]), 3000);
    expect(paced(first, next, HOLD - 1)).toBe(first);
    expect(paced(first, next, HOLD)).toEqual({ line: next, at: HOLD });
    expect(paced(first, first.line, HOLD * 3)).toBe(first);
  });
});
