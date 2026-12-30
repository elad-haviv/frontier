/** Stage 89: names in other languages, seen from the language: which entries have one in it. */
import { type LanguagesResponse, type NamesInResponse, VaultPath } from "@frontier/schema";
import {
  isInAppendix,
  isNote,
  LANGUAGE_TYPE,
  languageName,
  readFields,
  readTranslations,
  stem,
  typeFromFolder,
} from "@frontier/vault";
import { z } from "zod";
import type { Services } from "../app.js";
import { overlay } from "../entries/overlay.js";
import type { IndexedLink } from "../index/build.js";
import type { RouteApp } from "../projects/facade.js";

export function translationRoutes(app: RouteApp, s: Services): void {
  /** Every entry with its names in other languages, the person's own unsaved changes on top. */
  async function* entries() {
    const drafts = new Map(
      s.drafts
        .list()
        .filter((d) => isNote(d.path) && !d.binary)
        .map((d) => [d.path, d]),
    );
    for (const note of s.index.allNotes()) {
      if (drafts.has(note.path) || isInAppendix(note.path)) continue;
      yield {
        path: note.path,
        type: note.fields.type,
        items: note.translations,
        links: () => note.links,
      };
    }
    for (const draft of drafts.values()) {
      if (draft.kind === "delete" || isInAppendix(draft.path)) continue;
      // An unsaved change cleared meanwhile has no text; the next read sees the saved entry.
      const text = await s.drafts.text(draft.id).catch(() => null);
      if (text === null) continue;
      const { items } = readTranslations(text);
      const links = (): IndexedLink[] => {
        const { added, removed } = overlay(s);
        return s.index.analyse(draft.path, text, added, removed).links;
      };
      yield { path: draft.path, type: readFields(text).type, items, links };
    }
  }

  app.get("/api/entries/names-in", async (request): Promise<NamesInResponse> => {
    const { path, word } = z
      .union([
        z.object({ path: VaultPath, word: z.undefined() }),
        z.object({ word: z.string().trim().min(1).max(200), path: z.undefined() }),
      ])
      .parse(request.query);
    const names: NamesInResponse["names"] = [];
    for await (const entry of entries()) {
      if (entry.items.length === 0) continue;
      const here = new Set(
        path === undefined
          ? entry.items
              .filter((t) => languageName(t.in).toLowerCase() === word.toLowerCase())
              .map((t) => t.in)
          : entry
              .links()
              .filter((l) => l.resolution.kind === "note" && l.resolution.path === path)
              .map((l) => l.link.raw),
      );
      for (const t of entry.items) {
        if (!here.has(t.in)) continue;
        names.push({
          path: entry.path,
          title: stem(entry.path),
          name: t.name,
          ...(t.means ? { means: t.means } : {}),
        });
      }
    }
    names.sort((a, b) => a.name.localeCompare(b.name) || a.title.localeCompare(b.title));
    return { names };
  });

  app.get("/api/languages", async (): Promise<LanguagesResponse> => {
    const used = new Map<string, { as: string; count: number }>();
    const schema = s.index.schema;
    const typed: LanguagesResponse["entries"] = [];
    for await (const entry of entries()) {
      const type = entry.type ?? typeFromFolder(schema, entry.path);
      if (type?.toLowerCase() === LANGUAGE_TYPE) {
        typed.push({ path: entry.path, title: stem(entry.path) });
      }
      for (const t of entry.items) {
        const key = languageName(t.in).toLowerCase();
        const known = used.get(key) ?? { as: t.in, count: 0 };
        // A language written both as a word and as a link is offered as the link.
        if (t.in.startsWith("[[")) known.as = t.in;
        known.count += 1;
        used.set(key, known);
      }
    }
    return {
      languages: [...used.values()].sort((a, b) => b.count - a.count).map((l) => l.as),
      entries: typed.sort((a, b) => a.title.localeCompare(b.title)),
    };
  });
}
