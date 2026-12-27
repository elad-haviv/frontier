/**
 * Stage 81c: a script read as shots. The script stays what it is, a text: a line in square
 * brackets says what is seen or heard, and the prose after it is the narration.
 *
 *   **[Visual Idea: Slow pan over the fields.]**
 *   **[Audio: Strings and wind chimes.]**
 *   **[Narrator (deep, unhurried):]**
 *   High above the plateaus…
 *
 * Each "Visual" line starts a shot. Nothing is stored beside the text, so the table can never
 * disagree with the page.
 */

export interface Shot {
  n: number;
  /** The heading the shot stands under, when the script has parts. */
  heading: string;
  visual: string;
  /** What is heard; empty when the sound of the shot before goes on. */
  audio: string;
  /** How the narrator speaks, from "[Narrator (…)]". */
  voice: string;
  narration: string;
  words: number;
  /** Where the shot begins in the text. */
  from: number;
  /** How long its narration takes at the pace given, and when it starts. */
  seconds: number;
  start: number;
  /** About how many pictures it needs so none is held longer than `HOLD` seconds. */
  pictures: number;
}

/** The longest one picture holds before a video drags, in seconds. */
export const HOLD = 8;
export const PACE = 150;
export const PACE_KEY = "frontier.studio.pace";

const MARK =
  /\*{0,2}\[\s*(visual(?:\s+idea)?|audio|sound|music|narrator|narration)\b\s*(?:\(([^)\]]*)\))?\s*:?\s*([^\]]*)\]\*{0,2}/gi;

/** Prose as it is spoken: no marks of emphasis, links as their names, white space made single. */
export function spoken(text: string): string {
  return text
    .replace(/!\[\[[^\]]*\]\]/g, "")
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]#]*)(#[^\]]*)?\]\]/g, (_m, target: string) => target.split("/").pop()!)
    .replace(/(\*\*|__|~~|==|`)/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const wordsOf = (text: string): number => (text.match(/[^\s—–-]+/g) ?? []).length;

/** Whether a text is written as a script: it has at least one bracketed line. */
export const isScript = (text: string): boolean => {
  MARK.lastIndex = 0;
  return MARK.test(text);
};

export function shotsOf(text: string, pace = PACE): Shot[] {
  const shots: Shot[] = [];
  let heading = "";
  const open = (from: number): Shot => {
    const shot: Shot = {
      n: shots.length + 1,
      heading,
      visual: "",
      audio: "",
      voice: "",
      narration: "",
      words: 0,
      from,
      seconds: 0,
      start: 0,
      pictures: 0,
    };
    shots.push(shot);
    return shot;
  };
  let now: Shot | null = null;
  /** Prose between two bracketed lines: headings name the part, the rest is narration. */
  const prose = (chunk: string, from: number) => {
    const kept: string[] = [];
    for (const line of chunk.split("\n")) {
      const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
      if (h) {
        // The script's own title names no part.
        if (!/^\s{0,3}#\s/.test(line)) {
          heading = spoken(h[1]!);
          if (now && now.narration === "" && kept.join("").trim() === "") now.heading = heading;
        }
        continue;
      }
      kept.push(line);
    }
    const said = spoken(kept.join("\n"));
    if (said === "") return;
    now ??= open(from);
    now.narration = now.narration ? `${now.narration}\n\n${said}` : said;
  };

  let last = 0;
  MARK.lastIndex = 0;
  for (let m = MARK.exec(text); m; m = MARK.exec(text)) {
    prose(text.slice(last, m.index), last);
    last = m.index + m[0].length;
    const kind = m[1]!.toLowerCase();
    const note = spoken(`${m[2] ?? ""} ${m[3] ?? ""}`)
      .replace(/:$/, "")
      .trim();
    if (kind.startsWith("visual")) {
      now = open(m.index);
      now.heading = heading;
      now.visual = note;
    } else if (kind.startsWith("narrat")) {
      now ??= open(m.index);
      if (note) now.voice = note;
    } else {
      now ??= open(m.index);
      now.audio = now.audio ? `${now.audio} ${note}` : note;
    }
  }
  prose(text.slice(last), last);

  let start = 0;
  for (const s of shots) {
    s.words = wordsOf(s.narration);
    s.seconds = Math.round((s.words / Math.max(60, pace)) * 60);
    s.start = start;
    start += s.seconds;
    s.pictures = Math.max(1, Math.ceil(s.seconds / HOLD));
  }
  return shots;
}

/** 186 → "3:06". */
export const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

/** The narration alone, as a voice reads it: the parts' headings are left out. */
export const narrationOf = (shots: Shot[]): string =>
  shots
    .map((s) => s.narration)
    .filter(Boolean)
    .join("\n\n");
