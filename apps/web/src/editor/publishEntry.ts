import type { UnpublishedResponse } from "@frontier/schema";
import { ApiFailure } from "../api.ts";
import type { ProjectWork } from "../projectWork.ts";
import { changeName } from "./changeName.ts";

/**
 * Save & publish from the editor (stage 64): the entry's unsaved change, with the pictures its text
 * embeds that are unsaved too, saved as a version at once, through the same plan and confirm as the
 * review page. Anything that needs the author to look (a merge, a conflict, a change that must go
 * out with others) is left for that page: nothing is merged or published unseen.
 */
export type PublishOutcome =
  /** Saved as a version. `published` are the notes whose own text went in. */
  | {
      kind: "published";
      commit: string;
      published: string[];
      /** The rename or move that went out with it, for the entries read lately to follow. */
      renames: { from: string; to: string }[];
      /** The entry's text before and after, when its text went in; `before` is null for a new one. */
      change?: { before: string | null; text: string };
    }
  /** Nothing differs from the saved version. */
  | { kind: "nothing" }
  /** It needs the review page; `reason` says why, in a sentence. `stale`: what was shown is old. */
  | { kind: "review"; reason: string; stale?: true };

type Api = Pick<ProjectWork["api"], "unpublished" | "plan" | "confirm">;

/** The names of the pictures a text embeds, as `![[name]]` writes them, in lower case. */
export function embeddedNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const m of text.matchAll(/!\[\[([^\]|#]+)/g)) names.add(m[1]!.trim().toLowerCase());
  return names;
}

/** The unsaved changes that go out with the entry: its own, and the new pictures it embeds. */
export function draftsToPublish(
  path: string,
  text: string,
  drafts: UnpublishedResponse["drafts"],
): string[] {
  const embeds = embeddedNames(text);
  return drafts
    .filter(
      (d) =>
        d.path === path ||
        (d.binary && d.kind !== "delete" && embeds.has(d.path.split("/").pop()!.toLowerCase())),
    )
    .map((d) => d.id);
}

/** The line the version is saved with: "Edit Void", or "Add Void" for a new entry. */
export function versionLine(path: string, creating: boolean): string {
  const name = path.split("/").pop()!.replace(/\.md$/i, "");
  return `${creating ? "Add" : "Edit"} ${name}`;
}

const REVIEW_MERGE =
  "Someone else saved this entry meanwhile. Look over the two texts before saving.";
const REVIEW_GROUP =
  "This change goes out together with other unsaved changes. Review them together.";
const CHANGED_SINCE = "This change is newer than what was shown. Read it again before publishing.";

/**
 * The line for a change published from the entry page: its text, its rename or move, or both.
 * "Move Void to Lore/Planes", "Rename Void to The Void", "Delete Void".
 */
export function entryVersionLine(
  path: string,
  kind: "create" | "edit" | "delete" | null,
  to: string | null,
): string {
  const name = stem(path);
  if (kind === "delete") return `Delete ${name}`;
  if (to === null) return versionLine(path, kind === "create");
  const where = to.includes("/") ? to.slice(0, to.lastIndexOf("/")) : "the top of the library";
  const toName = stem(to);
  const line = toName !== name ? `Rename ${name} to ${toName}` : `Move ${name} to ${where}`;
  return kind === "edit" ? `Edit and ${line[0]!.toLowerCase()}${line.slice(1)}` : line;
}

function stem(path: string): string {
  return path.split("/").pop()!.replace(/\.md$/i, "");
}

type Drafts = UnpublishedResponse["drafts"];
type Renames = UnpublishedResponse["renames"];

const VERB = { create: "Add", edit: "Edit", delete: "Delete" } as const;

/** What to publish, out of what waits now. */
type Picked = {
  draft?: Drafts[number] | undefined;
  move?: Renames[number] | undefined;
  /** The text whose embedded pictures go along; the draft's own without it. */
  text?: string | undefined;
};

/**
 * Publishes an entry's unsaved change at once. `text` is the editor's text (its embedded pictures
 * go with it); without it the saved draft's text is used. With `moves`, a rename or move waiting
 * for the entry goes out too (the entry page's "Publish", stage 74).
 */
export async function publishEntry(
  api: Api,
  { path, text, moves = false }: { path: string; text?: string | undefined; moves?: boolean },
): Promise<PublishOutcome> {
  return publishPicked(api, ({ drafts, renames }) => ({
    draft: drafts.find((d) => d.path === path),
    move: moves ? renames.find((r) => r.from === path) : undefined,
    text,
  }));
}

/**
 * Approve on the list of unpublished changes (stage 88): the one change the person is looking at.
 * A draft that was written on since the list was read is not published unseen.
 */
export async function publishOne(
  api: Api,
  shown: { draft: Drafts[number] } | { move: Renames[number] },
): Promise<PublishOutcome> {
  return publishPicked(api, ({ drafts, renames }) => {
    if ("move" in shown) return { move: renames.find((r) => r.id === shown.move.id) };
    const draft = drafts.find((d) => d.id === shown.draft.id);
    const same =
      !draft ||
      (draft.text === shown.draft.text &&
        draft.kind === shown.draft.kind &&
        draft.mainText === shown.draft.mainText);
    return same ? { draft } : CHANGED_SINCE;
  });
}

/** `pick` chooses from what waits now, or says in a sentence why it needs a look first. */
async function publishPicked(
  api: Api,
  pick: (now: UnpublishedResponse) => Picked | string,
  tries = 2,
): Promise<PublishOutcome> {
  const now = await api.unpublished();
  const picked = pick(now);
  if (typeof picked === "string") return { kind: "review", reason: picked, stale: true };
  const { draft: mine, move, text } = picked;
  if (!mine && !move) return { kind: "nothing" };
  const path = mine?.path ?? move!.from;
  const ids = mine ? draftsToPublish(mine.path, text ?? mine.text, now.drafts) : [];
  const renameIds = move ? [move.id] : [];
  const plan = await api.plan(ids, renameIds, []);
  if (plan.merges.length > 0 || plan.conflicts.length > 0) {
    return { kind: "review", reason: REVIEW_MERGE };
  }
  // A change that must go out with one not chosen here would be held back: the review page shows
  // them together.
  const chosen = new Set([...ids, ...renameIds]);
  if (plan.groups.some((g) => g.some((id) => chosen.has(id)) && g.some((id) => !chosen.has(id)))) {
    return { kind: "review", reason: REVIEW_GROUP };
  }
  // Cleared by the server's fetch, or the same as the saved version: nothing to save.
  const textReady = mine !== undefined && plan.ready.includes(mine.id);
  const moveReady = move !== undefined && plan.renames.some((r) => r.id === move.id);
  if (!textReady && !moveReady) return { kind: "nothing" };
  // A map or a chronicle is named by its title, not by its file.
  const line =
    textReady && !moveReady
      ? `${VERB[mine!.kind]} ${changeName(mine!).name}`
      : entryVersionLine(path, textReady ? mine!.kind : null, moveReady ? move!.to : null);
  try {
    const r = await api.confirm(plan.planId, [], line);
    if (r.conflicts.length > 0) return { kind: "review", reason: REVIEW_MERGE };
    return {
      kind: "published",
      commit: r.commit,
      published: r.published,
      renames: moveReady ? plan.renames.filter((x) => x.id === move!.id) : [],
      ...(textReady && !mine!.binary
        ? { change: { before: mine!.mainText, text: mine!.text } }
        : {}),
    };
  } catch (err) {
    // Another save landed between the plan and the confirm: plan again, once.
    if (
      tries > 1 &&
      err instanceof ApiFailure &&
      (err.code === "main_moved" || err.code === "plan_expired")
    ) {
      return publishPicked(api, pick, tries - 1);
    }
    if (err instanceof ApiFailure && err.code === "saved_by_other") {
      return { kind: "review", reason: REVIEW_MERGE };
    }
    throw err;
  }
}
