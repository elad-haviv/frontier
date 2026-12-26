/**
 * Question me (stage 80): `ai/questioning.ts` chooses the entries, prepares the questions and reads
 * an answer; `ai/questionNotes.ts` says what is shown, what a tap records and what the notes hold;
 * `ai/questions.ts` keeps it, each person's their own.
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  QUESTION_COUNTS,
  type QuestionSessionView,
  type QuestionsResponse,
  QuestionSubject,
  roleAtLeast,
  Sureness,
  Tap,
  VaultPath,
} from "@frontier/schema";
import { isEditable, OPEN_ON_PURPOSE_KEY, openOnPurpose, setFrontmatterKey } from "@frontier/vault";
import { z } from "zod";
import { plainForQuotes } from "../ai/lore.js";
import { afterTap, allAnswered, liveMarks, revealed, viewOf } from "../ai/questionNotes.js";
import {
  ASK_LIMITS,
  askedOf,
  headingOver,
  nextQuestion,
  withLineCut,
  withLineReplaced,
  withWordsAfter,
} from "../ai/questioning.js";
import {
  type QuestionSession,
  rulingsText,
  shortId,
  type StoredQuestion,
} from "../ai/questions.js";
import type { Services } from "../app.js";
import { personOf } from "../auth/session.js";
import { ApiError } from "../errors.js";
import type { Identity } from "../git/gateway.js";
import { perProject } from "../projects/context.js";
import type { RouteApp } from "../projects/facade.js";
import { answerWithEvents } from "./sse.js";

const IdParam = z.object({ id: z.string().regex(/^[a-z0-9]{12}$/) });
const Create = z.object({
  subject: QuestionSubject,
  count: z.number().refine((n) => (QUESTION_COUNTS as readonly number[]).includes(n)),
});
const Q = z.string().max(40);
const Answer = z.object({
  question: Q,
  text: z.string().max(ASK_LIMITS.answerChars).default(""),
  how: z.enum(["typed", "dontKnow", "neverDecided"]),
  sure: Sureness.nullable().default(null),
});
const Of = z.object({ question: Q });
const TapBody = z.object({
  question: Q,
  tap: Tap,
  ruling: z.string().max(ASK_LIMITS.answerChars).default(""),
});
const Added = z.object({ question: Q, keep: z.boolean() });
const Act = z.object({
  question: Q,
  action: z.enum(["keep", "rewrite", "cut", "decide"]),
  words: z.string().max(ASK_LIMITS.answerChars).default(""),
});
const Undo = z.object({ said: z.string().max(40) });
const Write = z.object({ ruling: z.string().max(40) });
const MarksQuery = z.object({ path: VaultPath });

const OPEN_TAPS: readonly Tap[] = ["shut", "openToo", "open"];

/** Stops the AI's work when the browser goes away before the answer is sent. */
function stopWhenGone(reply: FastifyReply): AbortController {
  const stop = new AbortController();
  reply.raw.on("close", () => {
    if (!reply.raw.writableFinished) stop.abort();
  });
  return stop;
}

export function questioningRoutes(app: RouteApp, s: Services): void {
  /** The sessions being prepared now, so one is not prepared twice at once. */
  const held = perProject(() => new Set<string>());

  const canChange = (request: FastifyRequest): boolean =>
    roleAtLeast(request.project!.role, "writer");

  const view = async (
    request: FastifyRequest,
    session: QuestionSession,
  ): Promise<{ session: QuestionSessionView }> => ({
    session: viewOf(
      session,
      await s.questions.kept(personOf(request).id),
      s.index,
      canChange(request),
    ),
  });

  /** Whether a saved version is the person's own, asked once for each author. */
  const mineOf = (person: string) => {
    const known = new Map<string, Promise<boolean>>();
    return (author: Identity): Promise<boolean> => {
      const key = `${author.name}\n${author.email}`;
      if (!known.has(key)) {
        known.set(
          key,
          s.authors.resolve(author).then((who) => who.id === person),
        );
      }
      return known.get(key)!;
    };
  };

  const questionIn = (session: QuestionSession, id: string): StoredQuestion => {
    const q = askedOf(session).find((x) => x.id === id);
    if (!q) throw new ApiError("not_found", "That question is not in this session.");
    return q;
  };

  const withQuestion = (session: QuestionSession, q: StoredQuestion): QuestionSession => ({
    ...session,
    pool: session.pool.map((x) => (x.id === q.id ? q : x)),
  });

  /** Puts the next question, or ends the session when there is none. */
  const advance = (session: QuestionSession): QuestionSession => {
    const next = nextQuestion(session);
    if (next) return { ...session, asked: [...session.asked, next.id] };
    return session.settings.reveal === "end" ? session : { ...session, state: "done" };
  };

  /** Whether the person may change this entry's text. */
  const mayChange = (request: FastifyRequest, path: string): boolean =>
    canChange(request) && isEditable(path) && s.index.note(path) !== undefined;

  const changeable = (request: FastifyRequest, path: string): void => {
    if (!mayChange(request, path)) {
      throw new ApiError("not_allowed", "You can read this entry but not change it.");
    }
  };

  /**
   * Writes what is kept open on purpose into the entry's properties, or takes it out, as the
   * person's unsaved change. What they keep open is kept for them either way, so this may fail.
   */
  const setOpen = async (
    request: FastifyRequest,
    path: string,
    asked: string,
    on: boolean,
  ): Promise<void> => {
    if (!mayChange(request, path)) return;
    await s.changer
      .apply(path, (text) => {
        const now = openOnPurpose(text);
        const has = now.some((o) => plainForQuotes(o) === plainForQuotes(asked));
        if (has === on) return text;
        const next = on
          ? [...now, asked]
          : now.filter((o) => plainForQuotes(o) !== plainForQuotes(asked));
        return setFrontmatterKey(text, OPEN_ON_PURPOSE_KEY, next.length ? next : undefined);
      })
      .catch((err: unknown) => {
        if (!(err instanceof ApiError)) throw err;
      });
  };

  app.get("/api/lore/questions", async (request): Promise<QuestionsResponse> => {
    const person = personOf(request).id;
    const kept = await s.questions.kept(person);
    const live = liveMarks(kept, s.index);
    const settings = (await s.settings.ofPerson(person)).ai.questioning;
    return {
      sessions: (await s.questions.list(person))
        .filter((x) => x.state !== "new")
        .map((x) => ({
          id: x.id,
          at: x.at,
          title: x.title,
          count: Math.min(x.count, Math.max(x.pool.length, 1)),
          answered: askedOf(x).filter((q) => q.answer !== null).length,
          state: x.state,
        })),
      ready: await s.ai.modelChosen("conversation"),
      settings,
      coverage: {
        lines: live.length,
        entries: new Set(live.map((m) => m.path)).size,
        of: s.questioner.askableCount(),
      },
      pins: (await s.pins.paths(person)).filter((p) => s.questioner.askable(p)).length,
    };
  });

  /** The quiet line on an entry's page: the person's own marks on its lines, and what it keeps open. */
  app.get("/api/lore/questions/marks", async (request) => {
    const { path } = MarksQuery.parse(request.query);
    const kept = await s.questions.kept(personOf(request).id);
    // What an entry keeps open is the author's working note: writers see it, readers do not.
    const text = canChange(request) ? ((await s.changer.text(path).catch(() => null)) ?? "") : "";
    const all = kept.marks.filter((m) => m.path === path);
    return {
      marks: liveMarks(kept, s.index)
        .filter((m) => m.path === path)
        .map((m) => ({ mark: m.mark, quote: m.quote, at: m.at })),
      open: openOnPurpose(text),
      asked: all.length
        ? all
            .map((m) => m.at)
            .sort()
            .at(-1)!
        : null,
    };
  });

  /** Keeps a session to be prepared; nothing is sent to the AI yet. */
  app.post("/api/lore/questions", async (request) => {
    const input = Create.parse(request.body);
    const person = personOf(request).id;
    // Refused before anything is kept, so the page can ask for a model or a key.
    await s.questioner.model();
    const { title, paths } = await s.questioner.subject(person, input.subject, mineOf(person));
    if (paths.length === 0) {
      throw new ApiError(
        "invalid",
        input.subject.kind === "working"
          ? "Nothing is pinned as what you are working on. Pick a folder or an entry."
          : "There is nothing here to ask about. Pick a wider subject.",
      );
    }
    const settings = (await s.settings.ofPerson(person)).ai.questioning;
    const made = await s.questions.create(person, {
      title,
      subject: input.subject,
      count: input.count,
      settings,
    });
    return view(request, made);
  });

  app.get("/api/lore/questions/:id", async (request) =>
    view(request, await s.questions.get(personOf(request).id, IdParam.parse(request.params).id)),
  );

  /**
   * Reads the entries and prepares the questions. Answers as server-sent events: `progress` as it
   * goes, last `done` or `error`. It stops when the browser goes away, because the AI key leaves
   * with it; the session can then be prepared again.
   */
  app.post("/api/lore/questions/:id/prepare", async (request, reply) => {
    const { id } = IdParam.parse(request.params);
    const person = personOf(request).id;
    const session = await s.questions.get(person, id);
    if (session.state === "new") await s.questioner.model();
    const running = held();
    if (running.has(id))
      throw new ApiError("not_allowed", "This session is being prepared already.");
    running.add(id);

    const stop = new AbortController();
    const events = answerWithEvents(reply, () => stop.abort());
    try {
      if (session.state !== "new") {
        events.send("done", await view(request, session));
        return;
      }
      const prepared = await s.questioner.prepare(session, await s.questions.kept(person), {
        person,
        signal: stop.signal,
        mine: mineOf(person),
        note: (step, entries) => events.send("progress", { step, entries }),
      });
      const next = await s.questions.change(person, id, (x) =>
        advance({ ...x, ...prepared, state: "asking", asked: [] }),
      );
      events.send("done", await view(request, next));
    } catch (err) {
      if (stop.signal.aborted) {
        events.send("error", { code: "ai_stopped", message: "Stopped." });
      } else if (err instanceof ApiError) {
        events.send("error", { code: err.code, message: err.message, ...err.extra });
      } else {
        app.log.error(err);
        events.send("error", {
          code: "merge_failed",
          message: "The server hit an unexpected error.",
        });
      }
    } finally {
      running.delete(id);
      events.end();
    }
  });

  /** The answer to the question now asked. The entry's side is never shown before it. */
  app.post("/api/lore/questions/:id/answer", async (request) => {
    const { id } = IdParam.parse(request.params);
    const input = Answer.parse(request.body);
    const person = personOf(request).id;
    const next = await s.questions.change(person, id, (x) => {
      const q = questionIn(x, input.question);
      if (x.state !== "asking" || q.answer !== null) {
        throw new ApiError("changed", "This question has its answer already.");
      }
      const typed = input.how === "typed";
      if (typed && input.text.trim() === "")
        throw new ApiError("invalid", "There is no answer yet.");
      const answered = withQuestion(x, {
        ...q,
        answer: {
          text: typed ? input.text.trim() : "",
          how: input.how,
          sure: typed ? (input.sure ?? "fairly") : null,
          at: new Date().toISOString(),
        },
      });
      // With the entries shown at the end, the next question comes at once.
      return x.settings.reveal === "end" ? advance(answered) : answered;
    });
    return view(request, next);
  });

  /**
   * What the AI makes of an answer. It never holds the author up: the line and the taps are there
   * without it, and when it fails there is no reading this time.
   */
  app.post("/api/lore/questions/:id/reading", async (request, reply) => {
    const { id } = IdParam.parse(request.params);
    const { question } = Of.parse(request.body);
    const person = personOf(request).id;
    const session = await s.questions.get(person, id);
    const q = questionIn(session, question);
    if (q.reading !== null || !revealed(session, q)) return view(request, session);
    await s.questioner.model();
    const stop = stopWhenGone(reply);
    const none = { text: "", suggests: null, added: "", push: null };
    const reading = await s.questioner
      .read(session, q, {
        signal: stop.signal,
        rulings: rulingsText(await s.questions.kept(person)),
      })
      .catch((err: unknown) => {
        // A model that fell over or answered badly: no reading. A missing key is said.
        if (err instanceof ApiError && (err.code === "ai_failed" || err.code === "ai_bad_answer")) {
          return none;
        }
        throw err;
      });
    const next = await s.questions.change(person, id, (x) => {
      const now = questionIn(x, question);
      return now.reading !== null ? x : withQuestion(x, { ...now, reading });
    });
    return view(request, next);
  });

  /** What the author says is true. It is the record; the reading is not. */
  app.post("/api/lore/questions/:id/tap", async (request) => {
    const { id } = IdParam.parse(request.params);
    const input = TapBody.parse(request.body);
    const person = personOf(request).id;
    const before = await s.questions.get(person, id);
    const q = questionIn(before, input.question);
    if (q.kind !== "mystery" && !revealed(before, q)) {
      throw new ApiError("invalid", "Answer the question first.");
    }
    let tapped: StoredQuestion = q;
    await s.questions.changeKept(person, (kept) => {
      const after = afterTap(kept, before, q, input.tap, input.ruling);
      tapped = after.question;
      return after.kept;
    });
    const next = await s.questions.change(person, id, (x) => {
      const { answer, tap, ruling, rulingId, done } = tapped;
      const answered = withQuestion(x, {
        ...questionIn(x, q.id),
        answer,
        tap,
        ruling,
        rulingId,
        done,
      });
      // Something left open is answered by its tap; with the entries shown at the end, go on.
      return q.answer === null && x.settings.reveal === "end" ? advance(answered) : answered;
    });
    // Written in the entry the question rests on, or is about when it rests on no line.
    const home = q.sources[0]?.path || q.home;
    if (home) {
      const was = q.tap !== null && OPEN_TAPS.includes(q.tap);
      const is = OPEN_TAPS.includes(input.tap);
      if (was !== is) await setOpen(request, home, q.text, is);
    }
    return view(request, next);
  });

  /** The next question, or the end when there is none. */
  app.post("/api/lore/questions/:id/next", async (request, reply) => {
    const { id } = IdParam.parse(request.params);
    const person = personOf(request).id;
    const next = await s.questions.change(person, id, (x) => {
      if (x.state !== "asking") return x;
      const last = askedOf(x).at(-1);
      if (last && last.answer === null) throw new ApiError("invalid", "Answer the question first.");
      if (x.settings.reveal === "end") return allAnswered(x) ? { ...x, state: "done" } : advance(x);
      return advance(x);
    });
    return view(request, await readAtEnd(request, reply, next));
  });

  /** "Enough for today": the notes are made from what was answered. */
  app.post("/api/lore/questions/:id/finish", async (request, reply) => {
    const { id } = IdParam.parse(request.params);
    const person = personOf(request).id;
    const next = await s.questions.change(person, id, (x) => {
      if (x.state !== "asking") return x;
      const pool = new Map(x.pool.map((q) => [q.id, q]));
      return { ...x, state: "done", asked: x.asked.filter((q) => pool.get(q)?.answer != null) };
    });
    return view(request, await readAtEnd(request, reply, next));
  });

  /**
   * With the readings left for the end, they are made now, a few at a time. A session's notes
   * never wait on a key or a model: what cannot be read stays unread.
   */
  async function readAtEnd(
    request: FastifyRequest,
    reply: FastifyReply,
    session: QuestionSession,
  ): Promise<QuestionSession> {
    if (session.state !== "done" || session.settings.reading !== "end") return session;
    const person = personOf(request).id;
    const left = askedOf(session).filter(
      (q) =>
        q.reading === null &&
        q.answer?.how === "typed" &&
        q.kind !== "mystery" &&
        q.kind !== "back",
    );
    if (left.length === 0) return session;
    try {
      await s.questioner.model();
    } catch {
      return session;
    }
    const rulings = rulingsText(await s.questions.kept(person));
    const stop = stopWhenGone(reply);
    const work = async () => {
      for (;;) {
        const q = left.shift();
        if (!q || stop.signal.aborted) return;
        const reading = await s.questioner
          .read(session, q, { signal: stop.signal, rulings })
          .catch(() => null);
        if (!reading) continue;
        // Nothing pushes back once the session is over, and no tap is suggested after the fact.
        await s.questions.change(person, session.id, (x) =>
          withQuestion(x, {
            ...questionIn(x, q.id),
            reading: { ...reading, push: null, suggests: null },
          }),
        );
      }
    };
    await Promise.all([work(), work(), work()]);
    return s.questions.get(person, session.id);
  }

  /** Keeps what an answer added as a private note on the entry, or takes that back. */
  app.post("/api/lore/questions/:id/added", async (request) => {
    const { id } = IdParam.parse(request.params);
    const { question, keep } = Added.parse(request.body);
    const person = personOf(request).id;
    const session = await s.questions.get(person, id);
    const q = questionIn(session, question);
    if (!canChange(request)) {
      throw new ApiError("not_allowed", "Private notes are for the people who write here.");
    }
    let note = q.addedNote;
    if (keep && note === null) {
      const added = q.reading?.added ?? "";
      const path = q.sources[0]?.path ?? session.entries[0]?.path;
      if (added === "" || !path) throw new ApiError("invalid", "There is nothing to keep.");
      note = (
        await s.notes.add(person, {
          path,
          parent: null,
          title: "Said in Question me",
          text: `${added}\n\nAsked: ${q.text}`,
        })
      ).id;
    } else if (!keep && note !== null) {
      await s.notes.remove(person, note).catch(() => undefined);
      note = null;
    }
    const kept = note;
    const next = await s.questions.change(person, id, (x) =>
      withQuestion(x, { ...questionIn(x, question), addedNote: kept }),
    );
    return view(request, next);
  });

  /**
   * What the author does about a line from the notes: keeps it as theirs, puts their own words in
   * its place, cuts it, or rules on it. A change to an entry is their unsaved change, in their own
   * words: no model writes it, and nothing is in the library until they publish.
   */
  app.post("/api/lore/questions/:id/act", async (request) => {
    const { id } = IdParam.parse(request.params);
    const input = Act.parse(request.body);
    const person = personOf(request).id;
    const session = await s.questions.get(person, id);
    const q = questionIn(session, input.question);
    if (q.tap === null) throw new ApiError("invalid", "Say what is true of this one first.");
    // The line in question: the one overruled, when two pulled against each other.
    const source = q.tap === "first" ? q.sources[1] : q.sources[0];
    const words = input.words.trim();
    const at = new Date().toISOString();
    let done: StoredQuestion["done"] = null;
    let rulingId = q.rulingId;

    if (input.action === "keep") {
      if (!source) throw new ApiError("invalid", "There is no line to keep.");
      await s.questions.changeKept(person, (k) => ({
        ...k,
        marks: k.marks.map((m) =>
          m.path === source.path && plainForQuotes(m.quote) === plainForQuotes(source.quote)
            ? { ...m, mark: "mine", at }
            : m,
        ),
      }));
      done = "kept";
    } else if (input.action === "decide") {
      if (words === "") throw new ApiError("invalid", "Say how it is, in your own words.");
      const newId = shortId(8);
      await s.questions.changeKept(person, (k) => ({
        ...k,
        marks: k.marks.filter(
          (m) =>
            !(
              m.session === id &&
              m.mark === "decide" &&
              plainForQuotes(m.asked) === plainForQuotes(q.text)
            ),
        ),
        rulings: [
          ...k.rulings.filter((r) => r.id !== q.rulingId),
          {
            id: newId,
            at,
            asked: q.text,
            said: words,
            lines: q.sources.map((x) => ({ ...x, side: "bears" as const })),
            written: false,
            session: id,
            askedBack: null,
          },
        ],
      }));
      rulingId = newId;
      done = "decided";
    } else {
      if (!source) throw new ApiError("invalid", "There is no line to change.");
      changeable(request, source.path);
      if (input.action === "rewrite" && words === "") {
        throw new ApiError("invalid", "Say how it should read, in your own words.");
      }
      await s.changer.apply(source.path, (text) =>
        input.action === "cut"
          ? withLineCut(text, source.quote)
          : withLineReplaced(text, source.quote, words),
      );
      if (input.action === "rewrite") {
        // The new line is the author's own: once it is published it is marked as theirs.
        await s.questions.changeKept(person, (k) => ({
          ...k,
          marks: [
            ...k.marks,
            {
              path: source.path,
              quote: words,
              heading: source.heading,
              mark: "mine",
              at,
              asked: q.text,
              session: id,
            },
          ],
        }));
      }
      done = input.action === "cut" ? "cut" : "drafted";
    }
    const next = await s.questions.change(person, id, (x) =>
      withQuestion(x, {
        ...questionIn(x, q.id),
        done,
        rulingId,
        ...(input.action === "decide" ? { ruling: words } : {}),
      }),
    );
    return view(request, next);
  });

  /** Writes a ruling into the entry it bears on, after the line's paragraph, as an unsaved change. */
  app.post("/api/lore/questions/:id/write", async (request) => {
    const { id } = IdParam.parse(request.params);
    const { ruling } = Write.parse(request.body);
    const person = personOf(request).id;
    const session = await s.questions.get(person, id);
    const found = (await s.questions.kept(person)).rulings.find(
      (r) => r.id === ruling && r.session === id,
    );
    if (!found) throw new ApiError("not_found", "That ruling is not kept any more.");
    const line = found.lines.find((l) => l.side === "kept") ?? found.lines[0];
    if (!line)
      throw new ApiError("invalid", "No entry bears on this ruling. Write it where it belongs.");
    changeable(request, line.path);
    await s.changer.apply(line.path, (text) => withWordsAfter(text, line.quote, found.said));
    const note = s.index.note(line.path);
    await s.questions.changeKept(person, (k) => ({
      ...k,
      rulings: k.rulings.map((r) => (r.id === ruling ? { ...r, written: true } : r)),
      marks: [
        ...k.marks,
        {
          path: line.path,
          quote: found.said,
          heading: note ? headingOver(note, line.quote) : "",
          mark: "mine",
          at: new Date().toISOString(),
          asked: found.asked,
          session: id,
        },
      ],
    }));
    return view(request, session);
  });

  /** Takes back something said today: a ruling, or what an answer added. */
  app.post("/api/lore/questions/:id/undo", async (request) => {
    const { id } = IdParam.parse(request.params);
    const { said } = Undo.parse(request.body);
    const person = personOf(request).id;
    const session = await s.questions.get(person, id);
    const added = askedOf(session).find((q) => q.id === said && q.addedNote !== null);
    if (added) {
      await s.notes.remove(person, added.addedNote!).catch(() => undefined);
      return view(
        request,
        await s.questions.change(person, id, (x) =>
          withQuestion(x, { ...questionIn(x, added.id), addedNote: null }),
        ),
      );
    }
    const q = askedOf(session).find((x) => x.rulingId === said);
    if (!q) throw new ApiError("not_found", "That is not kept any more.");
    let after: StoredQuestion = q;
    await s.questions.changeKept(person, (k) => {
      if (q.done === "decided" || q.kind === "call") {
        after = {
          ...q,
          rulingId: null,
          done: null,
          tap: q.kind === "call" ? "later" : q.tap,
          ruling: "",
        };
        return { ...k, rulings: k.rulings.filter((r) => r.id !== said) };
      }
      // Two lines: undecided again, both to decide.
      const back = afterTap(k, session, q, "later", "");
      after = back.question;
      return back.kept;
    });
    return view(
      request,
      await s.questions.change(person, id, (x) =>
        withQuestion(x, {
          ...questionIn(x, q.id),
          tap: after.tap,
          ruling: after.ruling,
          rulingId: after.rulingId,
          done: after.done,
        }),
      ),
    );
  });

  app.delete("/api/lore/questions/:id", async (request) => {
    await s.questions.remove(personOf(request).id, IdParam.parse(request.params).id);
    return { ok: true as const };
  });
}
