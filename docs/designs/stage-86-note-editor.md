# Stage 86: A full editor for private notes

Mockup: https://claude.ai/artifact/SeZeBqUjfcsBbtS2CwgDPE (playable; phone and desktop).
Built 2026-12-29 with every recommendation. The project coordinator chose them so work could go on;
Elad had not yet answered.

Asked by Elad: "open notes in a full editor".

## What's wrong today
A note is written in a five-line plain text box inside the pane. There is no formatting bar, and Markdown marks show raw. Cancel throws the text away without asking.

## The design
- Corner arrows on each note open it in the full editor: title, the text as it reads, and the entry editor's own formatting bar. Hebrew goes right to left.
- **Phone:** it fills the screen. **Desktop:** it takes the reading column; the notes list stays beside it.
- **Empty:** a new note opens with the cursor in its text and "Title (optional)" above.
- **Keyboard:** Ctrl/Cmd+Enter saves, Escape goes back, and the entry editor's formatting keys work.
- Text not saved yet is kept on the device, so an app reload does not lose it.

## Decisions
- **A. When it opens.** Recommended: on a phone, Edit and Add a note go straight to it; on a desktop the small box stays, with the corner arrows for more room.
- **B. Saving.** Recommended: a Save button, and a back arrow that asks when something changed (save, discard, keep writing), as the entry editor's new back arrow does.
- **C. Tools.** Recommended: formatting, lists, links and undo. Comments and AI help stay with entries.

## As built

- The shell draws the editor (`Shell.tsx`, `notes/NoteEditor.tsx`), so it stays open when another tab
  of the side panel is chosen, and it works wherever the notes pane is shown.
- On a desktop the small box also has a "Full editor" button, which takes along what was typed.
- While it is open, the entry editor's save, publish and AI keys belong to the note.
- Unsaved text comes back when the note is opened again, with a way to return to the saved note.
- `dialogs.choose` asks a question with more than one way on.
