/**
 * What the audit and the adoption flow keep in the world's inputs. Both are optional and absent in a
 * world saved before they existed (then read as "nothing set aside, every rule on, nothing adopted").
 * Findings themselves are never saved: they are worked out again from the world every time.
 */
import { z } from "zod";

const text = (max: number) => z.string().max(max).catch("");

/** The levels of the world, in the order the panel lists them. */
export const AUDIT_LEVELS = ["space", "system", "surface", "region", "site", "story"] as const;
export type AuditLevel = (typeof AUDIT_LEVELS)[number];
export const LEVEL_TITLES: Record<AuditLevel, string> = {
  space: "Space",
  system: "Solar system",
  surface: "Surface",
  region: "Regions",
  site: "Sites",
  story: "Story",
};

/** What a finding is about, whatever the level. */
export const AUDIT_KINDS = [
  "physics",
  "climate",
  "water",
  "settlement",
  "calendar",
  "story",
  "encyclopedia",
  "reach",
  "freshness",
] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];
export const KIND_TITLES: Record<AuditKind, string> = {
  physics: "Physics",
  climate: "Climate and land",
  water: "Water",
  settlement: "Places",
  calendar: "Calendar and time",
  story: "Story statements",
  encyclopedia: "Encyclopedia",
  reach: "Reach and links",
  freshness: "Out of date",
};

/**
 * What setting a finding aside is stored as. The screen has one choice ("Keep it as it is"), stored
 * as "intentional" when the author gave a reason and "accepted" when not. Records made when the
 * screen had two choices hold the same two words and read the same way.
 */
export const MARK_KINDS = ["intentional", "accepted"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

/** The words for a mark: "Kept: a myth", or "Kept, no reason given". Reads old and new marks alike. */
export function keptWords(m: { as: MarkKind; note: string }): string {
  const note = m.note.trim();
  if (note) return `Kept: ${note}`;
  return "Kept, no reason given";
}

/** The mark a "Keep it as it is" makes: a reason makes it "intentional", none makes it "accepted". */
export const markKindFor = (note: string): MarkKind => (note.trim() ? "intentional" : "accepted");

/** A finding the author set aside. `key` is the finding's stable key (rule and place). */
export const markSchema = z.object({
  key: z.string().max(200),
  as: z.enum(MARK_KINDS).catch("accepted"),
  /** Why, in the author's words (a myth, the author's will). */
  note: text(400),
  /** What the finding said when it was set aside, so the list reads without the finding. */
  rule: text(80),
  label: text(200),
  /** Where it was (the level, and the place in words), kept so the list reads without the finding. Absent in older marks. */
  level: text(20).optional(),
  where: text(200).optional(),
});
export type AuditMark = z.infer<typeof markSchema>;

const lenientMarks = z.unknown().transform((arr): AuditMark[] =>
  Array.isArray(arr)
    ? arr.flatMap((x) => {
        const r = markSchema.safeParse(x);
        return r.success ? [r.data] : [];
      })
    : [],
);

export const auditSettingsSchema = z.object({
  marks: lenientMarks,
  /** Rules switched off for this world, by rule id. */
  rulesOff: z.array(z.string().max(80)).catch([]),
});
export type AuditSettings = z.infer<typeof auditSettingsSchema>;

// ---- Adopting an existing world --------------------------------------------------------------------------------

export const GIVEN_HOW = ["given", "inferred"] as const;
export type GivenHow = (typeof GIVEN_HOW)[number];

/** One thing the author brought: what it is, where it sits, and whether it is given or worked out from a given. */
export const givenSchema = z.object({
  id: z.string().max(80),
  /** The surface stage or system stage it belongs to ("crust", "height", "card", "places"...). */
  where: z.string().max(40),
  level: z.enum(["surface", "system", "space", "story"]).catch("surface"),
  label: text(160),
  how: z.enum(GIVEN_HOW).catch("given"),
  /** The number the author gave (the day in hours, the year in days, the tilt, the count of moons), so a fix can tell whether it would change it. */
  value: z.number().optional().catch(undefined),
});
export type Given = z.infer<typeof givenSchema>;

/** A place the author named but gave no position: it waits for the wizard to find one that fits. */
export const unplacedSchema = z.object({
  id: z.string().max(80),
  name: z.string().max(120),
  kind: z.string().max(40).catch("settlement"),
  /** What the name or kind says it is, so the wizard can pick a fitting spot: a port goes on a shore. */
  role: z.enum(["port", "peak", "mine"]).optional().catch(undefined),
  /** The path of the library entry it came from, when it did. */
  entryPath: z.string().max(400).optional(),
  entryId: z.string().max(120).optional(),
});
export type Unplaced = z.infer<typeof unplacedSchema>;

export const adoptSchema = z.object({
  given: z.array(givenSchema).catch([]),
  unplaced: z.array(unplacedSchema).catch([]),
  /** Pictures kept with the world to look at, not read: a painted map brought beside a height map. */
  looked: z
    .array(z.object({ assetId: z.string().max(400), name: text(160) }))
    .optional()
    .catch(undefined),
});
export type AdoptRecord = z.infer<typeof adoptSchema>;
