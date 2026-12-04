import type { RouteApp } from "../projects/facade.js";
import { type TypeTableResponse, typeNamed } from "@frontier/schema";
import { createResolver, findLinks, isNote, readFields, typeFromFolder } from "@frontier/vault";
import { z } from "zod";
import { overlay } from "../entries/overlay.js";
import { ApiError } from "../errors.js";
import { type TableEntry, typeTable } from "../types/table.js";
import type { Services } from "../app.js";

const Params = z.object({ name: z.string().min(1).max(60) });

/**
 * Stage 36: a type's entries as a table. Every entry of the type as the author sees it (what is
 * published, with his unsaved changes on top; a reader sees what is saved), each with what it
 * writes for the type's properties, its usual dates and the keys only some entries carry.
 */
export function typeTableRoutes(app: RouteApp, s: Services): void {
  app.get("/api/types/:name/entries", async (request): Promise<TypeTableResponse> => {
    const { name } = Params.parse(request.params);
    const type = typeNamed(s.types.file(), name);
    if (!type) throw new ApiError("not_found", `There is no type “${name}”.`);
    const schema = s.index.schema;
    const wanted = type.name.toLowerCase();

    const { added, removed } = overlay(s);
    const drafts = new Map(s.drafts.list().map((d) => [d.path, d]));
    const paths = new Set(s.index.allNotes().map((n) => n.path));
    for (const path of removed) paths.delete(path);
    for (const d of drafts.values()) if (d.kind !== "delete" && isNote(d.path)) paths.add(d.path);

    const entries: TableEntry[] = [];
    for (const path of [...paths].sort()) {
      const draft = drafts.get(path);
      const text =
        draft && draft.kind !== "delete" && !draft.binary
          ? await s.drafts.text(draft.id)
          : (s.index.note(path)?.text ?? null);
      if (text === null) continue;
      const written = readFields(text).type;
      const mine = written ?? typeFromFolder(schema, path);
      if (mine?.toLowerCase() !== wanted) continue;
      entries.push({
        path,
        text,
        typeFrom: written ? "field" : "folder",
        ...(draft ? { draft: true } : {}),
        ...(s.index.readOnly(path) && s.index.note(path) ? { readOnly: true } : {}),
      });
    }

    // Links resolve as the entry page resolves them: over what is published, with drafts laid over.
    const resolver = createResolver([
      ...s.index.files.filter((f) => !removed.includes(f)),
      ...added.filter((f) => !s.index.hasFile(f)),
    ]);
    const resolve = (from: string, link: string): string | null => {
      const found = findLinks(`[[${link}]]`)[0];
      const r = found ? resolver.resolve(found, from) : null;
      return r?.kind === "note" ? r.path : null;
    };
    return typeTable(type, schema.types[type.name]?.folders ?? [], entries, resolve);
  });
}
