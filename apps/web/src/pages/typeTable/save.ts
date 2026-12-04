/**
 * A cell written from the table (stage 36) goes through the save queue like any change to the
 * entry: it is the entry's text with one key changed, kept on this device at once and sent when
 * it can be, into the entry's draft (or a new one).
 */
import { ApiFailure, newDraftId } from "../../api.ts";
import { projectWork } from "../../projectWork.ts";
import type { PutMeta } from "../../sync/queue.ts";

/**
 * Changes an entry's text through the save queue. Its text is what this device has not sent yet,
 * else the server's (or the device's copy of it, offline). Returns false when nothing changed.
 * Throws an ApiFailure or an Error with words to show.
 */
export async function changeEntry(
  path: string,
  change: (text: string) => string,
): Promise<boolean> {
  // The project the table is in: the person may switch while the entry is read.
  const work = projectWork();
  const key = `entry:${path}` as const;
  const unsent = await work.queue.get(key);
  let text: string;
  let meta: PutMeta = {};
  if (unsent && unsent.kind !== "delete" && typeof unsent.value === "string") {
    // A record waiting keeps its own draft and base; it takes the new text.
    text = unsent.value;
  } else {
    const entry = await work.api.entry(path);
    if (entry.readOnly) throw new ApiFailure(0, "read_only", "This file is read-only.");
    text = entry.text;
    meta =
      entry.draft && entry.draft.kind !== "delete"
        ? {
            kind: entry.draft.kind,
            draftId: entry.draft.id,
            revision: entry.draft.revision,
            baseBlob: entry.blob,
          }
        : { kind: "edit", draftId: newDraftId(), revision: 0, baseBlob: entry.blob };
  }
  const next = change(text);
  if (next === text) return false;
  await work.queue.put(key, next, meta);
  return true;
}
