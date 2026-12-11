import type { UnpublishedResponse } from "@frontier/schema";
import { ApiFailure } from "../api.ts";
import type { ProjectWork } from "../projectWork.ts";

/**
 * Save & publish from the editor (stage 64): the entry's unsaved change, with the pictures its text
 * embeds that are unsaved too, saved as a version at once, through the same plan and confirm as the
 * review page. Anything that needs the author to look (a merge, a conflict, a change that must go
 * out with others) is left for that page: nothing is merged or published unseen.
 */
export type PublishOutcome =
  /** Saved as a version. `published` are the notes whose own text went in. */
  | { kind: "published"; commit: string; published: string[] }
  /** Nothing differs from the saved version. */
  | { kind: "nothing" }
  /** It needs the review page; `reason` says why, in a sentence. */
  | { kind: "review"; reason: string };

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

export async function publishEntry(
  api: Api,
  { path, text }: { path: string; text: string },
  tries = 2,
): Promise<PublishOutcome> {
  const { drafts } = await api.unpublished();
  const mine = drafts.find((d) => d.path === path);
  if (!mine) return { kind: "nothing" };
  const ids = draftsToPublish(path, text, drafts);
  const plan = await api.plan(ids, [], []);
  if (plan.merges.length > 0 || plan.conflicts.length > 0) {
    return { kind: "review", reason: REVIEW_MERGE };
  }
  // A change that must go out with one not chosen here would be held back: the review page shows
  // them together.
  const chosen = new Set(ids);
  if (plan.groups.some((g) => g.some((id) => chosen.has(id)) && g.some((id) => !chosen.has(id)))) {
    return { kind: "review", reason: REVIEW_GROUP };
  }
  // Cleared by the server's fetch, or the same as the saved version: nothing to save.
  if (!plan.ready.includes(mine.id)) return { kind: "nothing" };
  try {
    const r = await api.confirm(plan.planId, [], versionLine(path, mine.kind === "create"));
    if (r.conflicts.length > 0) return { kind: "review", reason: REVIEW_MERGE };
    return { kind: "published", commit: r.commit, published: r.published };
  } catch (err) {
    // Another save landed between the plan and the confirm: plan again, once.
    if (
      tries > 1 &&
      err instanceof ApiFailure &&
      (err.code === "main_moved" || err.code === "plan_expired")
    ) {
      return publishEntry(api, { path, text }, tries - 1);
    }
    if (err instanceof ApiFailure && err.code === "saved_by_other") {
      return { kind: "review", reason: REVIEW_MERGE };
    }
    throw err;
  }
}
