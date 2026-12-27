// Starts the built server on the sample vault, in a data folder that is emptied first.
import { Buffer } from "node:buffer";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import process from "node:process";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// A second server for the mail specs (stage 32) keeps its own folder, so the two never share a vault.
const dataDir = join(here, "..", "..", "..", process.env.E2E_DATA ?? ".e2e-data");
rmSync(dataDir, { recursive: true, force: true });

Object.assign(process.env, {
  FRONTIER_SAMPLE_VAULT: "1",
  DATA_DIR: dataDir,
  // Links in emails are made from this address. The mail server answers on 127.0.0.1, not
  // localhost, so its cookies are never the main server's: cookies ignore the port.
  PUBLIC_URL: process.env.E2E_ORIGIN ?? `http://localhost:${process.env.PORT}`,
  SESSION_KEY: Buffer.alloc(32, 9).toString("base64"),
  FRONTIER_INITIAL_PASSWORD: "browser-test-password",
  FRONTIER_INITIAL_EMAIL: "owner@example.com",
  FRONTIER_INITIAL_NAME: "Olive Owner",
  ICON_FOLDER: "99 Appendices/Icons",
  // The image dialog's web address is tried against the picture server below, on loopback.
  IMAGE_FETCH_ALLOW_LOOPBACK: "1",
  // The tests log in and change the password many times from one address.
  LOGIN_ATTEMPTS: "100",
});

// Mail is off, as on a server with no relay, unless E2E_MAIL=1 (stage 32): then the messages are
// kept in memory and the specs read them at GET /api/test/mail (DELETE clears them). That route
// exists only with this transport, which the server refuses in production.
if (process.env.E2E_MAIL === "1") process.env.MAIL_TEST_TRANSPORT = "memory";

// A stand-in for a site on the web with one picture, at the server's port plus 100, so the
// browser tests know where it is.
const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
// Not 127.0.0.1: where localhost resolves there (the CI machines), PUBLIC_URL makes it this
// server's own address, which the image route refuses. Linux answers on all of 127/8.
const PICTURE_HOST = "127.0.0.2";
const slow = { started: 0, stopped: 0 };
const pictures = createServer((req, res) => {
  if (req.url === "/ai-slow") {
    // How many slow writing-help calls the AI stand-in below began, and how many were stopped.
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(slow));
  } else if (req.url?.split("?")[0].endsWith(".png")) {
    res.writeHead(200, { "content-type": "image/png" });
    res.end(PICTURE);
  } else {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) =>
  pictures.listen(Number(process.env.PORT) + 100, PICTURE_HOST, resolve),
);

// For a lore question it answers from the first entry it was given, quoting that entry's first
// line of text; a question with "unknown" in it is not in the lore. Asked for an addition, it
// adds a line to that entry.
function firstLine(user) {
  const first = /=== Entry: (.*)\n(?:Title: .*\n\n)?([\s\S]*?)\n=== End/.exec(user);
  const path = first?.[1] ?? "";
  const line = (first?.[2] ?? "")
    .split("\n")
    .find((l) => l.trim() !== "" && !l.startsWith("#") && l.split(/\s+/).length >= 4);
  return { path, line };
}

// One discovery for each place asked about: "Test Hollow", then "Test Hollow 2" and so on, an
// inn at the first place.
function discovery(user) {
  const { path, line } = firstLine(user);
  const places = Math.max(1, (user.match(/^=== Place \d+:/gm) ?? []).length);
  return {
    places: Array.from({ length: places }, (_, i) => ({
      place: i + 1,
      candidates: [
        {
          kind: "settlement",
          role: i === 0 ? "inn" : "camp",
          name: `Test Hollow${i ? ` ${i + 1}` : ""}`,
          description: "A small place the test found.",
          basis: line ? [{ path, quote: line }] : [],
          conflicts: "",
        },
      ],
    })),
  };
}

// Names and descriptions for features to fill in or place: as many as asked, each with the first
// look offered, if any.
function generated(user) {
  const asked = /What to propose: (one feature|(\d) features)/.exec(user);
  const count = asked?.[2] ? Number(asked[2]) : 1;
  const look = /Looks to choose from:\n- (.*?): /.exec(user)?.[1] ?? "";
  return {
    items: Array.from({ length: count }, (_, i) => ({
      name: `Test Watchtower${i ? ` ${i + 1}` : ""}`,
      description: "A watchtower the test made up.",
      choice: look,
      basis: [],
    })),
  };
}

// "What's missing here?": two entries the text implies, one in the entry's own folder, and two
// open questions, all named for the entry looked at.
function whatsMissing(user) {
  const title = /^Look at this entry: (.*)$/m.exec(user)?.[1] ?? "";
  const path = /=== Entry: (.*)\n/.exec(user)?.[1] ?? "";
  return {
    proposals: [
      {
        name: `${title} Keeper`,
        reason: `${title} implies someone who tends it.`,
        folder: path.split("/").slice(0, -1).join("/"),
      },
      { name: `${title} Festival`, reason: `${title} is surely kept in some way.`, folder: "" },
    ],
    questions: [`What is ${title} like at night?`, `Who first settled ${title}?`],
  };
}

function character(user) {
  const { path, line } = firstLine(user);
  return {
    lines: [
      { text: line ?? "Hm.", sources: [path], quotes: line ? [{ path, text: line }] : [] },
      { text: "I dream of the sea.", sources: [], quotes: [] },
    ],
  };
}

// Checking a text (stage 77): each sentence is a statement. One with "never" contradicts the first
// entry given, by that entry's own first line; one that names Teshet is new; the rest agree.
function loreCheck(user) {
  if (user.includes("Said to contradict the lore:")) {
    const said = user.split("Said to contradict the lore:")[1];
    return { results: [...said.matchAll(/^(\d+)\. /gm)].map((m) => ({ n: +m[1], holds: "yes" })) };
  }
  if (!user.includes("Statements to check:")) {
    const passage = /=== Passage to check\n([\s\S]*?)\n=== End/.exec(user)[1];
    const sentences = passage.match(/[^.\n]+\./g) ?? [];
    return {
      statements: sentences.map((x) => ({ words: x.trim(), claim: x.trim(), about: "Mira" })),
    };
  }
  const { path, line } = firstLine(user.slice(user.indexOf("Entries:")));
  const said = user.split("Statements to check:")[1];
  return {
    results: [...said.matchAll(/^(\d+)\. "(.*?)":/gm)].map(([, n, words]) => {
      const isNew = words.includes("Teshet");
      const clash = !isNew && words.includes("never");
      return {
        n: Number(n),
        verdict: isNew ? "new" : clash ? "contradicts" : "agrees",
        comment: isNew
          ? "Teshet has no entry."
          : clash
            ? "The entry says otherwise."
            : "The entry says so too.",
        path: isNew ? "" : path,
        quote: isNew ? "" : (line ?? ""),
        suggestion: clash ? words.replace("never", "always") : "",
        name: isNew ? "Teshet" : "",
      };
    }),
  };
}

// Question me (stage 80), preparing: a question on the first line of each entry given, by turns
// "page", "why" and "scene"; one that sets the first two entries against each other; one that no
// entry answers, and one mystery.
function questionsFor(user) {
  const given = user.slice(user.indexOf("\nEntries:"));
  const entries = [...given.matchAll(/=== Entry: (.*)\nTitle: (.*)\n\n([\s\S]*?)\n=== End/g)]
    .map(([, path, title, body]) => ({
      path,
      title,
      line: body
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l !== "" && !/^[#|`>-]/.test(l) && l.split(/\s+/).length >= 4),
    }))
    .filter((e) => e.line);
  const asks = {
    page: (t) => `What is ${t} said to be?`,
    why: (t) => `Why is ${t} as it is?`,
    scene: (t) => `A stranger comes upon ${t} at night. What do they find?`,
  };
  const none = { path: "", quote: "", path2: "", quote2: "" };
  const questions = entries.slice(0, 6).map((e, i) => {
    const rung = ["page", "why", "scene"][i % 3];
    return {
      ...none,
      rung,
      kind: "one",
      question: asks[rung](e.title),
      path: e.path,
      quote: e.line,
      about: "",
    };
  });
  const [a, b] = entries;
  if (a && b) {
    questions.push({
      rung: "two",
      kind: "two",
      question: `Which holds in the end: what ${a.title} says, or what ${b.title} says?`,
      path: a.path,
      quote: a.line,
      path2: b.path,
      quote2: b.line,
      about: "The two may not both be the whole of it.",
    });
  }
  if (a) {
    questions.push(
      {
        ...none,
        rung: "call",
        kind: "call",
        question: `What does ${a.title} cost the ones who keep it?`,
        about: "No entry says what it costs.",
      },
      {
        ...none,
        rung: "call",
        kind: "mystery",
        question: `Who was at ${a.title} before anyone else?`,
        path: a.path,
        about: "The entries name no one.",
      },
    );
  }
  return { questions };
}

// Question me, reading one answer: it matches when it holds a word of the line (four letters or
// more) and differs when it holds none; a sentence with "also" is what the author added; an
// answer with "always" is asked back with the first line of another entry.
function questionReading(user) {
  const answer =
    /=== The author's answer \(.*?\)\n([\s\S]*?)\n=== End of the answer/.exec(user)?.[1] ?? "";
  const line = /^The line, in .*?: "(.*)"$/m.exec(user)?.[1];
  const words = (line ?? "").toLowerCase().match(/[a-z]{4,}/g) ?? [];
  const fits = !line
    ? "cannot_tell"
    : words.some((w) => answer.toLowerCase().includes(w))
      ? "matches"
      : "differs";
  // The first of the other entries with a line short enough to be quoted.
  const others = user.slice(user.indexOf("\nOther entries:"));
  const other = [...others.matchAll(/=== Entry: (.*)\nTitle: .*\n\n([\s\S]*?)\n=== End/g)]
    .map(([, path, body]) => ({
      path,
      line: body
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l !== "" && !/^[#|`>-]/.test(l) && l.split(/\s+/).length >= 4),
    }))
    .find((e) => e.line && e.line.length <= 300);
  const push = /\balways\b/i.test(answer) && other ? other : null;
  return {
    fits,
    reading:
      fits === "matches"
        ? "Your answer and the entry say the same thing."
        : fits === "differs"
          ? "Your answer and the entry say different things."
          : "No entry settles this. Your answer stands as your call.",
    added: answer.split(/(?<=\.)\s+/).find((x) => /\balso\b/i.test(x)) ?? "",
    push: push ? "If so: how does this line still hold?" : "",
    push_about: push ? (answer.split(/(?<=\.)\s+/).find((x) => /\balways\b/i.test(x)) ?? "") : "",
    push_path: push?.path ?? "",
    push_quote: push?.line ?? "",
  };
}

function lore(user) {
  if (user.includes("\nWhat the author said:\n")) {
    // Drafting an entry from speech: a title from his first words, a line that contradicts the
    // first entry it was given (backed by that entry's own first line), and one question left open.
    const { path, line } = firstLine(user);
    const said = user.split("What the author said:\n")[1]?.trim() ?? "";
    return {
      title: said.split(/\s+/).slice(0, 2).join(" ") || "Untitled",
      folder: path.split("/").slice(0, -1).join("/"),
      paragraphs: ["A warden of the harbour lights.", "The lights are never lit."],
      notSaid: ["How old is the warden?"],
      conflicts: line && path ? [{ paragraph: 1, path, quote: line }] : [],
    };
  }
  if (user.includes("=== Paragraph")) {
    // Looking again at an edited paragraph: nothing contradicts it now.
    return { conflicts: [] };
  }
  if (user.includes("\nThe character: ")) {
    const { path, line } = firstLine(user);
    return {
      traits: [
        {
          kind: "knows",
          text: "Is a friend of Mira.",
          sources: [path],
          quotes: line ? [{ path, text: line }] : [],
        },
        { kind: "unknown", text: "Where they were born.", sources: [], quotes: [] },
      ],
    };
  }
  if (user.includes("=== Entry text")) {
    // Consult: one opinion on the first line of text, one verdict for each changed passage, and
    // a claim about the lore that is checked against the first entry given, if there is one.
    const body = (/=== Entry text\n([\s\S]*?)\n=== End of entry text/.exec(user)?.[1] ?? "")
      .split("\n")
      .find((l) => l.trim() !== "" && !l.startsWith("#") && !l.startsWith("---"));
    const anchor = (body ?? "").split(/\s+/).slice(0, 2).join(" ");
    const given = /=== Entry: (.*?)(?: \(.*\))?\n([\s\S]*?)\n=== End/.exec(user);
    const quote = (given?.[2] ?? "").split("\n").find((l) => l.split(/\s+/).length >= 4) ?? "";
    return {
      summary: "A stand-in opinion.",
      overall: "needs_attention",
      edits: [...user.matchAll(/--- Passage (h\d+)/g)].map((m) => ({
        hunk: m[1],
        verdict: "neutral",
        reason: "Harmless.",
      })),
      findings: [
        {
          id: "f1",
          kind: "clarity",
          severity: "concern",
          basis: "craft",
          anchor,
          comment: "I find this opening unclear.",
          suggestion: "A clearer opening.",
          sources: [],
        },
        {
          id: "f2",
          kind: "contradiction",
          severity: "problem",
          basis: "lore",
          anchor,
          comment: "This conflicts with another entry.",
          suggestion: "",
          sources: given && quote ? [{ path: given[1], quote }] : [],
        },
      ],
    };
  }
  if (user.includes("=== Passage")) {
    // Writing help: the request's first words, and which try it is when asked again.
    const request = /Request: (.*)$/.exec(user)?.[1] ?? "";
    const tries = (user.match(/--- Suggestion \d+/g) ?? []).length;
    return {
      text: tries
        ? `Another rewritten passage (${request.split(":")[0]}, try ${tries + 1}).`
        : `A rewritten passage (${request.split(":")[0]}).`,
    };
  }
  const first = /=== Entry: (.*)\nTitle: .*\n\n([\s\S]*?)\n=== End/.exec(user);
  const path = first?.[1] ?? "";
  const line = (first?.[2] ?? "")
    .split("\n")
    .find((l) => l.trim() !== "" && !l.startsWith("#") && l.split(/\s+/).length >= 4);
  if (user.includes("What the entries do not say:")) {
    return { path, text: "A line the test drafted to fill the gap." };
  }
  const question = /Question: (.*)$/.exec(user)?.[1] ?? "";
  // "Look further" makes the model ask for more once before it answers.
  if (question.includes("Look further") && !user.includes("You asked for:")) {
    return {
      paragraphs: [],
      related: [],
      missing: "",
      more: { searches: ["Mira"], entries: [] },
    };
  }
  if (question.includes("unknown")) {
    return {
      paragraphs: [{ text: "Nothing is said of this.", sources: [], quotes: [] }],
      related: [],
      missing: "The entries do not say this.",
    };
  }
  return {
    paragraphs: [
      {
        text: `It is told in ${path}.`,
        sources: [path],
        quotes: line ? [{ path, text: line }] : [],
      },
      {
        text: "Bells ring at dawn.",
        sources: [path],
        quotes: [{ path, text: "bells ring at dawn always" }],
      },
    ],
    related: [],
    missing: "",
  };
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sends an answer as OpenRouter streams one: a keep-alive comment, the model's reasoning in pieces,
 * then the answer in pieces and the usage. A question with "slowly" in it reasons for a long while,
 * so a test can watch it work and stop it; one with "fall over" fails partway, as a provider can.
 */
async function streamAnswer(req, res, content, user) {
  const question = /Question: (.*)$/.exec(user)?.[1] ?? "";
  let open = true;
  res.on("close", () => (open = false));
  const send = (data) => open && res.write(`data: ${JSON.stringify(data)}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.write(": OPENROUTER PROCESSING\n\n");
  // What's missing, asked of Mira: slow enough to see each step on the card (stage 85). It thinks
  // of the first entry it was given, then writes the first name, waits, and writes the rest.
  if (user.startsWith("Look at this entry: Mira\n")) {
    const given = /=== Entry: .*\nTitle: (.*)\n/.exec(user)?.[1] ?? "";
    send({ choices: [{ delta: { reasoning: `Now to ${given}, which comes first. ` } }] });
    await pause(5500);
    const cut = content.indexOf('","reason"') + 1;
    send({ choices: [{ delta: { content: content.slice(0, cut) } }] });
    await pause(3500);
    send({ choices: [{ delta: { content: content.slice(cut) } }] });
    if (open) res.end("data: [DONE]\n\n");
    return;
  }
  const thoughts = (
    "Looking at the entries I was given. The first one answers the question; " +
    "I will quote its opening line."
  ).split(/(?<= )/);
  const wait = question.includes("slowly") ? 1500 : question.includes("Look further") ? 200 : 60;
  for (const piece of thoughts) {
    if (!open) return;
    send({ choices: [{ delta: { reasoning: piece } }] });
    await pause(wait);
  }
  if (question.includes("fall over")) {
    send({ error: { code: 502, message: "The test provider fell over" }, choices: [] });
    res.end();
    return;
  }
  for (let at = 0; at < content.length && open; at += 30) {
    send({ choices: [{ delta: { content: content.slice(at, at + 30) } }] });
    await pause(15);
  }
  send({
    choices: [{ delta: {} }],
    usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
  });
  if (open) res.end("data: [DONE]\n\n");
}

// Relations the stand-in "reads": "daughter of X" or "son of X" is a parent, "married X" a
// partner, "rival of X" a rival, each with its sentence and the words that say it (stage 33).
function relationsIn(lines) {
  const out = [];
  const name = "([A-Z][\\w'-]+(?: [A-Z][\\w'-]+)*)";
  const kinds = [
    [new RegExp(`(?:daughter|son|child) of ${name}`), "parent"],
    [new RegExp(`married ${name}`), "partner"],
    [new RegExp(`rival of ${name}`), "rival"],
  ];
  for (const line of lines) {
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      for (const [re, what] of kinds) {
        const m = re.exec(sentence);
        if (m) {
          out.push({
            what,
            who: m[1],
            with: null,
            how: null,
            when: null,
            quote: sentence,
            words: m[0],
            stated: true,
          });
        }
      }
    }
  }
  return out;
}

// Property values the stand-in "reads" (stage 38): for each property the instructions list, a
// sentence "Her <property> was <value>." gives the value, with the words "<property> was <value>".
// A sentence with "perhaps" in it only lets the value be worked out.
function propsIn(system, lines) {
  const keys = [...system.matchAll(/^- property "([^"]+)":/gm)].map((m) => m[1]);
  const out = [];
  for (const line of lines) {
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      for (const key of keys) {
        const m = new RegExp(`\\b${key} was ([^.,;]+)`, "i").exec(sentence);
        if (m) {
          out.push({
            key,
            value: m[1].replace(/^perhaps /, "").trim(),
            quote: sentence,
            words: m[0],
            stated: !/perhaps/i.test(sentence),
          });
        }
      }
    }
  }
  return out;
}

// A stand-in for the AI provider. For any entry it "finds" one dated fact and quotes the entry's
// first line of text, so the answer passes the check that a quote must be in the entry.
const ai = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    const path = req.url.split("?")[0];
    // OpenRouter's key check.
    if (path.endsWith("/key")) {
      res.end(JSON.stringify({ data: { label: "e2e" } }));
      return;
    }
    if (path.endsWith("/images")) {
      // A one-pixel picture, for concept art.
      res.end(
        JSON.stringify({
          data: [
            {
              b64_json:
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
            },
          ],
          usage: { cost: 0.04 },
        }),
      );
      return;
    }
    if (path.endsWith("/models")) {
      res.end(
        JSON.stringify({
          data: [
            {
              id: "sample/reader",
              name: "Sample reader",
              description: "A small model that reads entries.",
              context_length: 128000,
              pricing: { prompt: "0.000001", completion: "0.000002" },
              supported_parameters: ["structured_outputs"],
              architecture: { input_modalities: ["text"], output_modalities: ["text"] },
            },
            {
              id: "sample/writer",
              name: "Sample writer",
              description: "A larger model for lore conversations.",
              context_length: 1000000,
              pricing: { prompt: "0.000003", completion: "0.000015" },
              supported_parameters: ["structured_outputs", "reasoning"],
              architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
            },
            {
              id: "sample/painter",
              name: "Sample painter",
              pricing: { prompt: "0", completion: "0" },
              supported_parameters: [],
              architecture: { input_modalities: ["text"], output_modalities: ["image"] },
            },
            // OpenRouter's name for the Anthropic stand-in's model, which gives it its price.
            {
              id: "anthropic/claude-sample-1",
              name: "Anthropic: Claude Sample 1",
              context_length: 200000,
              pricing: { prompt: "0.000003", completion: "0.000015" },
              supported_parameters: ["structured_outputs"],
              architecture: { input_modalities: ["text"], output_modalities: ["text"] },
            },
          ],
        }),
      );
      return;
    }
    const asked = JSON.parse(raw);
    // A picture sent with the question (stage 40): the lettering of a map, "read" in the places
    // the Terrain hints fixture (fixtures/make-infer-heights.mjs) has a peak, hills and a lake.
    if (Array.isArray(asked.messages[1].content)) {
      const names = {
        names: [
          { text: "Mt. Corran", x: 0.74, y: 0.28 },
          { text: "The Grey Downs", x: 0.47, y: 0.62 },
          { text: "Lough Ama", x: 0.7, y: 0.8 },
        ],
      };
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(names) } }],
          usage: { prompt_tokens: 1500, completion_tokens: 60, cost: 0.02 },
        }),
      );
      return;
    }
    const user = asked.messages[1].content;
    // A model that spends its room thinking: the answer stops at the token limit, cut off.
    if (user.includes('"Truncated Point"')) {
      res.end(
        JSON.stringify({
          choices: [
            { message: { content: '{"candidates":[{"kind":"sett' }, finish_reason: "length" },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 10500, cost: 0.001 },
        }),
      );
      return;
    }
    const lines = user.split("\n").slice(1);
    const quote = lines.find((l) => l.trim() !== "" && !l.startsWith("#")) ?? "";
    const system = typeof asked.messages[0].content === "string" ? asked.messages[0].content : "";
    const answer = system.startsWith("You read one entry of an author")
      ? // Stage 81b: a look sheet's draft quotes the entry's first sentence, invents one line that
        // is not in it, and names one gap.
        {
          lines: [
            { quote: (/\n\n([^\n#!][^\n]*?[.!?])(?:\s|$)/.exec(user)?.[1] ?? "").trim() },
            { quote: "a silver brooch at the collar" },
          ],
          gaps: ["the colour of the eyes"],
        }
      : system.startsWith("You turn a passage")
        ? {
            action: "A lamp is lit",
            setting: "The harbor at dusk",
            camera: "",
            light: "Warm and low",
          }
        : system.startsWith("You prepare questions")
          ? questionsFor(user)
          : system.startsWith("An author is being questioned")
            ? questionReading(user)
            : user.includes("=== Passage to check")
              ? loreCheck(user)
              : user.startsWith("Entry:")
                ? {
                    type: null,
                    time: [{ what: "happened", when: "in the year of the test", quote }],
                    relations: relationsIn(lines),
                    props: propsIn(asked.messages[0].content, lines),
                  }
                : user.includes("\nWhat to propose: ")
                  ? generated(user)
                  : user.startsWith("Entries about what is near")
                    ? discovery(user)
                    : user.startsWith("The character:")
                      ? character(user)
                      : user.startsWith("Look at this entry:")
                        ? whatsMissing(user)
                        : user.startsWith("A thin entry:")
                          ? // The question of the day, named for the thin entry.
                            {
                              question: `What does ${/^A thin entry: (.*)$/m.exec(user)?.[1]} smell like?`,
                            }
                          : asked.messages[0].content.includes("made up against the entries")
                            ? // Stage 70: nothing a character makes up goes against the lore here.
                              { conflicts: [] }
                            : user.startsWith("Entries:")
                              ? lore(user)
                              : { reply: "ok" };
    if (asked.stream) {
      void streamAnswer(req, res, JSON.stringify(answer), user);
      return;
    }
    const send = () =>
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(answer) } }],
          usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
        }),
      );
    // Writing help asked to go "slowly" answers late, so a test can press Stop meanwhile; the
    // call it stops is counted, for the test to see that it was stopped.
    if (/Request: .*slowly/.test(user)) {
      slow.started++;
      const late = setTimeout(send, 8000);
      res.on("close", () => {
        if (!res.writableFinished) {
          clearTimeout(late);
          slow.stopped++;
        }
      });
    } else send();
  });
});
await new Promise((resolve) => ai.listen(0, "127.0.0.1", resolve));
process.env.OPENROUTER_BASE_URL = `http://127.0.0.1:${ai.address().port}`;

// A stand-in for Anthropic: "sk-ant-good" keys work, any other is refused, as Anthropic does.
const anthropic = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    const key = String(req.headers["x-api-key"] ?? "");
    if (!key.startsWith("sk-ant-good")) {
      res.statusCode = 401;
      res.end(
        JSON.stringify({
          type: "error",
          error: { type: "authentication_error", message: "invalid x-api-key" },
        }),
      );
      return;
    }
    if (req.url.split("?")[0].endsWith("/models")) {
      res.end(
        JSON.stringify({
          data: [
            { id: "claude-sample-1", display_name: "Claude Sample 1", max_input_tokens: 200000 },
          ],
          has_more: false,
        }),
      );
      return;
    }
    res.end(
      JSON.stringify({
        type: "message",
        content: [{ type: "text", text: JSON.stringify({ reply: "ok" }) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 100, output_tokens: 20 },
      }),
    );
  });
});
await new Promise((resolve) => anthropic.listen(0, "127.0.0.1", resolve));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${anthropic.address().port}/v1`;

await import("../../server/dist/main.js");
