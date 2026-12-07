# Stage 43: private notes on entries

- **For:** Elad Haviv. **Status:** approved by Elad on 2026-12-07 with the decisions below.
- **Board card:** F-39
- **Mockup:** stage-43-private-notes.html (in the project's next-up folder) (desktop, phone, making a picture, what anyone else sees, no notes yet).

## What's missing today

1. **There is nowhere to keep things about an entry that aren't the entry.** The prompt that made
   Mira's portrait, the twist she doesn't know about yet, "check her age against the Salt War":
   today these go into the entry's own text (where every reader sees them), into a comment (which
   readers can see too, and which is meant to be resolved and go away), or outside Frontier.
2. **A picture's prompt is lost.** The picture dialog keeps tries for 7 days, then the prompt that
   made the inserted picture is gone. Making a matching second picture means writing it again.
3. **Comments are the closest thing, and the wrong shape.** They are anchored to a passage, they
   are a conversation, and they are shared with the project.

## The design

**A Notes tab in the entry's side pane**, next to Comments, History and Export, with a lock icon.
It holds *your* notes on the entry: nobody else sees them, not other writers, not owners, not
readers. There is one kind of note: an optional title and a text in Markdown, with a **Copy**
button. Notes can be added, edited in place, reordered by dragging, folded, and deleted (with
Undo, as elsewhere).

**Follow-ups.** Any note can have follow-ups, shown indented under it, and a follow-up can have
its own, up to three levels deep. "Add a follow-up" is under each note. A note with follow-ups
can be folded to its first line, with a count ("2 follow-ups"). Dragging moves a note together
with its follow-ups; dropping it onto another note's indent makes it a follow-up of that note.
Deleting a note deletes its follow-ups (one Undo brings all of them back).

**Search and the AI, per note.** Every note has a switch, **Use in search and AI help**, on by
default. When on, Search finds the entry by the note (marked "in your notes", for you only) and
the writing help and Consult read it as background when *you* use them. When off, the note is only
ever read on the Notes tab; the card shows a small crossed-out sparkle. A new follow-up starts with
its parent's setting. Ask, which other people use, never reads notes.

**The header shows they exist.** The lock button in the entry's toolbar carries a count of your
notes, so you know there is something behind it. With none, the button has no count, and the tab
says what notes are for and offers **Add a note**.

**Never shown to anyone else, never part of the lore.** Notes are kept like comments, as a working
file in the server's state folder (`/data/state/notes.json`), backed up with the rest of the state,
each note with the person it belongs to. They are not in the vault, its git history, Obsidian,
publish, exports, the Gallery, Ask or the graph. The server sends a person only their own notes;
the routes never take a person id from the client.

**They follow the entry.** Rename or move: the notes go with it (as comments do today). Recycle
Bin: they go with it and come back with a restore. An entry deleted for good keeps its notes
under its old address, as comments do today (they come back if an entry of that name is made).

**Phone.** The lock is an item in the entry's More menu ("Private notes (3)"). It opens the Notes
tab in the phone's bottom sheet, as Comments and History do. Follow-ups indent less (a thin line on
the left per level), and reordering is in the note's menu (Move up, Move down, Make a follow-up,
Lift out) instead of dragging.

**Making a picture.** The picture dialog gets one check box under the prompt: **Keep the prompt in
my notes on this entry**, on by default. On Insert it adds a note titled with the picture's name,
holding the prompt, the style and model, with the picture's thumbnail under it.

**Empty and offline.** No notes: one line ("Only you see these: prompts, plans, secrets") and Add
a note. Offline: the notes last seen on this device are shown read-only, with "Notes need a
connection to change".

**Keyboard.** The lock button sits in the toolbar's tab order like the others; no new global
shortcut. In the tab: Tab moves between notes; Enter edits the focused note; Ctrl/Cmd+Enter saves;
Escape cancels; Alt+Up/Down moves a note; Alt+Right makes it a follow-up of the note above, Alt+Left
lifts it out a level. Every button has a label for screen readers.

## Decisions (Elad, 2026-12-07)

- **A. Who sees them:** each person sees only their own notes.
- **B. Shape:** several notes per entry, with follow-ups (nesting).
- **C. Kinds:** one kind, just notes. (The picture dialog's "keep the prompt" check box stays, as a
  plain note.)
- **D. Search and AI:** on by default, with a switch on each note.

## Out of scope

- Notes on maps, chronicles and trees (same store; a later stage if wanted).
- A page that lists every note in the project (search covers finding them for now).
- Sharing a note with another writer.
- Notes in exports.
