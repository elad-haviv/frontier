import { randomBytes } from "node:crypto";
import type { RouteApp } from "../projects/facade.js";
import { perProject } from "../projects/context.js";
import { VaultPath } from "@frontier/schema";
import { z } from "zod";
import { Trait } from "../ai/characters.js";
import { modelFor } from "../ai/provider.js";
import { summaryOf, TalkLine } from "../ai/talks.js";
import type { Services } from "../app.js";
import { personOf } from "../auth/session.js";
import { ApiError } from "../errors.js";
import { preview } from "../push/push.js";

const Path = z.object({ path: VaultPath });
const TalkId = z.string().regex(/^[a-z0-9]{12}$/);
const Approve = Path.extend({
  traits: z.array(Trait).max(80),
  moment: z.object({ words: z.string().max(300), year: z.number().nullable() }),
});
const Say = Path.extend({
  message: z.string().trim().min(1).max(2000),
  /** The conversation to go on with; a new one is started without it. */
  talk: TalkId.nullish(),
  /**
   * Stage 68: where in the conversation to say it, an author's line: what was said from there on
   * is replaced (an edited message). With `again`, the same words are asked again and the answer
   * given before is kept among the answer's versions.
   */
  from: z.number().int().min(0).nullish(),
  again: z.boolean().optional(),
  /** Stage 70: kept to canon (the default), or free to improvise beyond the entries. */
  free: z.boolean().default(false),
});
const Line = Path.extend({
  text: z.string().trim().min(1).max(4000),
  /** Where the line is in a saved conversation, so it is marked there as added. */
  talk: TalkId.nullish(),
  line: z.number().int().min(0).nullish(),
});
const Moment = Path.extend({
  year: z
    .string()
    .optional()
    .transform((y) => (y === undefined || y.trim() === "" ? null : Number(y)))
    .refine((y) => y === null || Number.isFinite(y), "The year is a number, or empty."),
});

/** How long a finished answer can still be read by its run, after its stream was cut. */
const KEEP_RUN_MS = 10 * 60 * 1000;
const RunId = z.object({ run: z.string().regex(/^[a-f0-9]{32}$/) });

interface Run {
  me: string;
  stop: AbortController;
  /** The page said it is hidden (another tab, the app in the background, the phone locked). */
  away: boolean;
  /** The stream is still open to the page. */
  open: boolean;
  /** What the stream's last event said, once it is over. */
  result: { event: "done" | "error"; data: unknown } | null;
}

export function characterRoutes(app: RouteApp, s: Services): void {
  app.get("/api/characters/profile", async (request) => {
    const { path } = Path.parse(request.query);
    return { profile: await s.characters.profile(path) };
  });

  app.post("/api/characters/propose", async (request) => {
    const { path } = Path.parse(request.body);
    return s.characters.propose(path);
  });

  app.post("/api/characters/approve", async (request) => {
    const { path, traits, moment } = Approve.parse(request.body);
    const result = await s.characters.approve(path, { traits, moment });
    s.status.drafts(s.drafts.count(), 0);
    return result;
  });

  /** Which of the entries read for the profile a year of the main chronicle keeps from them. */
  app.get("/api/characters/moment", async (request) => {
    const { path, year } = Moment.parse(request.query);
    return s.characters.withheld(path, year);
  });

  /** The caller's own saved conversations with the character, the latest spoken in first, without their lines. */
  app.get("/api/characters/talks", async (request) => {
    const { path } = Path.parse(request.query);
    const profile = await s.characters.profile(path);
    if (!profile) return { talks: [] };
    return { talks: (await s.talks.forEntry(personOf(request).id, profile.entry)).map(summaryOf) };
  });

  app.get("/api/characters/talks/:id", async (request) => {
    const { id } = z.object({ id: TalkId }).parse(request.params);
    const talk = await s.talks.get(personOf(request).id, id);
    if (!talk) throw new ApiError("not_found", "That conversation is not there any more.");
    return { talk };
  });

  /**
   * Stage 68: the conversation's lines as the person left them: a reply deleted, another version of
   * an answer shown, or a change undone. Only the lines change, and only in their own conversation.
   */
  app.put("/api/characters/talks/:id", async (request) => {
    const { id } = z.object({ id: TalkId }).parse(request.params);
    const { lines, free } = z
      .object({ lines: z.array(TalkLine).max(4000).optional(), free: z.boolean().optional() })
      .parse(request.body);
    const me = personOf(request).id;
    const before = await s.talks.get(me, id);
    if (!before) throw new ApiError("not_found", "That conversation is not there any more.");
    const talk = await s.talks.change(
      me,
      id,
      { entry: before.entry, moment: before.moment },
      (t) => ({
        ...t,
        ...(lines ? { lines, updatedAt: new Date().toISOString() } : {}),
        ...(free === undefined ? {} : { free }),
      }),
    );
    return { talk };
  });

  app.delete("/api/characters/talks/:id", async (request) => {
    const { id } = z.object({ id: TalkId }).parse(request.params);
    await s.talks.remove(personOf(request).id, id);
    return { ok: true };
  });

  /**
   * Says something to the character and saves the author's words and the answer together. Nothing
   * is saved when the character does not answer.
   */
  const say = async (
    request: { body: unknown },
    me: string,
    o: Parameters<Services["characters"]["say"]>[3] = {},
  ) => {
    const { path, message, talk: id, from, again, free } = Say.parse(request.body);
    const profile = await s.characters.profile(path);
    if (!profile) throw new ApiError("invalid", "Approve a profile for this character first.");
    const before = id ? await s.talks.get(me, id) : null;
    if (id && (!before || before.entry !== profile.entry)) {
      throw new ApiError("not_found", "That conversation is not there any more.");
    }
    const redo = from ?? null;
    if (redo !== null) {
      const at = before?.lines[redo];
      if (!before || at?.who !== "author") {
        throw new ApiError("invalid", "That message is not in the conversation any more.");
      }
      if (again && before.lines.slice(redo + 1).some((l) => l.who === "author")) {
        throw new ApiError("invalid", "Only the last answer can be asked for again.");
      }
    } else if (again) {
      throw new ApiError("invalid", "Say which message to answer again.");
    }
    const kept = redo === null ? (before?.lines ?? []) : before!.lines.slice(0, redo);
    const history = kept.map((l) => ({ who: l.who, text: l.text }));
    const asked = new Date().toISOString();
    const lines = await s.characters.say(path, history, message, { ...o, free });
    const answered = new Date().toISOString();
    const talk = await s.talks.change(
      me,
      id ?? null,
      { entry: profile.entry, moment: profile.moment },
      (t) => ({
        ...t,
        updatedAt: answered,
        moment: profile.moment,
        free,
        lines: (() => {
          const said = lines.map((l) => ({
            who: "character" as const,
            ...l,
            at: answered,
            kept: false,
            ...(free ? { free: true as const } : {}),
          }));
          if (redo === null) {
            return [...t.lines, { who: "author" as const, text: message, at: asked }, ...said];
          }
          const asker = t.lines[redo];
          if (asker?.who !== "author") {
            throw new ApiError("invalid", "That message is not in the conversation any more.");
          }
          if (!again) {
            return [
              ...t.lines.slice(0, redo),
              { who: "author" as const, text: message, at: asked, edited: true },
              ...said,
            ];
          }
          // Try again: the answer shown goes among the others, and the new one is shown last.
          const shownBefore = t.lines
            .slice(redo + 1)
            .filter((l): l is Extract<TalkLine, { who: "character" }> => l.who === "character");
          const others = [...(asker.others ?? [])];
          if (shownBefore.length > 0) {
            others.splice(Math.min(asker.shown ?? others.length, others.length), 0, shownBefore);
          }
          return [...t.lines.slice(0, redo), { ...asker, others, shown: others.length }, ...said];
        })(),
      }),
    );
    return { talk, lines };
  };

  app.post("/api/characters/say", async (request) => say(request, personOf(request).id));

  /** Things the author could say next, for a new conversation (no talk) or after the last answer. */
  app.post("/api/characters/ideas", async (request) => {
    const {
      path,
      talk: id,
      avoid,
    } = Path.extend({
      talk: TalkId.nullish(),
      avoid: z.array(z.string().max(300)).max(12).default([]),
    }).parse(request.body);
    const before = id ? await s.talks.get(personOf(request).id, id) : null;
    const history = (before?.lines ?? []).map((l) => ({ who: l.who, text: l.text }));
    return { ideas: await s.characters.ideas(path, history, avoid) };
  });

  /**
   * The answers being written, by run: so the author can stop one, say whether they are looking
   * (stage 69), and read one whose stream was cut. A finished run is kept a while for that.
   */
  const held = perProject(() => ({ runs: new Map<string, Run>() }));

  /**
   * Says something as `POST /api/characters/say` does, but answers as server-sent events while the
   * character speaks: `run` first, then `text` with the lines as far as they are written, each
   * time more comes, and last `done` with what `POST /api/characters/say` answers, or `error`.
   * `POST /api/characters/runs/:run/stop` stops it; a stopped answer saves nothing.
   */
  app.post("/api/characters/say/stream", async (request, reply) => {
    const { path } = Say.parse(request.body);
    // Refused as a plain error while it still can be, before the stream starts.
    if (!(await s.characters.profile(path))) {
      throw new ApiError("invalid", "Approve a profile for this character first.");
    }
    await s.characters.ready();
    const me = personOf(request).id;

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      // No proxy may hold the events back to compress or gather them (nginx reads the last one).
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
    });
    let open = true;
    const write = (text: string) => {
      if (open) res.write(text);
    };
    const send = (event: string, data: unknown) =>
      write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    // Some proxies hold back the first few kilobytes; a comment that long gets the events moving.
    write(`: ${" ".repeat(2048)}\n\n`);
    const beat = setInterval(() => write(": keep-alive\n\n"), 15_000);
    res.on("close", () => {
      open = false;
      clearInterval(beat);
    });

    const run = randomBytes(16).toString("hex");
    const stop = new AbortController();
    const { runs } = held();
    const state: Run = { me, stop, away: false, open: true, result: null };
    runs.set(run, state);
    res.on("close", () => {
      state.open = false;
    });
    send("run", { run });
    // At most one `text` event every 80 ms; the last of a burst is sent when the burst ends.
    let last = 0;
    let waiting: string[] | null = null;
    let timer: NodeJS.Timeout | null = null;
    const flush = () => {
      timer = null;
      if (waiting) send("text", { lines: waiting });
      waiting = null;
      last = Date.now();
    };
    try {
      const done = await say(request, me, {
        signal: stop.signal,
        onText: (lines) => {
          waiting = lines;
          if (timer) return;
          const wait = 80 - (Date.now() - last);
          if (wait <= 0) flush();
          else timer = setTimeout(flush, wait);
        },
      });
      if (timer) {
        clearTimeout(timer);
        flush();
      }
      state.result = { event: "done", data: done };
      send("done", done);
      // Stage 69: the author is not looking, so their devices are told.
      if ((!state.open || state.away) && done.talk) void notify(me, path, done.talk.id, done.lines);
    } catch (err) {
      if (timer) clearTimeout(timer);
      let data: Record<string, unknown>;
      if (err instanceof ApiError) {
        data = { code: err.code, message: err.message, ...err.extra };
      } else {
        app.log.error(err);
        data = { code: "merge_failed", message: "The server hit an unexpected error." };
      }
      state.result = { event: "error", data };
      send("error", data);
    } finally {
      clearInterval(beat);
      if (open) res.end();
      setTimeout(() => runs.delete(run), KEEP_RUN_MS).unref();
    }
  });

  /** Tells the author's devices that the character answered, and what they said first. */
  const notify = async (me: string, path: string, talk: string, lines: { text: string }[]) => {
    const record = await s.server.projects.get(s.project.id).catch(() => null);
    const slug = record?.slug ?? s.project.slug;
    const name = (path.split("/").pop() ?? path).replace(/\.md$/i, "");
    const page = "/talk/" + path.split("/").map(encodeURIComponent).join("/");
    await s.server.push.send(
      me,
      {
        title: `${name} answered`,
        body: preview(lines.map((l) => l.text)) || "Tap to read the reply.",
        url: `/p/${encodeURIComponent(slug)}${page}?talk=${talk}`,
        tag: `talk-${talk}`,
      },
      { kind: "replies", hidden: "Tap to read the reply." },
    );
  };

  app.post("/api/characters/runs/:run/stop", async (request) => {
    const { run } = RunId.parse(request.params);
    held().runs.get(run)?.stop.abort();
    return { ok: true as const };
  });

  /** Stage 69: whether the author is looking at the page the answer is written for. */
  app.post("/api/characters/runs/:run/seen", async (request) => {
    const { run } = RunId.parse(request.params);
    const { away } = z.object({ away: z.boolean() }).parse(request.body);
    const state = held().runs.get(run);
    if (state && state.me === personOf(request).id) state.away = away;
    return { ok: true as const };
  });

  /**
   * Stage 69: a run as it stands, for a page whose stream was cut (the phone was locked): still
   * writing, or the `done` or `error` its stream would have ended with.
   */
  app.get("/api/characters/runs/:run", async (request) => {
    const { run } = RunId.parse(request.params);
    const state = held().runs.get(run);
    if (!state || state.me !== personOf(request).id) {
      throw new ApiError("not_found", "That answer is not there any more.");
    }
    return state.result ?? { event: "working" as const, data: null };
  });

  /**
   * A line the character said, added to the end of the character's entry as a draft. It is the
   * author's choice from his own conversation; it goes in like a paragraph he typed.
   */
  app.post("/api/characters/line", async (request) => {
    const { path, text, talk: id, line } = Line.parse(request.body);
    const model = modelFor((await s.settings.current()).ai.models, "characters") ?? "unknown";
    const draft = await s.changer.apply(path, (now) => `${now.replace(/\s*$/, "")}\n\n${text}\n`, {
      kind: "lore",
      ref: `character:${path}`,
      model,
    });
    s.status.drafts(s.drafts.count(), 0);
    const profile = id ? await s.characters.profile(path) : null;
    const talk =
      id && profile && typeof line === "number"
        ? await s.talks
            .change(
              personOf(request).id,
              id,
              { entry: profile.entry, moment: profile.moment },
              (t) => ({
                ...t,
                lines: t.lines.map((l, i) =>
                  i === line && l.who === "character" && l.text === text ? { ...l, kept: true } : l,
                ),
              }),
            )
            .catch(() => null)
        : null;
    return { draft: draft?.id ?? null, talk };
  });
}
