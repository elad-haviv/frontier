# Stage 79: Select many files in the Media library

Asked by Elad on 2026-12-26: a Select button next to Add, to select many files, remove them, add them
all to a playlist, tag them in bulk, and so on.

Approved by Elad on 2026-12-26 with every recommended decision.

Mockup: https://claude.ai/artifact/7to1DWwrAfsTkSNz5x1rgN

## 1. What's wrong today

- Every action is on one file: its ⋯ menu, or its viewer. Tagging twenty files means opening twenty viewers.
- Dragging onto a playlist takes one tile at a time, and does not work on a phone.
- The Maps page already selects many (stage 39), so Media should work the same way.

## 2. Design

- **Select** sits left of Add. While it is on, a click anywhere on a tile ticks it instead of opening it.
- On a computer a tick also shows when the mouse is over a tile, so Select is not needed to start.
  Shift+click ticks the run between two tiles.
- **The bar** at the foot of the page, the same as on Maps: how many are selected, Select all, then
  Playlists…, Tags…, Play, Copy links, Delete… and ✕.
- **Playlists…** and **Tags…** open the same small panel: a tick when all the files have it, a dash when
  some do, and "Make …" when what is typed is new. The selection stays, so both can be done in one go.
- **Play** plays the selected films and sounds in the player bar. It is grey when there are none.
- **Copy links** copies `![[name]]` for each file, one per line, to paste into an entry.
- **Delete…** asks once for all: which files, which entries show them, which go at once (never
  published) and which go on publish. Undo takes back the ones that go on publish.
- **Dragging** a ticked tile onto a playlist takes every ticked file along.
- **In a playlist** there is a Select too, and the bar has Take out in place of Delete.

## 3. Phone and desktop

- Phone: Select is an icon beside Add; pressing and holding a tile starts too. The top line shows the
  count, ✕ and All. The actions are along the bottom, and the panels are sheets. The player bar is hidden
  while selecting; the sound goes on.
- Desktop: the bar floats above the player bar.

## 4. Empty states and readers

- Nothing ticked: the bar says "0 files selected" and its actions are grey.
- An empty playlist has no Select. Its text says how to fill it from the library.
- Readers get Select with Play and Copy links only.

## 5. Keyboard

Ctrl/Cmd+A selects all shown, T opens Tags, L opens Playlists, Delete deletes (or takes out, in a
playlist), Esc closes the panel and then ends the selection.

## 6. Decisions (recommended)

1. The selection stays when the tab, the search or a filter changes, so files can be gathered from several
   places. The bar and the delete question say how many are not in sight. Otherwise: changing clears it.
2. Files join a playlist at its end, in the order shown on the page, and one already in it is not added
   again. Otherwise: in the order they were ticked.
3. In a playlist, the bar takes files out of the playlist and never deletes them from the library.
4. Play and Copy links are included beside what was asked for.

## As built

- The bar, the phone's two bars and the panel share the maps' styles (`Maps.css`), and the long press and
  the toolbar's arrow keys moved to `components/ui` for both pages.
- Where the page is narrow, as with the Library pane open, the bar shows icons only, named on hover.
- A file already waiting to be renamed or deleted is left as it is by Delete, and the question says so.
- A file that is in a playlist twice is ticked as one, and Take out takes both places.
- Pressing and holding works on a playlist's rows too.
