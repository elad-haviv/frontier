/**
 * The tools for names in other languages (stage 89): the languages in use, the names in one of
 * them, and an entry's own names. An entry's names are changed one by one, so an app never has to
 * write the whole list back and lose a name on the way.
 */
import type { LanguagesResponse, NamesInResponse, SwitcherResponse } from "@frontier/schema";
import { languageName, readTranslations, setTranslations } from "@frontier/vault";
import { z } from "zod/v4";
import { pickProject, ToolError, type Tool, type ToolContext, type ToolProject } from "./tools.js";
import { asEntryPath, done, readEntry, saveText, writable } from "./writeTools.js";

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");

const languageArg = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .describe(
    'The language: the name or path of its entry, such as "Common Nirani", or a plain word for one with no entry, such as "Hebrew".',
  );

/** A language as an app named it: how a name's `in` is written, and its entry when it has one. */
async function findLanguage(
  ctx: ToolContext,
  p: ToolProject,
  asked: string,
): Promise<{ as: string; path: string | null }> {
  const linked = /^\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]$/.exec(asked);
  const want = (linked?.[1] ?? asked).trim().replace(/\.md$/i, "");
  const { results } = (await ctx.call(p, "GET", "/switcher", {
    query: { q: want.split("/").pop()! },
  })) as SwitcherResponse;
  const key = want.toLowerCase();
  const isPath = want.includes("/");
  const found = results.filter(
    (r) =>
      !r.alias &&
      (isPath ? r.path.replace(/\.md$/i, "").toLowerCase() : r.title.toLowerCase()) === key,
  );
  if (found.length > 1) {
    throw new ToolError(
      `More than one entry is called "${want}": ${found.map((r) => r.path).join(", ")}. Give the path.`,
    );
  }
  const hit = found[0];
  if (hit) {
    const target = hit.shared ? hit.path.replace(/\.md$/i, "") : hit.title;
    return { as: linked ? asked : `[[${target}]]`, path: hit.path };
  }
  if (isPath) throw new ToolError(`There is no entry "${want}".`);
  return { as: asked, path: null };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Whether two ways of writing a language, a link or a word, name the same one. */
const sameLanguage = (a: string, b: string) => same(languageName(a), languageName(b));

export const NAME_TOOLS: Tool[] = [
  {
    name: "list_languages",
    title: "Languages",
    description:
      "The languages entries have names in, the most used first ([[Name]] is a language with its own entry, a plain word one without), and the entries of the type language.",
    input: z.object({ project: projectArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const r = (await ctx.call(p, "GET", "/languages")) as LanguagesResponse;
      return { inUse: r.languages, languageEntries: r.entries };
    },
  },
  {
    name: "names_in_language",
    title: "Names in a language",
    description:
      "Every entry that has a name in one language: the name, what it means or how it is said, and the entry. Read it before making up a new name in that language.",
    input: z.object({ project: projectArg, language: languageArg }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const { as, path } = await findLanguage(ctx, p, String(args.language));
      const r = (await ctx.call(p, "GET", "/entries/names-in", {
        query: path ? { path } : { word: languageName(as) },
      })) as NamesInResponse;
      return { language: languageName(as), entry: path, names: r.names };
    },
  },
  {
    name: "edit_names",
    title: "Edit names in other languages",
    description:
      "Changes what an entry is called in other languages. `set` adds a name, or corrects the meaning of one it has; `remove` takes names out. Its other names stay as they are. To replace a name, remove the old one and set the new one in the same call.",
    input: z.object({
      project: projectArg,
      path: z.string().min(1).max(400).describe('The entry\'s path, such as "Places/Merrow.md".'),
      set: z
        .array(
          z.object({
            language: languageArg,
            name: z.string().trim().min(1).max(300).describe("What it is called there."),
            means: z
              .string()
              .trim()
              .max(500)
              .optional()
              .describe("What the name means, or how it is said. Empty takes it out."),
          }),
        )
        .max(50)
        .optional(),
      remove: z
        .array(
          z.object({
            language: languageArg,
            name: z
              .string()
              .trim()
              .min(1)
              .max(300)
              .optional()
              .describe("The name to take out; every name in the language if left out."),
          }),
        )
        .max(50)
        .optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readEntry(ctx, p, asEntryPath(String(args.path)));
      if (now.draft?.kind === "delete") throw new ToolError("This entry is about to be deleted.");
      const { items: before, problems } = readTranslations(now.text);
      if (problems.length > 0) {
        throw new ToolError(
          `The names it has cannot all be read, so none were changed: ${problems.join(" ")} Correct \`translations\` with edit_entry first.`,
        );
      }
      let items = before;
      for (const r of (args.remove ?? []) as { language: string; name?: string }[]) {
        const { as } = await findLanguage(ctx, p, r.language);
        const left = items.filter(
          (t) => !(sameLanguage(t.in, as) && (r.name === undefined || same(t.name, r.name))),
        );
        if (left.length === items.length) {
          throw new ToolError(
            `It has no name ${r.name ? `"${r.name}" ` : ""}in ${languageName(as)}. Nothing was changed.`,
          );
        }
        items = left;
      }
      for (const n of (args.set ?? []) as { language: string; name: string; means?: string }[]) {
        const { as } = await findLanguage(ctx, p, n.language);
        const at = items.findIndex((t) => sameLanguage(t.in, as) && same(t.name, n.name));
        const { means: had, ...old } = at < 0 ? { in: as, name: n.name } : items[at]!;
        const means = n.means ?? had;
        const next = { ...old, name: n.name, ...(means ? { means } : {}) };
        items = at < 0 ? [...items, next] : items.with(at, next);
      }
      if (JSON.stringify(items) === JSON.stringify(before)) {
        return "Nothing changed: the entry already has these names.";
      }
      await saveText(ctx, p, now, setTranslations(now.text, items));
      const list = items.map((t) => `${t.name} (${languageName(t.in)})`).join(", ");
      return done(`"${now.path}" is now called: ${list || "nothing in other languages"}.`, p);
    },
  },
];
