/** Checking a text against the lore (stage 77): `ai/loreCheck.ts` does it, `ai/checks.ts` keeps it. */
import type { FastifyRequest } from "fastify";
import { roleAtLeast, VaultPath } from "@frontier/schema";
import { isEditable, isNote, passagesOf, placeOf, splitFrontmatter, stem } from "@frontier/vault";
import { z } from "zod";
import type { LoreCheck } from "../ai/checks.js";
import { CHECK_LIMITS, withPassage } from "../ai/loreCheck.js";
import { rulingsText } from "../ai/questions.js";
import type { Services } from "../app.js";
import { personOf } from "../auth/session.js";
import { ApiError } from "../errors.js";
import { perProject } from "../projects/context.js";
import type { RouteApp } from "../projects/facade.js";
import { answerWithEvents } from "./sse.js";

const Id = z.string().regex(/^[a-z0-9]{12}$/);
const IdParam = z.object({ id: Id });
const FindingParam = IdParam.extend({ finding: z.string().max(40) });
const Create = z.union([
  z.object({ path: VaultPath }),
  z.object({ text: z.string(), title: z.string().trim().max(120).optional() }),
]);
const Run = z.object({ again: z.boolean().default(false) });
const Change = z.object({ state: z.enum(["open", "fixed", "intended"]) });

/** A name for a pasted text: its heading, or else its first words. */
function titleOf(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^#+\s*/, "")
        .replace(/[*_`[\]]/g, "")
        .trim(),
    )
    .find((l) => l !== "");
  if (!line) return "A text";
  return line.length > 70 ? `${line.slice(0, Math.max(40, line.lastIndexOf(" ", 69)))}…` : line;
}

const isClash = (f: LoreCheck["findings"][number]) => f.kind !== "new" && f.kind !== "agrees";

export function loreCheckRoutes(app: RouteApp, s: Services): void {
  /** The checks being worked on now, so one is not run twice at once. */
  const held = perProject(() => new Set<string>());

  /** Refuses what cannot be checked. Answers its passages. */
  const checkable = (text: string): string[] => {
    if (text.length > CHECK_LIMITS.textChars) {
      throw new ApiError(
        "invalid",
        `This text is too long to check at once. The most is ${CHECK_LIMITS.textChars.toLocaleString("en")} characters, about 15,000 words. Check it a chapter at a time.`,
      );
    }
    const passages = passagesOf(text);
    if (passages.length === 0) throw new ApiError("invalid", "There is no text to check.");
    return passages;
  };

  /** An entry's text as the person sees it, without its properties. */
  const entryText = async (path: string): Promise<string> => {
    if (!isNote(path)) throw new ApiError("invalid", "Only an entry can be checked.");
    const refused = s.quarantine.aiMayRead(path);
    if (refused !== null) throw new ApiError("not_allowed", refused);
    const text = await s.changer.text(path);
    if (text === null) throw new ApiError("not_found", `There is no entry at "${path}" now.`);
    return splitFrontmatter(text).body;
  };

  const answer = (request: FastifyRequest, check: LoreCheck) => ({
    check: { ...check, rest: check.rest.length },
    /** Entries it names that are not in the library any more. */
    gone: [
      ...new Set([
        ...check.given.map((g) => g.path),
        ...check.findings.flatMap((f) => (f.source ? [f.source.path] : [])),
        ...(check.path ? [check.path] : []),
      ]),
    ].filter((p) => !s.index.note(p) && !s.drafts.byPath(p)),
    /** Whether wording may be put into it: always into a text of its own, else a writer's. */
    mayFix:
      check.path === null ||
      (roleAtLeast(request.project!.role, "writer") && isEditable(check.path)),
  });

  app.get("/api/lore/checks", async (request) => ({
    checks: (await s.loreChecks.list(personOf(request).id)).map((c) => ({
      id: c.id,
      title: c.title,
      at: c.at,
      path: c.path,
      left: c.rest.length,
      open: c.findings.filter((f) => isClash(f) && f.state === "open").length,
      clashes: c.findings.filter(isClash).length,
    })),
    ready: await s.ai.modelChosen("conversation"),
  }));

  /** Keeps a text, or an entry as it is now, to be checked; nothing is sent to the AI yet. */
  app.post("/api/lore/checks", { bodyLimit: 1024 * 1024 }, async (request) => {
    const input = Create.parse(request.body);
    // Refused before anything is kept, so the page can ask for a model or a key.
    await s.loreChecker.model();
    const path = "path" in input ? input.path : null;
    const text = "path" in input ? await entryText(input.path) : input.text.replace(/\r\n?/g, "\n");
    const title = "path" in input ? stem(input.path) : input.title || titleOf(text);
    const passages = checkable(text);
    return answer(
      request,
      await s.loreChecks.create(personOf(request).id, { title, path, text, passages }),
    );
  });

  app.get("/api/lore/checks/:id", async (request) =>
    answer(request, await s.loreChecks.get(personOf(request).id, IdParam.parse(request.params).id)),
  );

  /**
   * Checks what is left of a text, or with `again` the whole text as it is now. Answers as
   * server-sent events: `progress` after each passage, last `done` or `error`. Each passage's
   * findings are kept as they come. The work stops when the browser goes away, because the AI key
   * leaves with it; the check can then be gone on with.
   */
  app.post("/api/lore/checks/:id/run", async (request, reply) => {
    const { id } = IdParam.parse(request.params);
    const { again } = Run.parse(request.body ?? {});
    const person = personOf(request).id;
    let check = await s.loreChecks.get(person, id);
    const model = await s.loreChecker.model();
    const running = held();
    if (running.has(id)) throw new ApiError("not_allowed", "This text is being checked already.");
    running.add(id);
    try {
      if (check.path !== null) {
        const refused = s.quarantine.aiMayRead(check.path);
        if (refused !== null) throw new ApiError("not_allowed", refused);
      }
      if (again) {
        const text = check.path === null ? check.text : await entryText(check.path);
        const passages = checkable(text);
        check = await s.loreChecks.change(person, id, (c) => ({
          ...c,
          at: new Date().toISOString(),
          text,
          passages: passages.length,
          rest: passages,
          statements: 0,
          findings: [],
          given: [],
        }));
      }
      check = await s.loreChecks.change(person, id, (c) => ({ ...c, model }));
    } catch (err) {
      running.delete(id);
      throw err;
    }

    const stop = new AbortController();
    const events = answerWithEvents(reply, () => stop.abort());
    const progress = (c: LoreCheck) =>
      events.send("progress", {
        done: c.passages - c.rest.length,
        passages: c.passages,
        statements: c.statements,
        entries: c.given.length,
      });
    progress(check);
    try {
      await s.loreChecker.run(check, {
        signal: stop.signal,
        rulings: rulingsText(await s.questions.kept(person)),
        onPassage: async (passage, r) => {
          progress(await s.loreChecks.change(person, id, (c) => withPassage(c, passage, r)));
        },
      });
      events.send("done", answer(request, await s.loreChecks.get(person, id)));
    } catch (err) {
      if (err instanceof ApiError) {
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

  /**
   * What the person decided about a finding: `fixed` puts the suggested wording in the text (for
   * an entry, in their unsaved changes), `intended` keeps it quiet from now on, `open` takes
   * either back.
   */
  app.patch("/api/lore/checks/:id/findings/:finding", async (request) => {
    const { id, finding } = FindingParam.parse(request.params);
    const { state } = Change.parse(request.body);
    const person = personOf(request).id;
    const check = await s.loreChecks.get(person, id);
    const f = check.findings.find((x) => x.id === finding);
    if (!f) throw new ApiError("not_found", "That finding is not in the check any more.");
    if (f.state === state) return answer(request, check);

    const swap =
      state === "fixed"
        ? { from: f.anchor, to: f.suggestion }
        : f.state === "fixed"
          ? { from: f.suggestion, to: f.anchor }
          : null;
    const swapped = (text: string): string => {
      const at = swap && swap.from ? placeOf(text, swap.from, f.at) : null;
      if (!swap || !at) {
        throw new ApiError("changed", "These words are not in the text any more. Check it again.");
      }
      return text.slice(0, at.from) + swap.to + text.slice(at.to);
    };
    if (swap) {
      if (swap.to === "") throw new ApiError("invalid", "There is no wording to put in.");
      swapped(check.text);
      if (check.path !== null) {
        if (!roleAtLeast(request.project!.role, "writer") || !isEditable(check.path)) {
          throw new ApiError("not_allowed", "You can read this entry but not change it.");
        }
        await s.changer.apply(
          check.path,
          (text) => {
            const { frontmatter, body } = splitFrontmatter(text);
            return (frontmatter ?? "") + swapped(body);
          },
          { kind: "lore", ref: `check/${id}`, model: check.model },
        );
      }
    }
    const next = await s.loreChecks.change(person, id, (c) => {
      const path = f.source?.path ?? "";
      const others = c.intended.filter((i) => i.anchor !== f.anchor || i.path !== path);
      return {
        ...c,
        text: swap ? swapped(c.text) : c.text,
        findings: c.findings.map((x) => (x.id === finding ? { ...x, state } : x)),
        intended: state === "intended" ? [...others, { anchor: f.anchor, path }] : others,
      };
    });
    return answer(request, next);
  });

  app.delete("/api/lore/checks/:id", async (request) => {
    await s.loreChecks.remove(personOf(request).id, IdParam.parse(request.params).id);
    return { ok: true as const };
  });
}
