# Stage 63: Trees as a canvas, apart from the entries

- **Author:** Elad Haviv
- **Status:** Approved 2026-12-11 with every recommended decision (A–D); built in this stage.
- **Parent:** [Stage 30, Trees](stage-30-trees.md) (its decision A is reversed here), stage 33
  (relations from prose), stage 62 (AI apps connector).
- **Mockup:** https://claude.ai/artifact/1BtcXdksmVkjoeLWaup3dF (desktop and phone; drag cards on the Board look, add a
  tie, the entry's In trees tab, the one-time copy notice).

## What's wrong today (checked in the code)

1. **A Tree has no ties of its own.** A tree in `.frontier/trees.json` keeps only its name, kind,
   start entry, direction and what is folded. Everything it draws comes from the `relations:` list
   in each entry's frontmatter (`GET /api/relations` reads every entry and merges both sides).
2. **Drawing a tree rewrites entries.** Every + on a card, "+ Add a relation" in the Relations tab,
   an accepted AI proposal and the connector's `add_relation` go through `POST /api/relations`,
   which adds a `relations:` item to an entry's text, as an unpublished change. Building a
   five-person family made seven entry changes in my test. The footer of every tree says so: "The
   relations are written on the entries."
3. **So a tree cannot be a sketch.** You cannot try "what if Wren were Corin's half-sister" on a
   canvas without changing Wren's entry, and two trees cannot show the same people differently.

## The proposed model

**A Tree is a canvas that keeps its own ties.** Entries are never written by a tree.

- Each tree in `trees.json` gains `ties`: `{ id, a, what, b, with?, how?, when? }`, where `a` and
  `b` are entry paths (or `?Name` for a name with no entry, drawn as a dashed card). Same kinds as
  today (parent/child, partner, descends from, serves, rival, and the ones you make).
- The tree draws only its own ties. The family, descent and hierarchy layouts, folding,
  generations, "How are they related?", the checks (from the entries' born and died dates, read
  only) and the rival overlay all work as now, on the tree's ties.
- **A new look, Board**, replaces "Something else": cards go where you drop them and any tie is a
  labelled line between two cards. In the automatic looks you can also drag a card to nudge it;
  the nudge is saved in the tree and "Tidy up" clears it.
- Adding on a card (+ above, below, beside) adds a tie to this tree only. "Write the entry" on a
  dashed card makes an empty entry and nothing else.
- Footer: "Ties are kept in this tree. Entries are not changed."
- Saving: a tree change is a library-file change like folding is today (saved through the same
  queue, offline included), not an entry draft. Renames and deletes follow as for maps.

## What happens to the `relations` already in entries

- **Copied once, then left alone.** On the first open after the update, each existing tree copies
  in the relations it draws today, so every tree looks exactly as it did. A notice says "Copied 9
  ties from the entries into this tree. The entries were not changed." Frontier then stops reading
  `relations:` from entries.
- The `relations:` lines stay in the entries' text as ordinary frontmatter (shown under Properties
  like any other field). The Trees page shows a notice, "12 entries still have relations lines.
  Remove them from the entries", as one set of changes you review and publish, and "Keep them"
  hides the notice. Nothing is removed without that.
- A new tree can start from them too: New tree › "Start from relations written in entries" when
  any exist.

## The features that used relations

| Feature | Today | Proposed |
| --- | --- | --- |
| Tree drawing, + on cards | entry relations, writes entries | the tree's own ties |
| Relations tab on an entry | the entry's relations, + Add writes the entry | **In trees**: each tree the entry is in, with its ties there ("child of Aldric Vane in House Vane"), Open tree, and + Add to a tree (pick the tree) |
| Backlinks and Graph | links in `relations:` counted as links | ties are not links; backlinks and the Graph show only what the text links. (Graph lines for tree ties stay on the "later" list.) |
| AI relations from prose (stage 33) | Accept writes the entry | Accept adds a tie to a tree you pick ("Add to: House Vane"); the inbox remembers the last tree |
| Types table | hides `relations` | unchanged |
| Chronicle "relations" | span rules, unrelated | unchanged |
| Connector (stage 62) | `add_relation` / `remove_relation` write entries, `get_relations` reads entries | `add_tie`, `remove_tie` take a `tree`; `get_tree` returns a tree's cards and ties; `create_tree` can take ties; `get_relations` becomes "which trees is this entry in, and how". The Frontier skill and the guide say ties live in Trees and never in entries. |

## Phone and desktop

Desktop is today's tree screen, with the Board look added to the look switch and drag on cards.
The phone keeps One at a time (from the tree's ties) and Tree; on the Board look a long press picks
a card up to move it, so a pan never moves a card by mistake.

## Empty states

- A new empty tree: one card (the start) and "Add someone above, beside or below. Ties stay in
  this tree."
- A new Board: "Drop entries here" with + Add entry and a hint to drag from one card's edge to
  another to tie them.
- An entry in no tree: In trees says "Not in any tree yet" with + Add to a tree.

## Keyboard and screen readers

As today (arrows, Enter, A, C, F, /). On the Board, Shift+arrows move the focused card by one grid
step, T starts a tie from it and Enter on another card finishes it. The read-out says "in this
tree".

## Decisions

- **A. Where ties live.** Recommended: **in each tree** (a canvas; two trees may differ).
  Alternative: one shared ties file for the project that every tree draws from (one truth, but
  a sketch in one tree changes the others).
- **B. Existing entry relations.** Recommended: **copy once into the trees that use them, then
  stop reading them; leave the text, with an optional clean-up from the Trees page.** Alternatives: keep
  reading them alongside tree ties (two sources, confusing), or ignore them (existing trees go
  blank).
- **C. Placing cards.** Recommended: **automatic looks plus drag to nudge, and a new free Board
  look.** Alternative: automatic looks only (smaller change).
- **D. AI and the entry tab.** Recommended: **keep AI relation proposals, landing in a tree you
  pick; the Relations tab becomes In trees.** Alternative: drop AI relation proposals.
