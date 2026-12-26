/**
 * The words of Question me (stage 80). They are kept in one place because they carry its promise:
 * nothing here grades the author. An entry's origin is told as dated facts, never as "an AI wrote
 * this"; a tap says what the author found true, never "correct" or "wrong".
 */
import type {
  AskedQuestion,
  Mark,
  OriginFact,
  QuestionSource,
  SessionNotes,
  Tap,
} from "@frontier/schema";
import { RUNG_NAMES } from "@frontier/schema";

/**
 * A line as the entry's page shows it: the marks of Markdown the reader never sees are dropped
 * (a link is its shown words), and the words themselves are left as they are.
 */
export const shownLine = (quote: string): string =>
  quote
    .replace(/!?\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/!?\[\[([^\]#]*)(#[^\]]*)?\]\]/g, (_, t: string) => t.split("/").pop() ?? t)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?u>/gi, "")
    .replace(/[*_`~]/g, "");

/** "26 Dec", with the year when it is not this one. */
export function day(at: string | null, now = new Date()): string {
  if (!at) return "";
  // A bare date is a day, wherever the reader is.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(at) ? `${at}T12:00:00` : at);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** One origin fact as a sentence. */
export function factLine(f: OriginFact, now = new Date()): string {
  switch (f.kind) {
    case "log":
      return `Listed as ${f.how === "new" ? "New" : "Updated"} in an AI session log${
        f.at ? `, ${day(f.at, now)}` : ""
      } (“${f.title}”).`;
    case "via":
      return f.times > 1
        ? `Saved through ${f.app} ${f.times} times, last on ${day(f.at, now)}.`
        : `Saved through ${f.app}, ${day(f.at, now)}.`;
    case "yours":
      return `Your last version: ${day(f.at, now)}.`;
    case "import":
      return `Came with the import of ${day(f.at, now)}. What happened to it before is not known.`;
    case "unknown":
      return "Where it came from is not known.";
  }
}

/** What each tap is called on a question; two lines are called by their entries. */
export function tapName(tap: Tap, q: Pick<AskedQuestion, "sources">): string {
  const [first, second] = q.sources;
  // Two lines of one entry, or of two entries of one name, are told apart by their order.
  const [a, b] = first && second && first.title === second.title ? [] : [first, second];
  switch (tap) {
    case "had":
      return "I had it";
    case "forgot":
      return "Forgot it";
    case "notMine":
      return "Not mine yet";
    case "mineRight":
      return "Mine is right";
    case "first":
      return `${a?.title ?? "The first line"} is right`;
    case "second":
      return `${b?.title ?? "The second line"} is right`;
    case "both":
      return "Both hold";
    case "later":
      return "Decide later";
    case "ruled":
      return "That’s my ruling";
    case "stands":
      return "It stands";
    case "changed":
      return "I’ve changed my mind";
    case "shut":
      return "I know, and I’m keeping it shut";
    case "openToo":
      return "It’s open for me too, on purpose";
    case "unnoticed":
      return "I hadn’t noticed it was open";
    case "open":
      return "Open on purpose";
    case "bad":
      return "Bad question";
  }
}

/** What follows from a tap, said once it is made. */
export function thenLine(tap: Tap): string {
  switch (tap) {
    case "had":
      return "Marked as yours.";
    case "forgot":
      return "Goes to Reread. It will be asked again, in other words, another day.";
    case "notMine":
      return "Goes to Review. You decide there: keep, rewrite or cut.";
    case "mineRight":
      return "Goes to Rewrite: the entry can take your words.";
    case "first":
    case "second":
      return "Your ruling is kept. The other line goes to Rewrite.";
    case "both":
      return "Your ruling is kept, in your words.";
    case "later":
      return "Goes to Decide.";
    case "ruled":
      return "Your ruling is kept, in your words. No entry says it yet.";
    case "stands":
      return "Your ruling stands.";
    case "changed":
      return "Your ruling is replaced by what you say now.";
    case "shut":
    case "openToo":
    case "open":
      return "Kept open on purpose. It will not be asked again, and the AI will leave it shut.";
    case "unnoticed":
      return "Goes to Decide.";
    case "bad":
      return "Dropped. It will not be asked again.";
  }
}

export const MARK_NAMES: Record<Mark, string> = {
  mine: "Yours",
  foggy: "Forgot",
  notMine: "Not yours yet",
  rewrite: "To rewrite",
  decide: "To decide",
};

/** Where an entry's line is: "Yagon › War". */
export const whereOf = (x: QuestionSource): string =>
  x.heading && x.heading !== x.title ? `${x.title} › ${x.heading}` : x.title;

/** The one sentence on where the footing gave. Never a score. */
export function leadOf(n: SessionNotes): string {
  if (n.answered === 0) return "Nothing was answered this time.";
  if (n.gave === null) {
    return n.firm
      ? `Firm all the way up to “${RUNG_NAMES[n.firm]}”.`
      : "Nothing gave way in what was asked.";
  }
  return n.firm
    ? `Firm up to “${RUNG_NAMES[n.firm]}”. The footing gave at “${RUNG_NAMES[n.gave]}”.`
    : `The footing gave at “${RUNG_NAMES[n.gave]}”.`;
}

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the taps came to, as plain counts. */
export function countLine(n: SessionNotes): string {
  const c = n.counts;
  return [
    some(n.answered, "answer"),
    c.had ? `${c.had} yours` : "",
    c.forgot ? `${c.forgot} forgotten` : "",
    c.notMine ? `${c.notMine} not yours yet` : "",
    c.rewrite ? `${c.rewrite} to rewrite` : "",
    c.decide ? `${c.decide} to decide` : "",
    c.rulings ? some(c.rulings, "ruling") : "",
    c.open ? `${c.open} open on purpose` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The quiet line on an entry's page: "1 yours · 1 not yours yet · asked 26 Dec". */
export function entryLine(marks: { mark: Mark }[], asked: string | null, now = new Date()): string {
  const count = (m: Mark) => marks.filter((x) => x.mark === m).length;
  const parts = [
    count("mine") ? `${count("mine")} yours` : "",
    count("foggy") ? `${count("foggy")} forgotten` : "",
    count("notMine") ? `${count("notMine")} not yours yet` : "",
    count("rewrite") ? `${count("rewrite")} to rewrite` : "",
    count("decide") ? `${count("decide")} to decide` : "",
  ].filter(Boolean);
  if (parts.length === 0) return "";
  return [...parts, asked ? `asked ${day(asked, now)}` : ""].filter(Boolean).join(" · ");
}
