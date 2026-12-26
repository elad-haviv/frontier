/**
 * Stage 81b: look sheets and picture prompts. A look sheet says how one entry looks, once, for
 * every work and every picture: lines marked by where they came from, what never to show, variants
 * and the approved reference pictures. It is kept beside the library, as works are, and the lore
 * is never changed from it. See docs/designs/stage-81b-look-sheets.md.
 */
import { z } from "zod";

/** Where a line of a sheet came from: the entry word for word, the author, or a model's guess. */
export const LOOK_SOURCES = ["lore", "choice", "improvised"] as const;
export type LookSource = (typeof LOOK_SOURCES)[number];
export const LOOK_SOURCE_NAMES: Record<LookSource, string> = {
  lore: "From the lore",
  choice: "My choice",
  improvised: "Improvised",
};

export const LOOK_LINES_MAX = 60;
export const LOOK_LINE_MAX = 600;
export const LOOK_TAG_MAX = 80;

export const LookLine = z.object({
  id: z.string().regex(/^[a-z0-9]{12}$/),
  text: z.string().trim().min(1).max(LOOK_LINE_MAX),
  source: z.enum(LOOK_SOURCES),
  /** The variant this line belongs to, or null for every variant. */
  variant: z.string().max(LOOK_TAG_MAX).nullable().default(null),
});
export type LookLine = z.infer<typeof LookLine>;

/** Something the lore never says about the look: still open, or left open on purpose. */
export const LookGap = z.object({
  text: z.string().trim().min(1).max(200),
  left: z.boolean().default(false),
});
export type LookGap = z.infer<typeof LookGap>;

const Tags = z.array(z.string().trim().min(1).max(LOOK_TAG_MAX)).max(30);

/** What the author saves. */
export const SaveLook = z.object({
  path: z.string().min(1).max(1000),
  lines: z.array(LookLine).max(LOOK_LINES_MAX),
  never: Tags.default([]),
  variants: Tags.default([]),
  /** Library images approved as references, by path. */
  refs: z.array(z.string().min(1).max(1000)).max(12).default([]),
  gaps: z.array(LookGap).max(30).default([]),
});
export type SaveLook = z.infer<typeof SaveLook>;

export const LookSheet = SaveLook.extend({
  /** Counts up with every save, so a picture can say which sheet it was made from. */
  version: z.number().int().min(1),
  /** The version of the entry the sheet was last read against. */
  commit: z.string().default(""),
  updatedAt: z.string(),
});
export type LookSheet = z.infer<typeof LookSheet>;

/** A sheet on the wall of the look book. */
export const LookSummary = z.object({
  path: z.string(),
  title: z.string(),
  /** False when the entry is gone from the library. */
  exists: z.boolean(),
  lines: z.number().int(),
  fromLore: z.number().int(),
  open: z.number().int(),
  version: z.number().int(),
  updatedAt: z.string(),
  /** The first approved reference, or the entry's first picture. */
  picture: z.string().nullable(),
  /** Lines "from the lore" that are no longer in the entry word for word. */
  stale: z.number().int(),
});
export type LookSummary = z.infer<typeof LookSummary>;

export const LooksResponse = z.object({ looks: z.array(LookSummary) });
export type LooksResponse = z.infer<typeof LooksResponse>;

/** `GET /api/studio/looks/sheet?path=`: the sheet, or null, and what the entry offers. */
export const LookView = z.object({
  path: z.string(),
  title: z.string(),
  exists: z.boolean(),
  sheet: LookSheet.nullable(),
  /** The images the entry shows, to approve as references. */
  images: z.array(z.string()),
  /** Ids of the lines "from the lore" that the entry no longer holds word for word. */
  stale: z.array(z.string()),
});
export type LookView = z.infer<typeof LookView>;

/** `POST /api/studio/looks/draft`: lines and gaps a model drafted from the entry. Nothing is saved. */
export const LookDraft = z.object({
  lines: z.array(LookLine),
  gaps: z.array(LookGap),
  /** Lines the model gave as quotes that are not in the entry; they come back as improvised. */
  unquoted: z.number().int(),
});
export type LookDraft = z.infer<typeof LookDraft>;

/** The parts a picture prompt is built in, in the order they are joined. */
export const PROMPT_PARTS = [
  "subject",
  "action",
  "setting",
  "camera",
  "light",
  "style",
  "avoid",
] as const;
export type PromptPart = (typeof PROMPT_PARTS)[number];
export const PROMPT_PART_NAMES: Record<PromptPart, string> = {
  subject: "Subject",
  action: "Action",
  setting: "Setting",
  camera: "Camera",
  light: "Light",
  style: "Style",
  avoid: "Avoid",
};

/** `POST /api/studio/looks/scene`: a passage turned into the parts no sheet holds. */
export const SceneRequest = z.object({
  passage: z.string().trim().min(1).max(6000),
  /** The entries whose sheets are the subject. */
  paths: z.array(z.string().min(1).max(1000)).max(8).default([]),
});
export type SceneRequest = z.infer<typeof SceneRequest>;
export const SceneParts = z.object({
  action: z.string(),
  setting: z.string(),
  camera: z.string(),
  light: z.string(),
});
export type SceneParts = z.infer<typeof SceneParts>;
