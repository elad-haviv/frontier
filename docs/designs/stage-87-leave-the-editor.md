# Stage 87: Leave the editor, and private notes in it

Asked by Elad on 2026-12-29: private notes could not be opened while editing, and there was no way
to leave the editor taking back only what was changed on this visit. Discard draft threw the whole
draft away. Elad chose "Back arrow that asks" on 2026-12-29.

## Design

- **A back arrow** in the editor: in the phone's top line, and before the title on a desktop.
- **Nothing changed on this visit:** it leaves at once and makes no draft.
- **Something changed:** it asks "Keep your changes?" with Keep as draft, Discard these changes and
  Keep writing.
- **Discard these changes** puts back what the editor opened with: an earlier draft as it was; with no
  earlier draft, the library's text and no draft; a new entry goes away.
- A reload in the middle of an edit (a phone does this by itself) is the same visit.
- Pictures uploaded meanwhile stay in Media.
- When another device changed the entry too, both texts are kept as before and nothing is asked.
- Without a connection, a draft the server already has cannot be taken back, and the dialog says so.
- **Discard draft** stays in the editor's ⋯ for the whole draft.
- **Private notes** open from the editor's ⋯ and as a Notes tab in its side panel. They are saved on
  their own, apart from the draft.
- The editor's main button says **Publish** in one's own library too (it said "Save a version"),
  and so do the reading page, its panels and its messages. The review page keeps its words.
