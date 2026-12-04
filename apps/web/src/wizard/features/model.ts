/**
 * The features panel's model, pure: the places of the world as rows (those the stages made and
 * those the author placed), grouped by kind, and the edits that rename, move, lock, hide, add and
 * name them. Every change is a function of the inputs draft, so the screen runs it through
 * `session.edit` and it is one undoable step.
 *
 * Names, notes and encyclopedia links hang on the feature's stable id in `inputs.featureMeta`, so
 * they survive a re-run. A hidden feature is a `feature-delete` edit; restoring takes it back out.
 */
import {
  type EditOp,
  type Feature,
  type StageId,
  type UserFeature,
  type Vec3,
  type WorldInputs,
  featureAnchor,
  featureId,
  lockFeature,
} from "../core/index.ts";
import { CIV_KINDS } from "../stages/civ/features.ts";
import { LANDMARK_KINDS } from "../stages/landmarks.ts";
import { SPECIES_KINDS, SPECIES_KIND_WORDS, isSpeciesKind } from "../stages/lifeIds.ts";
import { DEPOSIT_KINDS } from "../stages/resources.ts";
import { civDescribe, hasCivFacts, isHistoryKind } from "./civ.ts";
import { makeName } from "./names.ts";

/** How each kind of place reads, for the groups and the one-line label. */
export const KIND_WORDS: Record<string, { singular: string; plural: string }> = {
  peak: { singular: "Peak", plural: "Peaks" },
  river: { singular: "River", plural: "Rivers" },
  lake: { singular: "Lake", plural: "Lakes" },
  spring: { singular: "Spring", plural: "Springs" },
  delta: { singular: "Delta", plural: "Deltas" },
  ...LANDMARK_KINDS,
  ...Object.fromEntries(
    Object.entries(DEPOSIT_KINDS).map(([k, v]) => [k, { singular: v.singular, plural: v.plural }]),
  ),
  ...SPECIES_KIND_WORDS,
  ...CIV_KINDS,
  landmark: { singular: "Landmark", plural: "Landmarks" },
  custom: { singular: "Place", plural: "Places" },
};

export const kindWords = (kind: string): { singular: string; plural: string } => {
  const known = KIND_WORDS[kind];
  if (known) return known;
  const s = kind.charAt(0).toUpperCase() + kind.slice(1).replace(/-/g, " ");
  return { singular: s, plural: `${s}s` };
};

/** The order the groups are listed in: the author's own kinds, settlements, landmarks, then the rest. */
const KIND_ORDER = [
  "state",
  "people",
  "culture",
  "religion",
  "holy-site",
  "settlement",
  "road",
  "sea-lane",
  "portal",
  "landmark",
  "custom",
  ...Object.keys(LANDMARK_KINDS),
  ...Object.keys(DEPOSIT_KINDS),
  ...SPECIES_KINDS,
  "peak",
  "lake",
  "river",
  "delta",
  "spring",
];

/** The kinds the author can add by hand. */
export const USER_KINDS = ["landmark", "settlement", "custom"] as const;
export type UserKind = (typeof USER_KINDS)[number];

/** What a place is called in a list: its name, or "Unnamed" and what is known of it. */
export function listLabel(row: Pick<FeatureRow, "name" | "kind" | "label">): string {
  if (row.name) return row.name;
  const base = kindWords(row.kind).singular;
  const rest = row.label.startsWith(`${base}, `) ? row.label.slice(base.length + 2) : "";
  return rest ? `Unnamed · ${rest}` : "Unnamed";
}

/**
 * What the picked place's detail line says: its kind and numbers, and why it is there. A deposit
 * leads with how rich it is and what it holds ("Rich metal ores · a mountain belt cut open by
 * rivers"); a settlement says what it was sited for.
 */
export function detailLine(kind: string, props: Record<string, unknown>): string {
  const why = typeof props["reasons"] === "string" ? String(props["reasons"]) : "";
  const deposit = depositWords(kind, props);
  if (deposit) {
    const head = `${deposit.charAt(0).toUpperCase()}${deposit.slice(1)}`;
    return why ? `${head} · ${why}` : head;
  }
  if (isSpeciesKind(kind)) return `${describe(kind, props)}${why ? ` · ${why}` : ""}`;
  // The stage's own places list their facts, the reasons among them, under the heading.
  if (hasCivFacts(kind, props) && civDescribe(kind, props)) return describe(kind, props);
  return `${describe(kind, props)}${why ? ` · sited for: ${why}` : ""}`;
}

/** The heading of a picked place: its name, or "Unnamed settlement". */
export function placeHeading(row: Pick<FeatureRow, "name" | "kind">): string {
  return row.name ?? `Unnamed ${kindWords(row.kind).singular.toLowerCase()}`;
}

/** Kinds "Name everything" leaves alone: a spring is named by its river. */
const SKIP_NAMING = new Set(["spring"]);

export interface FeatureRow {
  id: string;
  kind: string;
  geom: Feature["geom"];
  stage: StageId;
  /** The name the author (or Name) gave; null when it has none. */
  name: string | null;
  /** The name, or a plain description when there is none: "Mountain range, 5,200 m". */
  label: string;
  /** A place on the sphere: the point itself, or the middle of a path or polygon. */
  position: Vec3;
  props: Record<string, unknown>;
  /** The author placed it. */
  user: boolean;
  locked: boolean;
  note: string;
  entryPath: string | null;
  /** When it exists, in world years (the stage's own record; none for most features). */
  span?: [number | null, number | null];
}

/** "Rich metal ores": how good a deposit is and what it holds. */
export function depositWords(kind: string, props: Record<string, unknown>): string | null {
  const def = DEPOSIT_KINDS[kind];
  if (!def) return null;
  const how = typeof props["richness"] === "string" ? `${props["richness"]} ` : "";
  return `${how}${def.what}`;
}

/** "Grazer, on land, 1.4 m": what a species is, in a few words. */
export function speciesLine(kind: string, props: Record<string, unknown>): string {
  const base = kindWords(kind).singular;
  const bits: string[] = [];
  const form = typeof props["form"] === "string" ? props["form"] : "";
  if (form && form.toLowerCase() !== base.toLowerCase()) bits.push(form);
  bits.push(props["habitat"] === "sea" ? "in the sea" : "on land");
  const size = typeof props["sizeM"] === "number" ? props["sizeM"] : null;
  if (size !== null)
    bits.push(size >= 1 ? `${size.toLocaleString("en")} m` : `${Math.round(size * 100)} cm`);
  return `${base}, ${bits.join(", ")}`;
}

/** A species' name for a sentence: the name it was given, or "an unnamed grazer". */
export function speciesName(
  features: readonly Pick<Feature, "id" | "kind">[],
  meta: WorldInputs["featureMeta"],
  id: string,
): string {
  const named = meta[id]?.name?.trim();
  if (named) return named;
  const kind = features.find((f) => f.id === id)?.kind;
  return kind ? `an unnamed ${kindWords(kind).singular.toLowerCase()}` : "a species";
}

/** A short line of what a feature is: its kind and the numbers that matter. */
export function describe(kind: string, props: Record<string, unknown>): string {
  if (isSpeciesKind(kind)) return speciesLine(kind, props);
  const civ = hasCivFacts(kind, props) ? civDescribe(kind, props) : null;
  if (civ) return civ;
  const deposit = depositWords(kind, props);
  if (deposit) return `${kindWords(kind).singular}, ${deposit}`;
  // An oasis has no size to give: it is a spring or a lake in the sand.
  if (kind === "oasis") {
    const how = props["source"] === "lake" ? "lake-fed" : "spring-fed";
    return `${kindWords(kind).singular}, ${how}`;
  }
  const bits: string[] = [];
  const num = (k: string) => (typeof props[k] === "number" ? (props[k] as number) : null);
  const h = num("heightM");
  if (h !== null) bits.push(`${h.toLocaleString("en")} m`);
  const across = num("diameterKm");
  if (across !== null) bits.push(`${across.toLocaleString("en")} km across`);
  const a = kind === "glacier" ? null : num("areaKm2");
  if (a !== null) bits.push(`${a.toLocaleString("en")} km²`);
  const len = num("length") ?? num("lengthKm");
  if (len !== null) bits.push(`${len.toLocaleString("en")} km`);
  const drop = num("dropM");
  if (drop !== null) bits.push(`drops ${drop.toLocaleString("en")} m`);
  const depth = num("depthM");
  if (depth !== null) bits.push(`${depth.toLocaleString("en")} m deep`);
  const thick = num("thicknessM");
  if (thick !== null) bits.push(`${thick.toLocaleString("en")} m of ice`);
  if (typeof props["size"] === "string") bits.push(String(props["size"]).replace(/-/g, " "));
  if (props["salt"] === true) bits.push("salt");
  if (kind === "volcano") {
    if (props["origin"] === "hotspot") bits.push("over a hot spot");
    else if (props["origin"] === "subduction zone") bits.push("where a plate dives under");
  }
  const base = kindWords(kind).singular;
  return bits.length ? `${base}, ${bits.join(", ")}` : base;
}

const userStage = (kind: string): StageId =>
  kind === "settlement" ? "civilisations" : "landmarks";

/** The name a stage gave a feature (the civilisations stage names its states, places and routes). */
const madeName = (props: Record<string, unknown>): string | null =>
  typeof props["name"] === "string" && props["name"].trim() ? props["name"].trim() : null;

/** Kinds that have a made name from the start, with no press of the Name button. */
const NAMED_FROM_THE_START = new Set(["volcano"]);

/**
 * The names volcanoes have before the author gives them one, by feature id: for each, the name the
 * Name button would make first, from the world's seed and the volcano's stable id. They are worked
 * out when the list is made and never stored, so a world saved before volcanoes had names gets
 * them with nothing else changed, and the same world always shows the same names. No two places
 * share a name: a made name steps aside for every name already stored or made by a stage, and for
 * the volcanoes before it (in the order of their ids, so the order of the list does not matter).
 */
export function givenNamesOf(
  features: readonly Pick<Feature, "id" | "kind" | "props">[],
  inputs: Pick<WorldInputs, "seed" | "stages" | "featureMeta"> &
    Partial<Pick<WorldInputs, "userFeatures">>,
): Map<string, string> {
  const out = new Map<string, string>();
  // Lists built without the whole of the inputs (some tests) have no seed to make a name from.
  const flavour = inputs.stages?.landmarks?.nameFlavour;
  if (typeof inputs.seed !== "number" || !flavour) return out;
  const stored = (id: string): string => inputs.featureMeta[id]?.name?.trim() ?? "";
  const wanting = features
    .filter((f) => NAMED_FROM_THE_START.has(f.kind) && !stored(f.id) && !madeName(f.props))
    .map((f) => ({ id: f.id, kind: f.kind }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (wanting.length === 0) return out;
  const taken = namesInUse(inputs);
  for (const f of features) {
    const made = madeName(f.props);
    if (made) taken.add(made.toLowerCase());
  }
  for (const u of inputs.userFeatures ?? []) {
    const made = madeName(u.props);
    if (made) taken.add(made.toLowerCase());
  }
  for (const f of wanting) {
    const name = makeName({
      seed: inputs.seed,
      id: f.id,
      kind: f.kind,
      flavour,
      roll: inputs.featureMeta[f.id]?.nameRoll ?? 0,
      taken,
    });
    taken.add(name.toLowerCase());
    out.set(f.id, name);
  }
  return out;
}

/**
 * Every place of the world as a row: the stages' features and the author's own, in one list. The
 * history (events, battles, voyages) is not a place and is left out; it has its own list.
 */
export function rowsOf(features: readonly Feature[], inputs: WorldInputs): FeatureRow[] {
  const locked = new Set(inputs.locks.flatMap((l) => (l.kind === "feature" ? [l.featureId] : [])));
  const given = givenNamesOf(features, inputs);
  const row = (
    id: string,
    kind: string,
    geom: Feature["geom"],
    stage: StageId,
    position: Vec3,
    props: Record<string, unknown>,
    user: boolean,
    span?: FeatureRow["span"],
  ): FeatureRow => {
    const meta = inputs.featureMeta[id];
    const name = meta?.name?.trim() ? meta.name.trim() : (madeName(props) ?? given.get(id) ?? null);
    return {
      id,
      kind,
      geom,
      stage,
      name,
      label: name ?? describe(kind, props),
      position,
      props,
      user,
      locked: locked.has(id),
      note: meta?.note ?? "",
      entryPath: meta?.entryPath ?? null,
      ...(span ? { span } : {}),
    };
  };
  const out: FeatureRow[] = features
    // The plates' own geometry (boundaries, arrows, records) is drawn by the Plates layer, not listed as places.
    .filter((f) => !isHistoryKind(f.kind) && f.stage !== "plates")
    .map((f) =>
      row(f.id, f.kind, f.geom, f.stage as StageId, featureAnchor(f), f.props, false, f.span),
    );
  for (const u of inputs.userFeatures) {
    out.push(row(u.id, u.kind, "point", userStage(u.kind), u.position, u.props, true));
  }
  return out;
}

export interface FeatureGroup {
  kind: string;
  title: string;
  rows: FeatureRow[];
}

/** The rows that match the filter (name, kind or notes), grouped by kind in the usual order. */
export function groupRows(rows: readonly FeatureRow[], filter: string): FeatureGroup[] {
  const q = filter.trim().toLowerCase();
  const keep = q
    ? rows.filter(
        (r) =>
          r.label.toLowerCase().includes(q) ||
          r.kind.replace(/-/g, " ").includes(q) ||
          kindWords(r.kind).singular.toLowerCase().includes(q) ||
          r.note.toLowerCase().includes(q),
      )
    : rows;
  const by = new Map<string, FeatureRow[]>();
  for (const r of keep) by.set(r.kind, [...(by.get(r.kind) ?? []), r]);
  const rank = (k: string) => {
    const i = KIND_ORDER.indexOf(k);
    return i < 0 ? KIND_ORDER.length : i;
  };
  return [...by.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([kind, list]) => ({
      kind,
      title: kindWords(kind).plural,
      rows: [...list].sort((a, b) => a.label.localeCompare(b.label)),
    }));
}

// ---- Hidden features ----------------------------------------------------------------------------

export interface HiddenFeature {
  id: string;
  kind: string;
  name: string | null;
}

/** What a stable id was made from: `kind-1a2b3c4d`, with `-2` where two shared one. */
export function kindOfId(id: string): string {
  return id.replace(/-[0-9a-f]{8}(?:-\d+)?$/, "");
}

/** The features the author hid (a `feature-delete` edit each), newest hidden last. */
export function hiddenOf(inputs: WorldInputs): HiddenFeature[] {
  const seen = new Set<string>();
  const out: HiddenFeature[] = [];
  for (const op of inputs.edits) {
    if (op.op !== "feature-delete" || seen.has(op.featureId)) continue;
    seen.add(op.featureId);
    out.push({
      id: op.featureId,
      kind: kindOfId(op.featureId),
      name: inputs.featureMeta[op.featureId]?.name ?? null,
    });
  }
  return out;
}

// ---- Edits (each takes the draft `session.edit` gives) ------------------------------------------

let opCounter = 0;
const opId = (seed: number, what: string): string =>
  `${what}-${(Math.imul(seed, 2654435761) ^ opCounter++).toString(36)}`;

/** Sets or clears a name. A feature with no meta left keeps none. */
export function setNameIn(d: WorldInputs, id: string, name: string): void {
  const t = name.trim().slice(0, 120);
  const meta = { ...d.featureMeta[id] };
  if (t) meta.name = t;
  else delete meta.name;
  setMeta(d, id, meta);
}

export function setNoteIn(d: WorldInputs, id: string, note: string): void {
  const meta = { ...d.featureMeta[id] };
  if (note.trim()) meta.note = note.slice(0, 2000);
  else delete meta.note;
  setMeta(d, id, meta);
}

/** Links a feature to the entry at `path` (or, with null, takes the link away). */
export function setEntryIn(d: WorldInputs, id: string, path: string | null): void {
  const meta = { ...d.featureMeta[id] };
  if (path) meta.entryPath = path;
  else {
    delete meta.entryPath;
    delete meta.entryId;
  }
  setMeta(d, id, meta);
}

function setMeta(d: WorldInputs, id: string, meta: WorldInputs["featureMeta"][string]): void {
  if (Object.keys(meta).length === 0) delete d.featureMeta[id];
  else d.featureMeta[id] = meta;
}

/** Every name the author has stored, lower case, so a new name can avoid them. */
export const namesInUse = (inputs: Pick<WorldInputs, "featureMeta">): Set<string> =>
  new Set(Object.values(inputs.featureMeta).flatMap((m) => (m.name ? [m.name.toLowerCase()] : [])));

/**
 * Makes the Name button's name for a feature: the first roll when it has no name, the next roll
 * when it has one (so pressing again gives another). Returns the name.
 *
 * A volcano shows a made name before anything is stored. The first press on it stores the very
 * name that was on show, so the name the author saw is the one that is kept; the next press makes
 * another. `rows` are the places of the list, whose names on show (stored or not) a new name
 * avoids.
 */
export function nameOne(
  d: WorldInputs,
  row: Pick<FeatureRow, "id" | "kind" | "name"> & { props?: Record<string, unknown> },
  rows: readonly Pick<FeatureRow, "name">[] = [],
): string {
  const meta = { ...d.featureMeta[row.id] };
  if (!meta.name?.trim() && row.name && NAMED_FROM_THE_START.has(row.kind)) {
    meta.name = row.name;
    meta.nameRoll = meta.nameRoll ?? 0;
    setMeta(d, row.id, meta);
    return row.name;
  }
  const roll = row.name ? (meta.nameRoll ?? 0) + 1 : (meta.nameRoll ?? 0);
  const taken = namesInUse(d);
  for (const r of rows) if (r.name) taken.add(r.name.toLowerCase());
  const name = makeName({
    seed: d.seed,
    id: row.id,
    kind: row.kind,
    flavour: d.stages.landmarks.nameFlavour,
    roll,
    taken,
    ...(typeof row.props?.["form"] === "string" ? { form: row.props["form"] } : {}),
  });
  meta.name = name;
  meta.nameRoll = roll;
  setMeta(d, row.id, meta);
  return name;
}

/** Names every feature that has no name (springs excepted); returns how many were named. */
export function nameAllIn(d: WorldInputs, rows: readonly FeatureRow[]): number {
  let n = 0;
  for (const r of rows) {
    if (r.name || SKIP_NAMING.has(r.kind)) continue;
    nameOne(d, r, rows);
    n++;
  }
  return n;
}

/** The names the Name everything button would give, counted without changing anything. */
export const unnamedCount = (rows: readonly FeatureRow[]): number =>
  rows.filter((r) => !r.name && !SKIP_NAMING.has(r.kind)).length;

/** A place the author adds, on the sphere. Its id is stable: it never changes with a re-run. */
export function addPlaceIn(d: WorldInputs, kind: UserKind, position: Vec3): UserFeature {
  let id = featureId(d.seed, kind, position);
  const used = new Set(d.userFeatures.map((u) => u.id));
  for (let k = 2; used.has(id); k++) id = `${featureId(d.seed, kind, position)}-${k}`;
  const feature: UserFeature = { id, kind, position, props: {} };
  d.userFeatures.push(feature);
  return feature;
}

/** Moves a point: the author's own change its position, a stage's feature gets a `feature-move` edit. */
export function moveIn(
  d: WorldInputs,
  row: Pick<FeatureRow, "id" | "stage" | "user">,
  to: Vec3,
): void {
  if (row.user) {
    const u = d.userFeatures.find((x) => x.id === row.id);
    if (u) u.position = to;
    return;
  }
  d.edits = d.edits.filter((o) => !(o.op === "feature-move" && o.featureId === row.id));
  const op: EditOp = {
    op: "feature-move",
    id: opId(d.seed, "move"),
    stage: row.stage,
    featureId: row.id,
    to,
  };
  d.edits.push(op);
}

/** Deletes a place of the author's own for good, or hides one a stage made (it can be restored). */
export function deleteIn(d: WorldInputs, row: Pick<FeatureRow, "id" | "stage" | "user">): void {
  if (row.user) {
    d.userFeatures = d.userFeatures.filter((u) => u.id !== row.id);
    delete d.featureMeta[row.id];
    d.locks = d.locks.filter((l) => !(l.kind === "feature" && l.featureId === row.id));
    return;
  }
  d.edits = d.edits.filter((o) => !(o.op === "feature-move" && o.featureId === row.id));
  if (d.edits.some((o) => o.op === "feature-delete" && o.featureId === row.id)) return;
  d.edits.push({
    op: "feature-delete",
    id: opId(d.seed, "hide"),
    stage: row.stage,
    featureId: row.id,
  });
}

export function restoreIn(d: WorldInputs, id: string): void {
  d.edits = d.edits.filter((o) => !(o.op === "feature-delete" && o.featureId === id));
}

/** Locks a feature as it is now (it stays put and keeps its values through every re-run), or unlocks it. */
export function setLockIn(d: WorldInputs, feature: Feature, locked: boolean): void {
  d.locks = d.locks.filter((l) => !(l.kind === "feature" && l.featureId === feature.id));
  if (locked) d.locks.push(lockFeature(feature));
}

// ---- Sections of the list ---------------------------------------------------------------------------

export interface PlaceSection {
  id: string;
  title: string;
  groups: FeatureGroup[];
}

/** The headed sections of the Places list, and the kinds each holds. */
const SECTION_KINDS: readonly { id: string; title: string; kinds: readonly string[] }[] = [
  { id: "states", title: "States", kinds: ["state"] },
  { id: "peoples", title: "Peoples and cultures", kinds: ["people", "culture"] },
  { id: "religions", title: "Religions", kinds: ["religion", "holy-site"] },
  { id: "settlements", title: "Settlements", kinds: ["settlement"] },
  { id: "routes", title: "Routes", kinds: ["road", "sea-lane", "portal"] },
  {
    id: "land",
    title: "Land",
    kinds: [
      "range",
      "peak",
      "island",
      "cape",
      "canyon",
      "badlands",
      "desert",
      "forest",
      "crater",
      "massif",
      "plain",
    ],
  },
  {
    id: "water",
    title: "Water",
    kinds: [
      "river",
      "river-mouth",
      "river-source",
      "spring",
      "waterfall",
      "lake",
      "bay",
      "strait",
      "floodplain",
      "oasis",
      "delta",
    ],
  },
  { id: "ice", title: "Ice", kinds: ["ice-cap", "glacier"] },
  { id: "resources", title: "Resources", kinds: Object.keys(DEPOSIT_KINDS) },
  { id: "life", title: "Life", kinds: [...SPECIES_KINDS] },
];

/**
 * The groups in five headed sections (settlements, land, water, ice, resources), each section's
 * groups from the most places to the fewest. A kind that belongs to none (the author's own, the
 * natural wonders) goes in a last section, "Other".
 */
export function sectionsOf(groups: readonly FeatureGroup[]): PlaceSection[] {
  const placed = new Set(SECTION_KINDS.flatMap((s) => s.kinds));
  const byCount = (a: FeatureGroup, b: FeatureGroup) => b.rows.length - a.rows.length;
  const sections: PlaceSection[] = SECTION_KINDS.map((s) => ({
    id: s.id,
    title: s.title,
    groups: groups.filter((g) => s.kinds.includes(g.kind)).sort(byCount),
  }));
  sections.push({
    id: "other",
    title: "Other",
    groups: groups.filter((g) => !placed.has(g.kind)).sort(byCount),
  });
  return sections.filter((s) => s.groups.length > 0);
}

// ---- How many deposits are named ------------------------------------------------------------------

export interface DepositCount {
  kind: string;
  /** "ore deposits" */
  plural: string;
  /** "ore deposit" */
  singular: string;
  shown: number;
  /** How many there are in all, where the stage said so (else the same as shown). */
  of: number;
}

/** For each kind of deposit that was named: how many are shown and how many the world has. */
export function depositCounts(
  features: readonly Pick<Feature, "kind" | "props">[],
): DepositCount[] {
  const out: DepositCount[] = [];
  for (const [kind, def] of Object.entries(DEPOSIT_KINDS)) {
    const mine = features.filter((f) => f.kind === kind);
    if (mine.length === 0) continue;
    const of = Math.max(
      mine.length,
      ...mine.map((f) => (typeof f.props["of"] === "number" ? (f.props["of"] as number) : 0)),
    );
    out.push({
      kind,
      plural: def.plural.toLowerCase(),
      singular: def.singular.toLowerCase(),
      shown: mine.length,
      of,
    });
  }
  return out;
}

/** "Showing the 6 richest of 41 ore deposits." (or "Showing all 4 salt flats."). */
export function depositLine(c: DepositCount): string {
  if (c.shown >= c.of)
    return c.shown === 1 ? `Showing the one ${c.singular}.` : `Showing all ${c.shown} ${c.plural}.`;
  return c.shown === 1
    ? `Showing the richest of ${c.of} ${c.plural}.`
    : `Showing the ${c.shown} richest of ${c.of} ${c.plural}.`;
}
