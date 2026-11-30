/**
 * The encyclopedia entry of a named place: whether one is there, and making one as an unsaved
 * change, exactly as every other new entry in Frontier is made (put in the save queue, then sent).
 */
import { useEffect, useState } from "react";
import { ApiFailure, newDraftId } from "../../../api.ts";
import type { ProjectWork } from "../../../projectWork.ts";

export type EntryStatus = "checking" | "present" | "missing";

/** Whether the entry at `path` is there (saved, or waiting as an unsaved change). */
export async function entryExists(work: ProjectWork, path: string): Promise<boolean> {
  try {
    await work.api.entry(path);
    return true;
  } catch (e) {
    // Only a plain "not there" counts as gone; a failed request says nothing.
    if (e instanceof ApiFailure && e.status === 404) return false;
    return true;
  }
}

/**
 * Makes a new entry as an unsaved change, unless there already is one at that path: an entry from
 * an earlier world, or the author's own, is never written over. Says what happened.
 */
export async function makeEntry(
  work: ProjectWork,
  path: string,
  text: string,
): Promise<"made" | "existed"> {
  if (await entryExists(work, path)) return "existed";
  const key = `entry:${path}` as const;
  await work.queue.put(key, text, {
    kind: "create",
    draftId: newDraftId(),
    revision: 0,
    baseBlob: "",
  });
  await work.queue.sendNow(key);
  return "made";
}

/** Watches whether a linked entry is still there. `again` forces a look (after making one). */
export function useEntryStatus(work: ProjectWork, path: string | null, again = 0): EntryStatus {
  const [status, setStatus] = useState<EntryStatus>("checking");
  useEffect(() => {
    if (!path) return;
    let live = true;
    setStatus("checking");
    void entryExists(work, path).then((ok) => live && setStatus(ok ? "present" : "missing"));
    return () => {
      live = false;
    };
  }, [work, path, again]);
  return status;
}
