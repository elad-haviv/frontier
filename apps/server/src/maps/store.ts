/**
 * Maps: read from the vault and from the author's drafts, and written as drafts. A map reaches
 * `main` only through Publish, like a note.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  type DraftRecord,
  makeId,
  MAP_FOLDER,
  type MapFile,
  mapIdOf,
  mapPath,
  parseMap,
  repairGroups,
  serialiseMap,
  withMapIds,
} from "@frontier/schema";
import { basename, isImage, isNote, makeEntryId, readFields, stem } from "@frontier/vault";
import sharp from "sharp";
import type { EntryChanger } from "../entries/change.js";
import { ApiError } from "../errors.js";
import type { GitGateway } from "../git/gateway.js";
import type { VaultIndex } from "../index/build.js";
import { type DraftStore, keepOtherSide, keptOf } from "../state/drafts.js";

export type MapState = "published" | "unpublished" | "new";

export interface LoadedMap {
  map: MapFile;
  /** The draft's revision; 0 when the map has no draft. */
  revision: number;
  state: MapState;
}

/**
 * A place on another map whose "Map of this place" is a map (stage 41): the map it is on, the
 * feature or group, and its shapes there (a marker's point, a zone's or path's points, one for
 * each piece of a group). On a flat map, where that map itself lies on globes, one level up.
 */
export interface PlacedOn {
  map: { id: string; title: string; space: MapFile["space"] };
  feature: { id: string; kind: "marker" | "zone" | "path" | "group"; name: string | null };
  shapes: { points: [number, number][]; curve: boolean; closed: boolean }[];
  placedOn?: PlacedOn[];
}

export interface MapStoreDeps {
  vaultDir: string;
  iconFolder: string;
  git: GitGateway;
  index: VaultIndex;
  drafts: DraftStore;
  changer: EntryChanger;
}

export class MapStore {
  private published = new Map<string, MapFile>();
  /** Map files in the vault that cannot be read, with the reason. */
  problems: { path: string; message: string }[] = [];

  constructor(private readonly d: MapStoreDeps) {}

  /** Reads every map file from the working copy. Called after each fetch. */
  refresh(): void {
    this.published.clear();
    this.problems = [];
    const dir = join(this.d.vaultDir, MAP_FOLDER);
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir).sort()) {
      const path = `${MAP_FOLDER}/${name}`;
      const id = mapIdOf(path);
      if (id === null) continue;
      const parsed = parseMap(readFileSync(join(dir, name), "utf8"));
      if (!parsed.ok) this.problems.push({ path, message: parsed.message });
      else if (parsed.map.id !== id) {
        this.problems.push({ path, message: "The id inside does not match the file's name." });
      } else this.published.set(id, parsed.map);
    }
  }

  /** The text of a map as it is on `main`, or null. */
  publishedText(path: string): string | null {
    const full = join(this.d.vaultDir, path);
    return mapIdOf(path) !== null && existsSync(full) ? readFileSync(full, "utf8") : null;
  }

  private draftOf(id: string): DraftRecord | undefined {
    return this.d.drafts.byPath(mapPath(id));
  }

  /**
   * When the map last changed: its draft's last save, or else the time its file was last written
   * in the vault (when it was last brought up to date from the library). Null when unknown.
   */
  editedAt(id: string): string | null {
    const draft = this.draftOf(id);
    if (draft) return draft.updatedAt;
    try {
      return statSync(join(this.d.vaultDir, mapPath(id))).mtime.toISOString();
    } catch {
      return null;
    }
  }

  /**
   * Whether a map exists as the author sees it, without reading it: a draft that is not a deletion,
   * or else a published file. For the pins, which ask about many at once.
   */
  exists(id: string): boolean {
    const draft = this.draftOf(id);
    if (draft) return draft.kind !== "delete";
    return this.published.has(id);
  }

  /** The map as the author sees it: his draft, or else what is published. */
  async get(id: string): Promise<LoadedMap | null> {
    const draft = this.draftOf(id);
    const published = this.published.get(id);
    if (draft) {
      if (draft.kind === "delete") return null;
      const parsed = parseMap(await this.d.drafts.text(draft.id));
      if (parsed.ok) {
        return {
          map: parsed.map,
          revision: draft.revision,
          state: published ? "unpublished" : "new",
        };
      }
    }
    return published ? { map: published, revision: 0, state: "published" } : null;
  }

  /** As `get`, with the blob of the library file, which a save sends back to say where it started. */
  async open(id: string): Promise<(LoadedMap & { blob: string }) | null> {
    const loaded = await this.get(id);
    if (!loaded) return null;
    return { ...loaded, blob: (await this.d.git.blobHash(mapPath(id))) ?? "" };
  }

  async list(): Promise<LoadedMap[]> {
    const ids = new Set(this.published.keys());
    for (const draft of this.d.drafts.list()) {
      const id = mapIdOf(draft.path);
      if (id) ids.add(id);
    }
    const out: LoadedMap[] = [];
    for (const id of ids) {
      const loaded = await this.get(id);
      if (loaded) out.push(loaded);
    }
    return out.sort((a, b) => a.map.title.localeCompare(b.map.title));
  }

  /** The bytes of an image in the vault or uploaded and not yet published. */
  private async imageBytes(path: string): Promise<Buffer> {
    if (isImage(path)) {
      if (this.d.index.hasFile(path)) return readFileSync(join(this.d.vaultDir, path));
      const draft = this.d.drafts.byPath(path);
      if (draft?.binary) return this.d.drafts.bytes(draft.id);
    }
    throw new ApiError("invalid", `There is no image at "${path}".`);
  }

  async create(input: {
    title: string;
    kind: "sphere" | "flat" | "stars" | "system";
    image?: string | undefined;
  }): Promise<string> {
    let id = makeEntryId(randomBytes);
    while ((await this.get(id)) !== null) id = makeEntryId(randomBytes);
    let map: MapFile;
    if (input.kind === "stars") {
      // Open space needs no image: places are given by three numbers.
      map = {
        version: 1,
        id,
        title: input.title,
        space: { kind: "stars", unit: "ly" },
        images: [],
        markerSets: [],
        layers: [
          {
            id: makeEntryId(randomBytes),
            name: "Stars",
            visible: true,
            color: "#f2d28a",
            look: "dot",
          },
          {
            id: makeEntryId(randomBytes),
            name: "Stations and ports",
            visible: true,
            color: "#fbf7f0",
            look: "pin",
          },
        ],
        features: [],
      };
    } else if (input.kind === "system") {
      // A system model begins with its star at the centre; the rest is added around it.
      map = {
        version: 1,
        id,
        title: input.title,
        space: { kind: "system", unit: "AU" },
        images: [],
        markerSets: [],
        layers: [{ id: makeEntryId(randomBytes), name: "Bodies", visible: true, color: "#f2d28a" }],
        features: [],
      };
      map.features.push({
        id: makeEntryId(randomBytes),
        kind: "marker",
        layer: map.layers[0]!.id,
        at: [0, 0],
        entry: null,
        label: "The star",
        icon: null,
        child: null,
        body: { type: "star", a: 0, mass: 1 },
      });
    } else {
      if (!input.image) throw new ApiError("invalid", "A map of this kind needs an image.");
      let size: { width?: number | undefined; height?: number | undefined };
      try {
        size = await sharp(await this.imageBytes(input.image)).metadata();
      } catch (err) {
        if (err instanceof ApiError) throw err;
        throw new ApiError("invalid", "This image cannot be read.");
      }
      const width = size.width ?? 1000;
      const height = size.height ?? 1000;
      map = {
        version: 1,
        id,
        title: input.title,
        space:
          input.kind === "sphere"
            ? { kind: "sphere", radius: null, unit: "km" }
            : { kind: "flat", width, height, scale: null, unit: "km" },
        images: [
          {
            id: makeEntryId(randomBytes),
            name: stem(basename(input.image)),
            path: input.image,
            extent: input.kind === "sphere" ? [-180, -90, 180, 90] : [0, 0, width, height],
            visible: true,
          },
        ],
        markerSets: this.markerSets().map((s) => s.name),
        layers: [{ id: makeEntryId(randomBytes), name: "Places", visible: true, color: "#9a3b1f" }],
        features: [],
      };
    }
    await this.d.drafts.saveFrom({
      id: makeId(randomBytes),
      path: mapPath(id),
      kind: "create",
      content: serialiseMap(map),
      baseBlob: "",
      lineEnding: "lf",
    });
    return id;
  }

  /**
   * Saves the whole map as a draft. `link` names entries by path for features that should carry
   * their id; an entry without an id gets one, written into a draft of the entry.
   */
  async save(
    id: string,
    input: MapFile,
    revision: number,
    link: { feature: string; path: string }[] = [],
    sent: {
      baseBlob?: string | undefined;
      op?: string | undefined;
      clashes?: string[] | undefined;
    } = {},
  ): Promise<{
    map: MapFile;
    revision: number;
    unlinked: { feature: string; reason: string }[];
    kept?: string;
  }> {
    if (input.id !== id) throw new ApiError("invalid", "The map's id cannot be changed.");
    const path = mapPath(id);
    const draft = this.draftOf(id);
    // A repeat of the last accepted send: what it stored is the answer.
    if (draft && sent.op !== undefined && draft.lastOp === sent.op) {
      const parsed = parseMap(await this.d.drafts.text(draft.id));
      if (parsed.ok) {
        return {
          map: parsed.map,
          revision: draft.revision,
          unlinked: [],
          ...keptOf(this.d.drafts, draft.id, sent.clashes),
        };
      }
    }
    const published = this.published.has(id);
    if (!draft && !published) throw new ApiError("not_found", "There is no such map.");
    if (draft?.kind === "delete") {
      throw new ApiError("not_allowed", "This map is marked for deletion.");
    }
    const stale = () =>
      new ApiError(
        "stale_revision",
        "This map was changed from another device. The two are being merged.",
        draft ? { id: draft.id } : {},
      );
    if (draft && revision !== draft.revision) throw stale();
    // A save for a map without a draft starts one: its draft was saved as a version or discarded.
    // When the device says which file it started from and the library has moved on since, it
    // merges with the library's copy first. Without that, as from an older build, it starts one
    // whatever revision the page last saw.
    if (!draft && revision > 0 && sent.baseBlob !== undefined) {
      if (sent.baseBlob !== ((await this.d.git.blobHash(path)) ?? "")) throw stale();
    }

    const unlinked: { feature: string; reason: string }[] = [];
    const features = [...input.features];
    // A group is linked to its entry as a feature is; the two never share an id.
    const groups = [...(input.groups ?? [])];
    for (const { feature, path: entryPath } of link) {
      const list: { id: string; entry: string | null }[] = features.some((f) => f.id === feature)
        ? features
        : groups;
      const at = list.findIndex((f) => f.id === feature);
      if (at === -1) continue;
      try {
        if (!isNote(entryPath)) throw new ApiError("invalid", "Only an entry can be linked.");
        list[at] = { ...list[at]!, entry: await this.d.changer.ensureId(entryPath) };
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        list[at] = { ...list[at]!, entry: null };
        unlinked.push({ feature, reason: err.message });
      }
    }
    // Memberships that name no group, or one in another layer, are cleared, never refused.
    const map = repairGroups({ ...input, features, ...(groups.length > 0 ? { groups } : {}) });
    const text = serialiseMap(map);
    // The device merged items both sides changed and kept its own: the side it replaces is kept
    // beside the draft, made first from the library's copy when there is none.
    const other = sent.clashes?.length
      ? await keepOtherSide(this.d.drafts, draft, sent.clashes, async () => ({
          path,
          text: this.publishedText(path) ?? "",
          blob: (await this.d.git.blobHash(path)) ?? "",
        }))
      : draft;
    const record = other
      ? await this.d.drafts.serverChange(other.id, text, { op: sent.op })
      : await this.d.drafts.saveFrom({
          id: makeId(randomBytes),
          path,
          kind: "edit",
          content: text,
          baseBlob: (await this.d.git.blobHash(path)) ?? "",
          lineEnding: "lf",
          op: sent.op,
        });
    return {
      map,
      revision: record.revision,
      unlinked,
      ...(sent.clashes?.length ? { kept: record.id } : {}),
    };
  }

  /** Marks a published map for deletion, or throws away a map that was never published. */
  async remove(id: string): Promise<void> {
    const draft = this.draftOf(id);
    if (draft) await this.d.drafts.discard(draft.id);
    if (!this.published.has(id)) {
      if (!draft) throw new ApiError("not_found", "There is no such map.");
      return;
    }
    const path = mapPath(id);
    await this.d.drafts.saveFrom({
      id: makeId(randomBytes),
      path,
      kind: "delete",
      content: "",
      baseBlob: (await this.d.git.blobHash(path)) ?? "",
      lineEnding: "lf",
    });
  }

  /**
   * Deletes several maps as one change (stage 39). Every id must name a map, or nothing is
   * deleted. Maps lying under them stay, as they do when one is deleted.
   */
  async removeMany(ids: string[]): Promise<void> {
    for (const id of ids) {
      if (!this.exists(id)) throw new ApiError("not_found", "There is no such map.");
    }
    for (const id of new Set(ids)) await this.remove(id);
  }

  /**
   * Makes a copy of a map (stage 39): everything in it, its features, layers, styles, links to
   * entries, tags, terrain and the map it lies under; the images are shared, not copied. With
   * `withUnder`, the maps lying under it are copied too, at every depth, and the copies lie under
   * the copy. Each copy is a new map, not yet published. Answers the new ids, the copy first.
   */
  async duplicate(
    id: string,
    title: string,
    withUnder: boolean,
  ): Promise<{ id: string; under: string[] }> {
    const source = await this.get(id);
    if (!source) throw new ApiError("not_found", "There is no such map.");
    const all = await this.list();
    const copied: MapFile[] = [source.map];
    if (withUnder) {
      // The maps below, level by level, each once.
      const seen = new Set([id]);
      let level = [id];
      while (level.length > 0) {
        const next = all.filter(
          (m) => m.map.under != null && level.includes(m.map.under) && !seen.has(m.map.id),
        );
        for (const m of next) seen.add(m.map.id);
        copied.push(...next.map((m) => m.map));
        level = next.map((m) => m.map.id);
      }
    }
    const taken = new Set(all.map((m) => m.map.id));
    const ids = new Map<string, string>();
    for (const m of copied) {
      let fresh = makeEntryId(randomBytes);
      while (taken.has(fresh) || this.exists(fresh)) fresh = makeEntryId(randomBytes);
      taken.add(fresh);
      ids.set(m.id, fresh);
    }
    for (const m of copied) {
      const copy = withMapIds(
        { ...m, id: ids.get(m.id)!, ...(m === source.map ? { title } : {}) },
        ids,
      );
      await this.d.drafts.saveFrom({
        id: makeId(randomBytes),
        path: mapPath(copy.id),
        kind: "create",
        content: serialiseMap(copy),
        baseBlob: "",
        lineEnding: "lf",
      });
    }
    const made = copied.map((m) => ids.get(m.id)!);
    return { id: made[0]!, under: made.slice(1) };
  }

  /** Settles a map that changed here and in the vault in ways that cannot be merged. */
  async resolve(id: string, keep: "mine" | "theirs"): Promise<void> {
    const draft = this.draftOf(id);
    if (!draft) throw new ApiError("not_found", "This map has no unpublished change.");
    if (keep === "theirs") {
      await this.d.drafts.discard(draft.id);
      return;
    }
    const path = mapPath(id);
    await this.d.drafts.rebase(
      draft.id,
      await this.d.drafts.text(draft.id),
      (await this.d.git.blobHash(path)) ?? "",
      true,
    );
  }

  /** Every folder directly under the icon folder is a marker set. */
  markerSets(): { name: string; icons: { name: string; path: string }[] }[] {
    const prefix = this.d.iconFolder + "/";
    const sets = new Map<string, { name: string; path: string }[]>();
    for (const file of this.d.index.files) {
      if (!file.startsWith(prefix) || !isImage(file)) continue;
      const rest = file.slice(prefix.length).split("/");
      // Images directly in the icon folder form a set named after the folder itself.
      const set = rest.length === 1 ? basename(this.d.iconFolder) : rest[0]!;
      if (rest.length > 2) continue;
      const list = sets.get(set) ?? [];
      list.push({ name: stem(rest[rest.length - 1]!), path: file });
      sets.set(set, list);
    }
    return [...sets]
      .map(([name, icons]) => ({ name, icons: icons.sort((a, b) => a.name.localeCompare(b.name)) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * The path of the entry with this id: among the published entries, and then among the drafts,
   * so an id that was just written is found before it is published.
   */
  async entryPath(id: string): Promise<string | null> {
    const published = this.d.index.byId(id);
    if (published) return published;
    for (const draft of this.d.drafts.list()) {
      if (draft.binary || draft.kind === "delete" || !isNote(draft.path)) continue;
      if (readFields(await this.d.drafts.text(draft.id)).id === id) return draft.path;
    }
    return null;
  }

  /** The id an entry carries, in its draft or else as published. */
  async entryId(path: string): Promise<string | null> {
    const text = await this.d.changer.text(path);
    return text === null ? null : readFields(text).id;
  }

  /**
   * The places, on globes and flat maps, drafts included, whose "Map of this place" is this map,
   * the maps by title. For a place on a flat map, that map's own places on globes are added, so a
   * city map inside a region map that is on a globe can be followed up to the globe.
   */
  async placesOf(id: string, depth = 0): Promise<PlacedOn[]> {
    const out: PlacedOn[] = [];
    for (const { map } of await this.list()) {
      const space = map.space;
      if (map.id === id || (space.kind !== "sphere" && space.kind !== "flat")) continue;
      const shapeOf = (f: MapFile["features"][number]): PlacedOn["shapes"][number] | null =>
        f.kind === "marker"
          ? { points: [f.at], curve: false, closed: false }
          : f.kind === "zone" || f.kind === "path"
            ? { points: f.points, curve: f.curve === "smooth", closed: f.kind === "zone" }
            : null;
      const name = async (f: { label: string | null; entry: string | null }) => {
        if (f.label) return f.label;
        const path = f.entry ? await this.entryPath(f.entry) : null;
        return path ? stem(path) : null;
      };
      const places: PlacedOn[] = [];
      for (const f of map.features) {
        const shape = f.child === id ? shapeOf(f) : null;
        if (!shape) continue;
        const kind = f.kind as "marker" | "zone" | "path";
        places.push({
          map: { id: map.id, title: map.title, space },
          feature: { id: f.id, kind, name: await name(f) },
          shapes: [shape],
        });
      }
      for (const g of map.groups ?? []) {
        if (g.child !== id) continue;
        const shapes = map.features.filter((f) => f.group === g.id).map(shapeOf);
        places.push({
          map: { id: map.id, title: map.title, space },
          feature: { id: g.id, kind: "group", name: await name(g) },
          shapes: shapes.filter((s) => s !== null),
        });
      }
      if (space.kind === "flat" && places.length > 0) {
        // One level up only: a city map in a region map on a globe.
        const above = depth === 0 ? await this.placesOf(map.id, 1) : [];
        const onGlobes = above.filter((p) => p.map.space.kind === "sphere");
        for (const p of places) p.placedOn = onGlobes;
      }
      out.push(...places);
    }
    return out;
  }

  /** The maps, drafts included, that have a feature for this entry id. */
  async mapsFor(entryId: string): Promise<{ id: string; title: string; feature: string }[]> {
    const out: { id: string; title: string; feature: string }[] = [];
    for (const { map } of await this.list()) {
      const feature = map.features.find((f) => f.entry === entryId);
      if (feature) out.push({ id: map.id, title: map.title, feature: feature.id });
    }
    return out;
  }
}
