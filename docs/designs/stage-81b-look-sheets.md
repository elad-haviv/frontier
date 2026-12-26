# Stage 81b: look sheets and picture prompts

The second step of Studio (see `stage-81-studio.md`, take C "The look book", and its sections 3
and 5). The owner picked "Writing desk first" with the look book as step two, then said
"continue" after the desk and its redesign (stage 83) were live. Built from the look book screens
of the stage 81 mockup; no separate mockup was made for this step.

## What it is

- **One look sheet per entry**, shared by every work and every picture. It is kept in the
  project's state beside the library (`looks.json`), never in the vault, search, Ask or what
  readers see. It follows its entry when the entry is renamed.
- **Lines marked by source.** *From the lore* is a quote the entry holds word for word; the server
  checks this on every save and re-marks a line that fails as *My choice*. *My choice* is the
  author's. *Improvised* is a model's, and stays out of every prompt until accepted.
- **When the entry changes**, a lore line it no longer holds is flagged on the sheet and on the
  wall, with "Keep it as my choice".
- **The lore never says**: gaps a draft found. Each is decided (becomes a line of the author's),
  left open, or dropped. A sheet never changes an entry.
- **Never show**, **variants** (a line can belong to one) and **approved references** (the
  entry's own pictures, ticked).
- **Draft from the entry** (✦): a model lists what can be seen as quotes, and the gaps. Nothing is
  saved by the model; the lines land on the sheet for the author to keep or remove.
- **Prompt in named parts**: Subject (the sheet, word for word), Action, Setting, Camera, Light,
  Style (an art style), Avoid (the sheet's "Never show"). Each part says where it came from.
  "Start from a passage" fills Action, Setting, Camera and Light from a paragraph, marked
  improvised until edited. The joined prompt can be copied, or a picture made with the person's
  own key through the pictures of stage 29, which keeps the exact text with the try.

## Where

- Studio has two rooms, **Works** and **Look book** (`/studio/looks`). A sheet is
  `/studio/looks/sheet?entry=<path>`, with **Sheet** and **Prompt** views.
- On a work's page, each entry in the Lore margin links to its **Look sheet** and to a **Picture
  prompt** that starts from the selection, or the paragraph the cursor is in.
- **Make a picture** in the editor offers "Use the look sheet" when the entry has one.

## Phone and desktop

Desktop: two columns (references, variants and "never show" beside the lines; the parts beside
the joined prompt). Phone: one column, lines first.

## Code

- `packages/schema/src/looks.ts`
- Server: `studio/looks.ts` (store), `ai/lookSheet.ts` (draft and scene parts),
  `routes/looks.ts`; tests in `test/looks.test.ts`.
- Web: `pages/LookBook.tsx`, `pages/Looks.css`, `components/looks/`; e2e
  `studiolooks.spec.ts`.

## Not built yet

- "Every picture of it" as a contact sheet, and marking pictures made before the sheet.
- "Propose to the lore" from a gap, and the character sheet's non-visual side per work.
- A prompt with several subjects, and "Write for" a given picture model.
- Reference pictures are not sent to the picture model; they are for the author's eye.
- The Made tab on a work's page.
- Not tried on a real model: the tests use a stand-in. Whether a sheet holds a look across many
  pictures is unknown.
