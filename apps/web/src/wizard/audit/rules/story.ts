/** Story rules: what the author's statements demand, and the links between the world and the library. */
import { evaluate, statementText, travelWorldOfSurface } from "../../travel/index.ts";
import { finding } from "../helpers.ts";
import type { AuditRule } from "../types.ts";

export const storyFails: AuditRule = {
  id: "story.statement-fails",
  level: "story",
  kind: "story",
  needsSurface: true,
  title: "A story statement that does not hold",
  about:
    "The requirements the author wrote (a desert empire beside a jungle, three weeks by sea) checked on the built world.",
  looksAt: (ctx) => ctx.inputs.story.length > 0,
  check(ctx) {
    const s = ctx.surface;
    if (!s || ctx.inputs.story.length === 0) return [];
    const world = travelWorldOfSurface(s, ctx.inputs);
    if (!world) return [];
    const out = [];
    for (const c of ctx.inputs.story) {
      const v = evaluate(c, world, true);
      if (v.status !== "fails") continue;
      const fix = v.fixes.find((f) => f.patch);
      out.push(
        finding(
          storyFails,
          c.id,
          "warning",
          { level: "story", label: statementText(c) },
          `"${statementText(c)}" does not hold: ${v.summary}.`,
          v.why[0] ?? "The built world does not meet the statement.",
          fix
            ? {
                fix: {
                  id: "bend-statement",
                  label: "Bend the statement",
                  detail: fix.text,
                },
                data: {
                  id: c.id,
                  patch: fix.patch as Record<string, unknown>,
                  bent: fix.bent ?? "",
                },
              }
            : {},
        ),
      );
    }
    return out;
  },
};

export const entryMissing: AuditRule = {
  id: "story.entry-missing",
  level: "story",
  kind: "encyclopedia",
  title: "A linked entry that is gone",
  about: "Places linked to an encyclopedia entry should still have it.",
  looksAt: (ctx) => Object.values(ctx.inputs.featureMeta).some((m) => !!m.entryPath),
  check(ctx) {
    const known = ctx.entryExists;
    if (!known) return [];
    const out = [];
    for (const [id, m] of Object.entries(ctx.inputs.featureMeta)) {
      if (!m.entryPath || known.get(m.entryPath) !== false) continue;
      out.push(
        finding(
          entryMissing,
          id,
          "note",
          { level: "story", label: m.name ?? id },
          `${m.name ?? "A place"} is linked to the entry ${m.entryPath}, which is no longer in the library.`,
          "The world still points at a page that was deleted or moved, so opening the place leads nowhere.",
          {
            fix: {
              id: "unlink-entry",
              label: "Remove the link",
              detail: "Forgets the link; the place keeps its name and note.",
            },
            data: { id },
          },
        ),
      );
    }
    return out;
  },
};

export const STORY_RULES: AuditRule[] = [storyFails, entryMissing];
