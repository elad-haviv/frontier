# Stage 64: Save & publish from the editor

## What's wrong today

Done in the entry editor leaves the text as an unsaved change. To make it the saved version the
author goes to "Your unpublished changes", reviews, types a line and presses Publish, even for a
one-word fix to one entry.

## Design

Done becomes a split button: **Done** as before, and a chevron beside it that opens one item,
**Save & publish** (`Ctrl+Shift+Enter`; "Save as a version" in a personal library).

It sends the text at once, then saves a version of the entry through the same plan and confirm as
the review page:

- The unsaved pictures the text embeds (`![[name]]`) go out with it, so the saved entry never
  points at a picture that is not saved.
- The version's line is written for the author: "Edit <entry>", or "Add <entry>" for a new one.
- Nothing is merged unseen: when someone else saved the entry meanwhile, or the change must go out
  together with other unsaved changes, it opens the review page with a note saying why.
- When `main` moves between the plan and the confirm, it plans again once.
- Offline, the item is disabled with the reason. On success it goes to the entry, with a toast.

Who sees it: everyone who can edit (writers and owners). Saving a version is a writer's right
already (`POST /publish/*` is `writer` in the role table), so there is no new permission.

Phone: the split button sits where Done sits today, in the top line; the menu opens below it.

## Decisions (recommended, pending approval)

1. The version's line is written automatically ("Edit Void").
2. Merges and conflicts still go to the review page.
3. Embedded unsaved pictures are published with the entry.
