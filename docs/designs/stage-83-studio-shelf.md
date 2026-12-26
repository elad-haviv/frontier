# Stage 83: A friendlier Studio

Asked by Elad on 2026-12-26, after trying Studio on his own world: "Can't you give the studio itself a better looking UI with cards and something more user friendly? Consult an expert designer and an expert UX/UI engineer and make something better looking."

Mockup: `stage-83-studio-shelf.html` beside this file.

## 1. What's wrong today

- **A work is one underlined link and a grey line.** A 47,000-word book looks the same as a note.
- **The empty Studio opens on a form**, with "Kind" and "Standing" before you have met either word. It reads as an admin screen.
- **Bringing in is a blind one-click step, and both buttons are wrong for the book.** "Bring in as one work" would make 38 parts, with the outline, the story bible and the notes mixed in as chapters. "A work for each file" would make 38 works. Nothing shows what will happen first.
- **The numbers mislead.** "38 files, about 109,100 words" reads as the book's size. The book is 33 chapters and about 47,000 words.
- **No way to pick up where you stopped.** Opening a work lands on its first part.
- **Delete is the only action on a work.** No rename, no change of kind or standing from the shelf.
- **"Appendices" is storage talk**, and the opening line explains architecture, not what to do.
- On the work's page: native dropdowns, a tint on the line being edited that looks like a selection bug, and an icon-only button for the continuity read.

## 2. Who was asked

| Expert | What they changed |
| --- | --- |
| Product and visual designer (writing tools) | Each work as a small typographic book cover, coloured by kind, with its first line in italics; the page as a raised sheet on a desk; the outline as a contents page; "New work" as a dialog with picture tiles. |
| UX/UI engineer | Bringing in as a review step with a ticked file list and a live count; a card continues where you stopped; a "⋯" menu for rename, kind, standing, delete; what needs you shown on the card; standing not asked at the start; keyboard, screen reader and phone rules. |

They agreed on cards in a grid, on a checklist before bringing in, and on moving Delete into a menu. They differed on one thing: whether to ask for standing when a work starts (decision 3).

## 3. The design

### The shelf

- Serif "Studio" title, one line under it ("Write stories, books and scripts from your lore."), and two buttons at the top right: **New work** and **Bring in**.
- A grid of cards, three across on a desktop, newest edit first. No sort or filter until there are many works.
- **A card** is a small book cover that needs no picture:
  - a cover band tinted by kind (book slate blue, story teal, script plum, other grey) with a darker spine, the kind in small capitals and the title in serif;
  - the first line of the text, in serif italics;
  - "33 chapters · 47,200 words" (chapters for a book, scenes for a script, parts otherwise);
  - a thin bar in three segments for final, draft and sketch;
  - the standing as a quiet label, and "Edited 2 days ago";
  - only when something needs you, a line in amber: "3 to rule on" or "Lore changed under 2 parts". Each is a link straight to that tab.
- **Clicking a card continues where you stopped**; its foot says "Continue: Chapter 12".
- **"⋯" on a card**: Open the contents, Rename, Change kind, Change standing, Delete.

### First visit

No form. Two large cards side by side: **Start something new**, and **Bring in writing you already have**, which names the folders it found with honest numbers ("Book Project: 33 chapters and 5 other files").

### New work

A dialog. "What are you writing?" as four tiles (Story, Book, Script, Something else), then the title. Enter starts it and lands in the first part.

### Bring in

"Review and bring in" opens a checklist, not a one-click copy:

- the title, filled in from the folder's name, and the kind, guessed;
- the files in reading order with word counts and ticks, grouped as "Chapters (33)" and "Other files (5)". Chapters are ticked. The outline, the story bible and the notes are not;
- a separate tick for the notes: "Turn the 12 flags in the notes into ledger rows";
- one choice: "One book with 33 chapters" or "33 separate works". The guess is one work when the files are numbered or sit in a chapters folder, and separate works otherwise (right for My Works, which holds a story, a script and a narration copy);
- the button says what will happen: "Bring in 33 chapters, about 47,000 words";
- a line under it: "Your files stay where they are. This makes a copy you can edit."

### The work's page

- **The page is a sheet**: raised paper with a hairline border, centred on the cooler desk. The tint on the line being edited goes.
- **Sketch / Draft / Final** as a three-step pill with the outline's dots, instead of a dropdown. Above the title, a faint "Chapter 4 of 33".
- **The outline reads as a contents page**: numbered serif titles, the dot, the word count at the right, and the work's total and progress bar at the top. Delete moves away from the move arrows into a "⋯".
- **The header says where you are** ("Studio / The Lamp / At the harbour") with previous and next part buttons.
- **The continuity button has a name** ("Check against the lore"), and each ledger answer gets one line saying what it does. After an answer, Undo.
- The margin remembers its last tab.

## 4. Phone and desktop

- Desktop: cards three across; dialogs centred.
- Phone: one column of cards, the cover band a little shorter; "⋯" is a 44px target; dialogs are full-height sheets with the action button fixed at the bottom and the file list scrolling inside.

## 5. Other states

- Loading: three grey card shapes, not "Opening Studio".
- Nothing found to bring in: the first visit shows only "Start something new".
- After bringing in: a notice with "Open".
- A failed bring-in changes nothing and says why.

## 6. Keyboard and screen readers

- Cards are a plain list. The title is the one link, stretched over the card; "⋯" is its own stop, named "More for <title>"; the amber lines are links.
- The progress bar has words behind it ("12 final, 18 draft, 3 sketch").
- F2 on a card renames it. After a dialog the focus returns to the card; after a delete, to its neighbour.
- In the bring-in list, Space ticks a file and the count on the button is read out as it changes.

## 7. Decisions

1. **What a card click does.** Continue at the part you last edited (recommended), or open the first part.
2. **Notes, outline and story bible when bringing in.** Leave them out and turn the notes' flags into ledger rows (recommended), or bring them in as parts. You can tick any of them either way.
3. **Standing when a work starts.** Don't ask: start Outside canon and say so in one line, changed later from the card or the margin (the engineer's view, recommended). Or ask up front with three choices, each with what it means (the designer's view).
4. **Covers.** Colour and type by kind now (recommended), with a picture from Media as a later option. Or wait for pictures.

## 8. Building it

- The list of works also returns: the last edited part, counts by sketch/draft/final, the first 160 characters, and how many parts quote lore that changed.
- A found folder also returns its files with a title, a word count and a guess of chapter, other or notes, and a suggested choice of one work or many.
- Bringing in takes the chosen files, the title and whether the notes' flags become ledger rows. Notes files stop becoming parts unless ticked.
- No change to how works are stored. Works already made keep working.

## As built

Approved by the owner on 2026-12-26 ("Build it as shown"), with the four recommended decisions:
a card click continues at the part edited last; notes, outline and story bible are left out when
bringing in, and the notes' flags become ledger rows; standing is not asked at the start (a work
starts Outside canon); covers are typographic, coloured by kind.

- Server: the works list carries what a card shows (`last`, `statuses`, `excerpt`, `changed`); an
  offer lists its files with a role (`chapter`, `other`, `notes`); bring-in takes `include`,
  `title`, `kind` and `flags`.
- Web: `pages/Studio.tsx` (shelf, cards, New work and Bring in dialogs), `pages/WorkPage.tsx`
  (sheet, outline as contents, state pill, "Check against the lore", one line per ruling, Undo).
  The margin remembers its last tab on the device; `?tab=ledger|lore` from a card wins.

Differs from the mockup:

- After bringing in, the shelf stays open with a line saying what was brought in, instead of
  opening the work.
- "Continue: <part>" shows on a card only when the work has more than one part.
- The margin's own cards are now `st-slip` in the styles; `st-card` is the shelf card.
- Covers with pictures are not built.
