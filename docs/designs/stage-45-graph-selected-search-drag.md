# Stage 45: the graph, a Selected tab, search dimming and dragging nodes

- **For:** Elad Haviv. **Status:** approved by Elad on 2026-12-07 with the recommended decisions; built.
- **Board cards:** F-20 (Selected tab and phone Details sheet), F-21 (drag a node), F-22 (dim nodes that don't match a search). Three left-overs of stage 14, built together because all three change the graph page.
- **Mockup:** stage-45-graph-selected-search-drag.html (in the project's next-up folder).

## What's wrong today

1. **Selecting a node shows only a small card** at the foot of the canvas (name, folder, Open). To
   see what an entry links to, or what links to it, you have to open it and leave the graph.
2. **Find jumps to one entry.** It can't answer "where in this graph are all the Vales?".
3. **Nodes can't be moved.** A drag on a node pans the whole graph, so a tangled spot can't be
   pulled apart by hand.

## The design

**F-20 Selected tab.** The side bar gets a third tab, **Selected**, next to Entries and Filters. It
opens by itself when you select a node and shows: the name, type and folder, **Open**, **Show only
its neighbours** (the graph's existing local view), then **Links out** and **Links in**, each a list
of entries with a colour dot and their type. Choosing a row selects that entry and centres it. With
nothing selected the tab says "Select an entry on the graph". The card at the foot stays.

**Phone.** There is no side bar on a phone, so the foot card gets a **Details** button that opens a
bottom sheet with the same content (as Filters does today). Choosing a link row selects it and
keeps the sheet open, so you can walk the graph through its links.

**F-22 Search dimming.** Typing in Find dims, live, every node that doesn't match (name, alias or
path, as Find searches today) to 18% and the edges between non-matches with them. The field shows
"3 matches" and a clear button. Enter still selects and centres the first match; Escape clears the
search. Clearing the text restores the graph. Dimming uses the same lighting the legend rows use, so
a legend row and a search can't fight: the search wins while text is in the field.

**F-21 Dragging a node.** With a mouse, pressing on a node and dragging moves it; its direct
neighbours follow at about half the distance, like pulling a bead on a string. Dropping pins it:
the node stays where you put it (a small pin shows). **Re-arrange**, in the tip at the foot of the
canvas, releases every pin and lets the layout settle again. Pressing on empty space still pans.
Positions are kept for the session only and aren't saved.

**Touch.** A one-finger drag pans, as now. A **long press** (about 0.4 s) on a node picks it up, with a small
vibration where the phone has one, and then the finger moves the node. A tap still selects.

**Keyboard.** Selected tab and rows are ordinary buttons in the tab order. Alt+arrows nudge the
selected node (and pin it), the keyboard's way to drag. "/" still focuses Find; Escape in Find clears.
The live region announces "3 matches" and "Moved Ezob".

**Offline.** The same as the graph today: all three work on the cached graph.

## Decisions to make

1. **Search dims as you type, or only after Enter?** *Recommended: as you type*, with the count and
   a clear button. After Enter would make a quick look a two-step task.
2. **After a drop, does a node stay pinned?** *Recommended: yes, until Re-arrange.* The alternative
   is that the layout pulls it back, so a hand-made arrangement can't be kept.
3. **Dragging on touch.** *Recommended: long press.* The alternative is no dragging on touch, as
   stage 14 decided, to avoid a fight with panning.
4. **Selected tab: open on its own when a node is selected?** *Recommended: yes on desktop, no on
   phone* (where the sheet would cover the graph; Details opens it).

## As built

- The Selected tab has no "Show only its neighbours" button: the graph page has no local view to
  switch to (an entry's own Graph tab is that view).
- **Re-arrange** appears beside the zoom buttons once a node has been carried, instead of a tip
  that is always there.
- Dragging is on the graph page only, not in an entry's Graph tab.
