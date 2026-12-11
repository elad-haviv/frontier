/**
 * Map tools (stage 62c): making maps, layers and features through the connector, and a picture of
 * a map (`look_at_map`) so the AI can see where things are and check what it drew. Changes go
 * through the map routes the browser uses, so each is the person's unsaved change of the map,
 * marked with the app's name.
 */
import {
  type MapFeature,
  type MapFile,
  type MapLayer,
  type MapStyle,
  featuresStart,
  hiddenWithin,
  picturesOf,
  STARTER_STYLES,
} from "@frontier/schema";
import sharp from "sharp";
import { z } from "zod/v4";
import {
  featureSummary,
  pickProject,
  ToolError,
  ToolPicture,
  type Tool,
  type ToolContext,
  type ToolProject,
} from "./tools.js";
import { asEntryPath, itemId, writable } from "./writeTools.js";

type Pair = [number, number];

const projectArg = z
  .string()
  .optional()
  .describe("The project (world): its name or address. Leave out when there is only one.");
const mapArg = z.string().min(1).max(20).describe("The map's id, from list_maps.");
const PairArg = z
  .tuple([z.number(), z.number()])
  .describe("A place: [longitude, latitude] on a globe, [x, y] in pixels on a flat map.");
const layerArg = z
  .string()
  .max(120)
  .optional()
  .describe("The layer's id or name (the map's first layer for features if left out).");
const nameArg = z.string().max(200).optional().describe("Its name on the map.");
const entryArg = z
  .string()
  .max(400)
  .optional()
  .describe("The entry this feature stands for, by path; its title is the name unless given.");
const styleArg = z
  .string()
  .max(60)
  .optional()
  .describe('A style\'s id or name, such as "River", "Road", "Border", "Realm", "Forest".');

interface MapNow {
  map: MapFile;
  revision: number;
  blob?: string;
  state?: string;
  entries: Record<string, { path: string; title: string }>;
}

async function readMap(ctx: ToolContext, p: ToolProject, id: string): Promise<MapNow> {
  return (await ctx.call(p, "GET", `/maps/${encodeURIComponent(id)}`)) as MapNow;
}

async function saveMap(
  ctx: ToolContext,
  p: ToolProject,
  now: MapNow,
  link: { feature: string; path: string }[] = [],
) {
  await ctx.call(p, "PUT", `/maps/${encodeURIComponent(now.map.id)}`, {
    body: {
      map: now.map,
      revision: now.revision,
      link,
      ...(now.blob !== undefined ? { baseBlob: now.blob } : {}),
    },
  });
}

/** Maps the tools can draw on: globes and flat maps. */
function planar(map: MapFile) {
  if (map.space.kind !== "sphere" && map.space.kind !== "flat") {
    throw new ToolError(
      "Star maps and system models are not drawn through these tools yet: open them in Frontier.",
    );
  }
  return map.space;
}

/** Refuses a place off the map, saying what the map's coordinates are. */
function checkPlace(map: MapFile, at: Pair) {
  const space = planar(map);
  const [x, y] = at;
  if (space.kind === "sphere") {
    if (Math.abs(x) > 180 || Math.abs(y) > 90) {
      throw new ToolError(
        `[${x}, ${y}] is off the globe: give [longitude −180…180, latitude −90…90].`,
      );
    }
  } else if (x < 0 || y < 0 || x > space.width || y > space.height) {
    throw new ToolError(
      `[${x}, ${y}] is off the map: it is ${space.width} × ${space.height} pixels, [0, 0] at the top left.`,
    );
  }
}

function layerOf(map: MapFile, asked: string | undefined): string {
  if (!asked) return map.layers[featuresStart(map)]!.id;
  const want = asked.toLowerCase();
  const layer = map.layers.find((l) => l.id === asked || l.name.toLowerCase() === want);
  if (!layer) {
    throw new ToolError(
      `The map has no layer "${asked}". Layers: ${map.layers.map((l) => l.name).join(", ")}.`,
    );
  }
  return layer.id;
}

interface StylesNow {
  file: { version: 1; styles: MapStyle[] } | null;
  revision: number;
  blob?: string;
}

async function readStyles(ctx: ToolContext, p: ToolProject): Promise<StylesNow> {
  return (await ctx.call(p, "GET", "/library-files/map-styles")) as StylesNow;
}

/**
 * A style's id, by id or name, for a path or zone. One of the usual styles the project does not
 * have yet is added to its styles first.
 */
async function styleOf(
  ctx: ToolContext,
  p: ToolProject,
  asked: string | undefined,
  kind: "path" | "zone",
): Promise<string | undefined> {
  if (!asked) return undefined;
  const now = await readStyles(ctx, p);
  const styles = now.file?.styles ?? [];
  const want = asked.toLowerCase();
  const match = (s: MapStyle) =>
    s.for === kind && (s.id === asked || s.name.toLowerCase() === want);
  const own = styles.find(match);
  if (own) return own.id;
  const usual = STARTER_STYLES.find(match);
  if (!usual) {
    const names = [...styles, ...STARTER_STYLES].filter((s) => s.for === kind).map((s) => s.name);
    throw new ToolError(
      `No ${kind} style "${asked}". Styles for a ${kind}: ${[...new Set(names)].join(", ")}.`,
    );
  }
  if (!styles.some((s) => s.id === usual.id)) {
    await ctx.call(p, "PUT", "/library-files/map-styles", {
      body: {
        file: { version: 1, ...(now.file ?? {}), styles: [...styles, usual] },
        revision: now.revision,
        ...(now.blob !== undefined ? { baseBlob: now.blob } : {}),
      },
    });
  }
  return usual.id;
}

const done = (what: string, project: ToolProject) =>
  `${what} It is an unsaved change in "${project.name}" until a version is saved. Use look_at_map to check it.`;

/** Puts a new feature on the map, with its entry linked when one is named. */
async function addFeature(
  ctx: ToolContext,
  p: ToolProject,
  now: MapNow,
  feature: MapFeature,
  entry: unknown,
): Promise<string> {
  now.map.features.push(feature);
  const link =
    typeof entry === "string" && entry ? [{ feature: feature.id, path: asEntryPath(entry) }] : [];
  await saveMap(ctx, p, now, link);
  return feature.id;
}

const base = (layer: string, name: unknown) => ({
  id: itemId(),
  layer,
  entry: null,
  label: typeof name === "string" && name.trim() ? name.trim() : null,
  child: null,
});

export const MAP_TOOLS: Tool[] = [
  {
    name: "look_at_map",
    title: "Look at a map",
    description:
      "A picture of a map, or of an area of it, with its pictures, features, names and a grid of coordinates, plus the features in view by id. Use it to see where things are before placing them, and to check what you drew.",
    input: z.object({
      project: projectArg,
      map: mapArg,
      area: z
        .tuple([z.number(), z.number(), z.number(), z.number()])
        .optional()
        .describe(
          "The part to show: [west, south, east, north] in degrees on a globe, [left, top, right, bottom] in pixels on a flat map. The whole map if left out.",
        ),
      width: z.number().int().min(256).max(1600).optional().describe("Picture width (1024)."),
    }),
    readOnly: true,
    run: async (args, ctx) => {
      const p = pickProject(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const styles = (await readStyles(ctx, p).catch(() => null))?.file?.styles ?? [];
      return lookAt(ctx, p, now, styles, args.area as number[] | undefined, args.width as number);
    },
  },
  {
    name: "create_map",
    title: "Create a map",
    description:
      "Makes a new map: a globe (sphere) or a flat map from an image already in the library (its path), or a star map (stars) or system model (system) with no image.",
    input: z.object({
      project: projectArg,
      title: z.string().min(1).max(120),
      kind: z.enum(["sphere", "flat", "stars", "system"]),
      image: z
        .string()
        .max(400)
        .optional()
        .describe("The image's path in the library, for a globe or a flat map."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const r = (await ctx.call(p, "POST", "/maps", {
        body: { title: args.title, kind: args.kind, ...(args.image ? { image: args.image } : {}) },
      })) as { id: string };
      return done(`Made the map "${String(args.title)}" (id ${r.id}).`, p);
    },
  },
  {
    name: "add_layer",
    title: "Add a map layer",
    description: "Adds a layer to a map, at the top level or inside another layer.",
    input: z.object({
      project: projectArg,
      map: mapArg,
      name: z.string().min(1).max(120),
      parent: z.string().max(120).optional().describe("The layer it goes inside, by id or name."),
      color: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional()
        .describe("Its colour, such as #9a3b1f."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const layer: MapLayer = {
        id: itemId(),
        name: String(args.name),
        visible: true,
        color: (args.color as string | undefined) ?? "#9a3b1f",
        ...(args.parent ? { parent: layerOf(now.map, String(args.parent)) } : {}),
      };
      now.map.layers.push(layer);
      await saveMap(ctx, p, now);
      return done(`Added the layer "${layer.name}" (id ${layer.id}).`, p);
    },
  },
  {
    name: "add_marker",
    title: "Add a marker",
    description: "Puts a marker (a place: a town, a ruin, a battle) on a map.",
    input: z.object({
      project: projectArg,
      map: mapArg,
      at: PairArg,
      name: nameArg,
      entry: entryArg,
      layer: layerArg,
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const at = args.at as Pair;
      checkPlace(now.map, at);
      if (!args.name && !args.entry) throw new ToolError("Give the marker a name or an entry.");
      const id = await addFeature(
        ctx,
        p,
        now,
        {
          ...base(layerOf(now.map, args.layer as string), args.name),
          kind: "marker",
          at,
          icon: null,
        },
        args.entry,
      );
      return done(`Added the marker (id ${id}).`, p);
    },
  },
  {
    name: "add_path",
    title: "Add a path",
    description:
      "Draws a path (a road, river, border, wall) through points, in order, on a map. Give enough points to follow the land: a river bends with its valley.",
    input: z.object({
      project: projectArg,
      map: mapArg,
      points: z.array(PairArg).min(2).max(5000),
      name: nameArg,
      entry: entryArg,
      layer: layerArg,
      style: styleArg,
      smooth: z.boolean().optional().describe("Draw it as a smooth curve through the points."),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const points = args.points as Pair[];
      for (const pt of points) checkPlace(now.map, pt);
      const style = await styleOf(ctx, p, args.style as string | undefined, "path");
      const id = await addFeature(
        ctx,
        p,
        now,
        {
          ...base(layerOf(now.map, args.layer as string), args.name),
          kind: "path",
          points,
          ...(style ? { style } : {}),
          ...(args.smooth ? { curve: "smooth" as const } : {}),
        },
        args.entry,
      );
      return done(`Added the path (id ${id}).`, p);
    },
  },
  {
    name: "add_zone",
    title: "Add a zone",
    description:
      "Draws a zone (a realm, forest, sea, region) as an outline of points, in order around it, on a map.",
    input: z.object({
      project: projectArg,
      map: mapArg,
      points: z.array(PairArg).min(3).max(5000),
      name: nameArg,
      entry: entryArg,
      layer: layerArg,
      style: styleArg,
      biome: z
        .string()
        .regex(/^[a-z0-9-]{2,24}$/)
        .optional()
        .describe('What its ground is, such as "taiga", "desert", "grassland".'),
      smooth: z.boolean().optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const points = args.points as Pair[];
      for (const pt of points) checkPlace(now.map, pt);
      const style = await styleOf(ctx, p, args.style as string | undefined, "zone");
      const id = await addFeature(
        ctx,
        p,
        now,
        {
          ...base(layerOf(now.map, args.layer as string), args.name),
          kind: "zone",
          points,
          ...(style ? { style } : {}),
          ...(args.biome ? { biome: String(args.biome) } : {}),
          ...(args.smooth ? { curve: "smooth" as const } : {}),
        },
        args.entry,
      );
      return done(`Added the zone (id ${id}).`, p);
    },
  },
  {
    name: "add_label",
    title: "Add a label",
    description: "Writes words on a map, such as the name of a sea or a range of hills.",
    input: z.object({
      project: projectArg,
      map: mapArg,
      at: PairArg,
      text: z.string().min(1).max(200),
      size: z.number().min(6).max(160).optional().describe("Letter size in screen pixels (16)."),
      rotate: z.number().min(-360).max(360).optional().describe("Degrees, clockwise."),
      layer: layerArg,
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const at = args.at as Pair;
      checkPlace(now.map, at);
      const id = await addFeature(
        ctx,
        p,
        now,
        {
          ...base(layerOf(now.map, args.layer as string), args.text),
          kind: "label",
          at,
          label: String(args.text),
          ...(args.size ? { size: Number(args.size) } : {}),
          ...(args.rotate ? { rotate: Number(args.rotate) } : {}),
        },
        undefined,
      );
      return done(`Added the label (id ${id}).`, p);
    },
  },
  {
    name: "edit_feature",
    title: "Change a map feature",
    description:
      'Changes a feature of a map: move it (at, or moveBy for any feature), reshape it (points), rename it, link it to an entry (or "" to unlink), restyle it, or move it to another layer.',
    input: z.object({
      project: projectArg,
      map: mapArg,
      feature: z.string().min(1).max(40).describe("The feature's id, from get_map or look_at_map."),
      at: PairArg.optional(),
      points: z.array(PairArg).min(2).max(5000).optional(),
      moveBy: PairArg.optional().describe("Shift the whole feature by [dx, dy]."),
      name: z.string().max(200).optional().describe('Its name on the map ("" for the entry\'s).'),
      entry: z.string().max(400).optional(),
      layer: layerArg,
      style: styleArg,
      biome: z.string().max(24).optional(),
      smooth: z.boolean().optional(),
    }),
    readOnly: false,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const i = now.map.features.findIndex((f) => f.id === args.feature);
      if (i < 0) throw new ToolError(`The map has no feature "${String(args.feature)}".`);
      const f = { ...now.map.features[i]! } as MapFeature & Record<string, unknown>;
      const placed = f.kind === "marker" || f.kind === "label";
      const lined = f.kind === "path" || f.kind === "zone";
      if (args.at) {
        if (!placed) throw new ToolError("Only a marker or a label has one place; give points.");
        checkPlace(now.map, args.at as Pair);
        f.at = args.at as Pair;
      }
      if (args.points) {
        if (!lined) throw new ToolError("Only a path or a zone has points.");
        const points = args.points as Pair[];
        if (f.kind === "zone" && points.length < 3) throw new ToolError("A zone needs 3 points.");
        for (const pt of points) checkPlace(now.map, pt);
        f.points = points;
      }
      if (args.moveBy) {
        const [dx, dy] = args.moveBy as Pair;
        const shift = (pt: Pair): Pair => [pt[0] + dx, pt[1] + dy];
        if (placed) f.at = shift(f.at as Pair);
        if (lined) f.points = (f.points as Pair[]).map(shift);
        if (f.kind === "zone" && f.rings) f.rings = (f.rings as Pair[][]).map((r) => r.map(shift));
        for (const pt of placed ? [f.at as Pair] : lined ? (f.points as Pair[]) : []) {
          checkPlace(now.map, pt);
        }
      }
      if (args.name !== undefined) {
        const name = String(args.name).trim();
        if (f.kind === "label") {
          if (!name) throw new ToolError("A label needs words.");
          f.label = name;
        } else f.label = name || null;
      }
      if (args.layer !== undefined) f.layer = layerOf(now.map, String(args.layer));
      if (args.style !== undefined) {
        if (!lined) throw new ToolError("Only a path or a zone has a style.");
        const style = await styleOf(ctx, p, String(args.style) || undefined, f.kind);
        if (style) f.style = style;
        else delete f.style;
      }
      if (args.biome !== undefined) {
        if (f.kind !== "zone") throw new ToolError("Only a zone has a biome.");
        if (args.biome) f.biome = String(args.biome);
        else delete f.biome;
      }
      if (args.smooth !== undefined && lined) {
        if (args.smooth) f.curve = "smooth";
        else delete f.curve;
      }
      let link: { feature: string; path: string }[] = [];
      if (args.entry !== undefined) {
        if (args.entry) link = [{ feature: f.id, path: asEntryPath(String(args.entry)) }];
        else f.entry = null;
      }
      now.map.features[i] = f;
      await saveMap(ctx, p, now, link);
      return done(`Changed the feature ${f.id}.`, p);
    },
  },
  {
    name: "delete_feature",
    title: "Delete a map feature",
    description: "Takes a feature off a map.",
    input: z.object({ project: projectArg, map: mapArg, feature: z.string().min(1).max(40) }),
    readOnly: false,
    destructive: true,
    run: async (args, ctx) => {
      const p = writable(ctx, args.project);
      const now = await readMap(ctx, p, String(args.map));
      const before = now.map.features.length;
      now.map.features = now.map.features.filter((f) => f.id !== args.feature);
      if (now.map.features.length === before) {
        throw new ToolError(`The map has no feature "${String(args.feature)}".`);
      }
      await saveMap(ctx, p, now);
      return done("Deleted the feature.", p);
    },
  },
];

// ---------------------------------------------------------------------------------------------
// The picture

/** A round step for grid lines, so a view has about `lines` of them across. */
function gridStep(span: number, lines = 8): number {
  const raw = span / lines;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function lookAt(
  ctx: ToolContext,
  p: ToolProject,
  now: MapNow,
  styles: MapStyle[],
  area: number[] | undefined,
  width: number | undefined,
): Promise<ToolPicture> {
  const { map } = now;
  const space = planar(map);
  const sphere = space.kind === "sphere";
  // The plane the picture is of: x right, y down. A globe is drawn as longitude by latitude.
  const toPlane = (pt: Pair): Pair => (sphere ? [pt[0], -pt[1]] : pt);
  const whole = sphere ? [-180, -90, 180, 90] : [0, 0, space.width, space.height];
  const a = area ?? whole;
  const [vx0, vy0, vx1, vy1] = sphere
    ? [
        Math.min(a[0]!, a[2]!),
        -Math.max(a[1]!, a[3]!),
        Math.max(a[0]!, a[2]!),
        -Math.min(a[1]!, a[3]!),
      ]
    : [
        Math.min(a[0]!, a[2]!),
        Math.min(a[1]!, a[3]!),
        Math.max(a[0]!, a[2]!),
        Math.max(a[1]!, a[3]!),
      ];
  const vw = vx1 - vx0;
  const vh = vy1 - vy0;
  if (!(vw > 0 && vh > 0)) throw new ToolError("The area has no size.");
  let W = width ?? 1024;
  let H = Math.round((W * vh) / vw);
  if (H > 1600) {
    W = Math.max(64, Math.round((W * 1600) / H));
    H = 1600;
  }
  H = Math.max(H, 64);
  const px = (pt: Pair): Pair => {
    const [x, y] = toPlane(pt);
    return [((x - vx0) / vw) * W, ((y - vy0) / vh) * H];
  };

  // The map's pictures, cut to the view.
  const layers: sharp.OverlayOptions[] = [];
  for (const image of picturesOf(map.images)) {
    if (!image.visible || !image.path) continue;
    const e = image.extent;
    const [ex0, ey0, ex1, ey1] = sphere ? [e[0], -e[3], e[2], -e[1]] : [e[0], e[1], e[2], e[3]];
    const ix0 = Math.max(ex0, vx0);
    const iy0 = Math.max(ey0, vy0);
    const ix1 = Math.min(ex1, vx1);
    const iy1 = Math.min(ey1, vy1);
    if (ix1 <= ix0 || iy1 <= iy0) continue;
    try {
      const bytes = await ctx.bytes(p, "/images", { path: image.path });
      const meta = await sharp(bytes).metadata();
      const iw = meta.width ?? 1;
      const ih = meta.height ?? 1;
      const left = Math.floor(((ix0 - ex0) / (ex1 - ex0)) * iw);
      const top = Math.floor(((iy0 - ey0) / (ey1 - ey0)) * ih);
      const cw = Math.max(1, Math.min(iw - left, Math.ceil(((ix1 - ix0) / (ex1 - ex0)) * iw)));
      const ch = Math.max(1, Math.min(ih - top, Math.ceil(((iy1 - iy0) / (ey1 - ey0)) * ih)));
      const tw = Math.max(1, Math.round(((ix1 - ix0) / vw) * W));
      const th = Math.max(1, Math.round(((iy1 - iy0) / vh) * H));
      const piece = await sharp(bytes)
        .extract({ left, top, width: cw, height: ch })
        .resize(tw, th, { fit: "fill" })
        .png()
        .toBuffer();
      layers.push({
        input: piece,
        left: Math.round(((ix0 - vx0) / vw) * W),
        top: Math.round(((iy0 - vy0) / vh) * H),
      });
    } catch {
      // A picture that cannot be read is left out; the features still show.
    }
  }

  // Features, over the pictures, in the order of their layers.
  const hidden = hiddenWithin(
    map.layers,
    new Set(map.layers.filter((l) => !l.visible).map((l) => l.id)),
  );
  const order = new Map(map.layers.map((l, i) => [l.id, i]));
  const colourOfLayer = new Map(map.layers.map((l) => [l.id, l.color]));
  const styleById = new Map([...STARTER_STYLES, ...styles].map((s) => [s.id, s]));
  const nameOf = (f: MapFeature) =>
    f.kind === "label" ? f.label : (f.label ?? (f.entry ? now.entries[f.entry]?.title : null));
  const shown = map.features
    .filter((f) => !hidden.has(f.layer))
    .sort((x, y) => (order.get(x.layer) ?? 0) - (order.get(y.layer) ?? 0));
  const inView = (pt: Pair) => {
    const [x, y] = px(pt);
    return x >= 0 && y >= 0 && x <= W && y <= H;
  };
  const path = (pts: Pair[], close: boolean) =>
    pts
      .map((pt, i) => {
        const [x, y] = px(pt);
        return `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join("") + (close ? "Z" : "");
  const shapes: string[] = [];
  const names: string[] = [];
  const listed: Record<string, unknown>[] = [];
  const text = (x: number, y: number, words: string, size = 13, anchor = "middle", extra = "") =>
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" text-anchor="${anchor}" ${extra}>${esc(words)}</text>`;
  for (const f of shown) {
    const name = nameOf(f);
    if (f.kind === "zone" || f.kind === "path") {
      const pts = f.points as Pair[];
      if (!pts.some(inView)) continue;
      const style = f.style ? styleById.get(f.style) : undefined;
      const colour = style?.color ?? colourOfLayer.get(f.layer) ?? "#9a3b1f";
      const widthPx = style?.width ?? (f.kind === "zone" ? 1.5 : 2.5);
      const dash = style && style.dash !== "solid" ? ' stroke-dasharray="6 4"' : "";
      if (f.kind === "zone") {
        const rings = [pts, ...((f.rings as Pair[][] | undefined) ?? [])];
        const fill = style?.fill ?? 0.2;
        shapes.push(
          `<path d="${rings.map((r) => path(r, true)).join("")}" fill="${colour}" fill-opacity="${fill}" fill-rule="evenodd" stroke="${colour}" stroke-width="${widthPx}"${dash}/>`,
        );
      } else {
        shapes.push(
          `<path d="${path(pts, false)}" fill="none" stroke="${colour}" stroke-width="${widthPx}" stroke-linejoin="round" stroke-linecap="round"${dash}/>`,
        );
      }
      if (name) {
        const xs = pts.map((pt) => px(pt)[0]);
        const ys = pts.map((pt) => px(pt)[1]);
        const mid =
          f.kind === "zone"
            ? ([
                xs.reduce((s, v) => s + v, 0) / xs.length,
                ys.reduce((s, v) => s + v, 0) / ys.length,
              ] as Pair)
            : px(pts[Math.floor(pts.length / 2)]!);
        names.push(text(mid[0], mid[1], name, 13, "middle", 'font-style="italic"'));
      }
    } else if (f.kind === "marker") {
      if (!inView(f.at as Pair)) continue;
      const [x, y] = px(f.at as Pair);
      const colour = colourOfLayer.get(f.layer) ?? "#9a3b1f";
      shapes.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${colour}" stroke="#fff" stroke-width="1.5"/>`,
      );
      if (name) names.push(text(x + 8, y + 4, name, 13, "start", 'font-weight="600"'));
    } else if (f.kind === "label") {
      if (!inView(f.at as Pair)) continue;
      const [x, y] = px(f.at as Pair);
      const size = f.size ?? 16;
      const turn = f.rotate
        ? ` transform="rotate(${f.rotate} ${x.toFixed(1)} ${y.toFixed(1)})"`
        : "";
      names.push(
        text(x, y + size / 3, f.label, size, "middle", `fill="${f.color ?? "#2a2420"}"${turn}`),
      );
    } else continue;
    listed.push(featureSummary(f, now.entries));
  }

  // The grid, with its numbers along the top and the left.
  const grid: string[] = [];
  const stepX = gridStep(vw);
  const stepY = sphere ? stepX : gridStep(vh);
  const fmtX = (v: number) =>
    sphere ? `${Math.abs(v)}°${v < 0 ? "W" : v > 0 ? "E" : ""}` : String(Math.round(v * 100) / 100);
  const fmtY = (v: number) =>
    sphere ? `${Math.abs(v)}°${v > 0 ? "N" : v < 0 ? "S" : ""}` : String(Math.round(v * 100) / 100);
  for (let x = Math.ceil(vx0 / stepX) * stepX; x <= vx1; x += stepX) {
    const sx = ((x - vx0) / vw) * W;
    grid.push(`<line x1="${sx.toFixed(1)}" y1="0" x2="${sx.toFixed(1)}" y2="${H}"/>`);
    grid.push(text(sx + 3, 12, fmtX(Math.round(x * 1e6) / 1e6), 11, "start", 'class="g"'));
  }
  for (let y = Math.ceil(vy0 / stepY) * stepY; y <= vy1; y += stepY) {
    const sy = ((y - vy0) / vh) * H;
    const value = Math.round((sphere ? -y : y) * 1e6) / 1e6;
    grid.push(`<line x1="0" y1="${sy.toFixed(1)}" x2="${W}" y2="${sy.toFixed(1)}"/>`);
    grid.push(text(3, sy - 3, fmtY(value), 11, "start", 'class="g"'));
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>text{font-family:DejaVu Sans,Inter,Arial,sans-serif;fill:#1f1a14;paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round}.g{fill:#3b3328;stroke-width:2.5px}</style>
<g>${shapes.join("")}</g>
<g stroke="#000" stroke-opacity="0.28" stroke-width="1">${grid.filter((g) => g.startsWith("<line")).join("")}</g>
<g>${names.join("")}</g>
<g>${grid.filter((g) => g.startsWith("<text")).join("")}</g>
</svg>`;
  const png = await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 243, g: 237, b: 226, alpha: 1 } },
  })
    .composite([...layers, { input: Buffer.from(svg), left: 0, top: 0 }])
    .png({ compressionLevel: 9 })
    .toBuffer();

  return new ToolPicture(png, {
    map: map.id,
    title: map.title,
    coordinates: sphere
      ? "[longitude, latitude] in degrees; the grid lines are labelled"
      : `[x, y] in pixels of a ${space.width} × ${space.height} frame, y downwards; the grid lines are labelled`,
    area: sphere ? [vx0, -vy1, vx1, -vy0] : [vx0, vy0, vx1, vy1],
    features: listed.slice(0, 300),
    ...(listed.length > 300 ? { more: listed.length - 300 } : {}),
  });
}
