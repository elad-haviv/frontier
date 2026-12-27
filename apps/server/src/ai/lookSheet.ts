/**
 * Stage 81b: what a model does for a look sheet and a picture prompt. It drafts a sheet from the
 * entry, and it turns a passage into the parts of a prompt that no sheet holds. It saves nothing
 * and decides nothing: a line it gives as a quote counts as "from the lore" only when the entry
 * holds it word for word, and everything else comes back marked improvised for the author to keep,
 * change or drop. A finished picture is never read back into a sheet.
 */
import {
  type LookDraft,
  LOOK_LINE_MAX,
  type SceneParts,
  type SceneRequest,
} from "@frontier/schema";
import { isInAppendix, isNote, splitFrontmatter } from "@frontier/vault";
import { z } from "zod";
import { ApiError } from "../errors.js";
import { newId } from "../studio/store.js";
import { type LoreDeps, plainForQuotes } from "./lore.js";

export const SHEET_INSTRUCTIONS = [
  "You read one entry of an author's fictional world and list how its subject looks, for an artist.",
  "Give only what can be seen: size, shape, colour, material, clothing, marks, posture, light it gives off.",
  "Each line is one short quote copied from the entry word for word, never reworded or joined.",
  "Leave out history, feelings, names of other things and anything that cannot be drawn.",
  'Then list, as "gaps", up to six things an artist must know that the entry never says,',
  'each a few words such as "the colour of its eyes". Do not answer the gaps and do not invent a look.',
  'Answer as JSON: {"lines":[{"quote":"…"}],"gaps":["…"]}.',
].join("\n");

export const SCENE_INSTRUCTIONS = [
  "You turn a passage of an author's story into the parts of a picture prompt.",
  "How the subjects look is already settled on their look sheets: do not describe them again.",
  'Give four short parts, each one sentence at most: "action" (what happens in the one moment drawn),',
  '"setting" (where and when), "camera" (framing and angle), "light".',
  "Use only what the passage says. Where it says nothing, give an empty text; never invent lore.",
  'Answer as JSON: {"action":"…","setting":"…","camera":"…","light":"…"}.',
].join("\n");

const text = { type: "string" };
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const DRAFT = {
  name: "look_sheet",
  check: z.object({
    lines: z.array(z.object({ quote: z.string() })).default([]),
    gaps: z.array(z.string()).default([]),
  }),
  json: object({
    lines: { type: "array", items: object({ quote: text }) },
    gaps: { type: "array", items: text },
  }),
};
const SCENE = {
  name: "scene_parts",
  check: z.object({
    action: z.string().default(""),
    setting: z.string().default(""),
    camera: z.string().default(""),
    light: z.string().default(""),
  }),
  json: object({ action: text, setting: text, camera: text, light: text }),
};

const one = (text: string) => text.trim().replace(/\s*\n+\s*/g, " ");

/** Whether the entry holds a line word for word, as quotes are compared. */
export function inEntry(text: string, quote: string): boolean {
  const q = plainForQuotes(quote).trim();
  return q !== "" && plainForQuotes(splitFrontmatter(text).body).includes(q);
}

export class LookWriter {
  constructor(private readonly d: LoreDeps) {}

  /** The entry a sheet is of: published lore the AI may read. */
  private entry(path: string): { title: string; text: string } {
    const note = this.d.index.note(path);
    if (!note || !isNote(path) || isInAppendix(path)) {
      throw new ApiError("not_found", "That entry is not in the library.");
    }
    if (!this.d.mayRead(path)) {
      throw new ApiError("invalid", "The AI may not read that entry yet.");
    }
    return { title: note.title, text: note.text };
  }

  private async model(): Promise<string> {
    const model = await this.d.provider.chosenModel("conversation", "look sheets");
    await this.d.provider.assertCanRun("conversation", "look sheets");
    return model;
  }

  /** Drafts a sheet's lines and gaps from the entry. Nothing is saved. */
  async draft(path: string, signal?: AbortSignal): Promise<LookDraft> {
    const { title, text } = this.entry(path);
    const body = splitFrontmatter(text).body.trim();
    if (plainForQuotes(body).length < 40) {
      throw new ApiError("invalid", "The entry says too little to draft a look sheet from.");
    }
    const answer = await this.d.provider.complete({
      task: "conversation",
      model: await this.model(),
      entry: path,
      timeoutMs: 120_000,
      ...(signal ? { signal } : {}),
      system: SHEET_INSTRUCTIONS,
      user: [`=== Look sheet for: ${title}`, "", body, "=== End"].join("\n"),
      schema: DRAFT,
      maxTokens: 3000,
    });
    const seen = new Set<string>();
    const lines: LookDraft["lines"] = [];
    let unquoted = 0;
    for (const l of answer.lines) {
      const quote = one(l.quote).slice(0, LOOK_LINE_MAX);
      const key = plainForQuotes(quote).toLowerCase();
      if (quote.length < 3 || seen.has(key)) continue;
      seen.add(key);
      const held = inEntry(text, quote);
      if (!held) unquoted += 1;
      lines.push({ id: newId(), text: quote, source: held ? "lore" : "improvised", variant: null });
      if (lines.length === 24) break;
    }
    const gaps = [...new Set(answer.gaps.map(one).filter((g) => g.length > 2))]
      .slice(0, 6)
      .map((g) => ({ text: g.slice(0, 200), left: false }));
    return { lines, gaps, unquoted };
  }

  /** The parts of a prompt that come from a passage, not from a sheet. */
  async scene(input: SceneRequest, signal?: AbortSignal): Promise<SceneParts> {
    const names = input.paths
      .map((p) => this.d.index.note(p)?.title)
      .filter((t): t is string => t !== undefined);
    const answer = await this.d.provider.complete({
      task: "conversation",
      model: await this.model(),
      entry: "studio:scene",
      timeoutMs: 120_000,
      ...(signal ? { signal } : {}),
      system: SCENE_INSTRUCTIONS,
      user: [
        names.length ? `Subjects with a look sheet: ${names.join(", ")}` : "",
        "=== Passage for a picture",
        input.passage,
        "=== End",
      ]
        .filter(Boolean)
        .join("\n"),
      schema: SCENE,
      maxTokens: 800,
    });
    return {
      action: one(answer.action).slice(0, 400),
      setting: one(answer.setting).slice(0, 400),
      camera: one(answer.camera).slice(0, 400),
      light: one(answer.light).slice(0, 400),
    };
  }
}
