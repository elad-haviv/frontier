import type { RouteApp } from "../projects/facade.js";
import {
  ClashKeys,
  Id,
  MapFile,
  mapPath,
  repairJoins,
  VaultPath,
  versionMark,
} from "@frontier/schema";
import { readFrontmatter, stem, typeFromFolder } from "@frontier/vault";
import { z } from "zod";
import { personOf } from "../auth/session.js";
import { ApiError } from "../errors.js";
import type { Services } from "../app.js";
import { mapSaveOptions } from "../maps/packed.js";
import { previewOf } from "../maps/preview.js";

const IdParam = z.object({ id: z.string().regex(/^[a-z0-9]{8}$/) });
const Create = z.object({
  title: z.string().trim().min(1).max(120),
  kind: z.enum(["sphere", "flat", "stars", "system"]),
  /** A star map and a system model are made without one. */
  image: VaultPath.optional(),
});
const Save = z.object({
  map: MapFile,
  revision: z.number().int().min(0),
  link: z.array(z.object({ feature: z.string(), path: VaultPath })).default([]),
  /** The blob of the library file the device started from; absent from an older build. */
  baseBlob: z.string().optional(),
  op: Id.optional(),
  /** The items a merge found changed on both sides (stage 15c): the other side is kept. */
  clashes: ClashKeys.optional(),
});
const Resolve = z.object({ keep: z.enum(["mine", "theirs"]) });
const Duplicate = z.object({
  title: z.string().trim().min(1).max(120),
  /** Copy the maps lying under it as well. */
  withUnder: z.boolean().default(false),
});
const DeleteMany = z.object({ ids: z.array(IdParam.shape.id).min(1).max(500) });

/**
 * The tags the library's entries use, most used first (stage 39): the Tags panel of a map offers
 * them, so "Saltmarsh" means the same on a map and on an entry. Read from the published index,
 * as written in each entry's `tags` (a list, or words in one line), without a leading "#".
 */
export function entryTags(notes: { text: string }[]): string[] {
  const counts = new Map<string, { tag: string; n: number }>();
  for (const note of notes) {
    if (!note.text.startsWith("---")) continue;
    const raw = readFrontmatter(note.text).data?.tags;
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s]+/) : [];
    for (const item of list) {
      if (typeof item !== "string" && typeof item !== "number") continue;
      const tag = String(item).trim().replace(/^#/, "");
      if (!tag) continue;
      const key = tag.toLowerCase();
      const now = counts.get(key) ?? { tag, n: 0 };
      now.n++;
      counts.set(key, now);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.tag.localeCompare(b.tag))
    .map((c) => c.tag);
}

export function mapRoutes(app: RouteApp, s: Services): void {
  const changed = () => s.status.drafts(s.drafts.count(), 0);

  app.get("/api/maps", async (request) => {
    const blobs = await s.git.blobs().catch(() => new Map<string, string>());
    // The person's own pins (stage 39): pinned maps lead on their Maps page.
    const pinned = new Set(await s.pins.paths(personOf(request).id));
    return {
      maps: (await s.maps.list()).map(({ map, state, revision }) => ({
        id: map.id,
        title: map.title,
        /** Its tags, and whether this person has it pinned (stage 39). */
        tags: map.tags ?? [],
        pinned: pinned.has(mapPath(map.id)),
        space: map.space,
        under: map.under ?? null,
        features: map.features.length,
        state,
        /** When it last changed, and a small preview for its card (stage 23). */
        edited: s.maps.editedAt(map.id),
        preview: previewOf(map),
        // What a device holding this map compares, to know whether to read it again.
        v: versionMark(blobs.get(mapPath(map.id)), revision),
      })),
      problems: s.maps.problems,
    };
  });

  /** The tags entries use, for the Tags panel of a map (stage 39). */
  app.get("/api/maps/tags", async () => ({ entries: entryTags(s.index.allNotes()) }));

  app.get("/api/maps/:id", async (request) => {
    const { id } = IdParam.parse(request.params);
    const loaded = await s.maps.open(id);
    if (!loaded) throw new ApiError("not_found", "There is no such map.");
    const entries: Record<string, { path: string; title: string; type?: string }> = {};
    const children: Record<string, string> = {};
    // Groups name their entries and maps of their place as features do.
    for (const f of [...loaded.map.features, ...(loaded.map.groups ?? [])]) {
      if (f.entry && !(f.entry in entries)) {
        const path = await s.maps.entryPath(f.entry);
        if (path) {
          // Its type, for "Select all like this › Same type" (stage 54).
          const type =
            s.index.note(path)?.fields.type ?? typeFromFolder(s.index.schema, path) ?? null;
          entries[f.entry] = { path, title: stem(path), ...(type ? { type } : {}) };
        }
      }
      if (f.child && !(f.child in children)) {
        const child = await s.maps.get(f.child);
        if (child) children[f.child] = child.map.title;
      }
    }
    // Where this map lies on other maps (stage 41): Suggest biomes reads its latitude there.
    const placedOn = await s.maps.placesOf(id);
    return { ...loaded, entries, children, placedOn };
  });

  app.post("/api/maps", async (request) => {
    const id = await s.maps.create(Create.parse(request.body));
    changed();
    return { id };
  });

  app.put("/api/maps/:id", mapSaveOptions, async (request) => {
    const { id } = IdParam.parse(request.params);
    const { map, revision, link, baseBlob, op, clashes } = Save.parse(request.body);
    // A join to a path that is not in the map is not kept.
    const result = await s.maps.save(id, repairJoins(map), revision, link, {
      baseBlob,
      op,
      clashes,
    });
    changed();
    return result;
  });

  app.post("/api/maps/:id/resolve", async (request) => {
    const { id } = IdParam.parse(request.params);
    await s.maps.resolve(id, Resolve.parse(request.body).keep);
    changed();
    return { ok: true as const };
  });

  /** A copy of a map, and of the maps under it when asked (stage 39). */
  app.post("/api/maps/:id/duplicate", async (request) => {
    const { id } = IdParam.parse(request.params);
    const { title, withUnder } = Duplicate.parse(request.body);
    const made = await s.maps.duplicate(id, title, withUnder);
    changed();
    return made;
  });

  /** Several maps deleted as one change (stage 39). */
  app.post("/api/maps/delete", async (request) => {
    const { ids } = DeleteMany.parse(request.body);
    await s.maps.removeMany(ids);
    changed();
    return { ok: true as const };
  });

  app.delete("/api/maps/:id", async (request) => {
    const { id } = IdParam.parse(request.params);
    await s.maps.remove(id);
    changed();
    return { ok: true as const };
  });

  app.get("/api/marker-sets", async () => ({ sets: s.maps.markerSets() }));
}
