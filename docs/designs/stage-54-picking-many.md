# Stage 54: picking many on the map

- **Status:** Approved by Elad on 2026-12-09 with all recommended decisions (1a, 2a, 3a).
- **Board card:** F-49 (Maps: more selection flexibility)
- **Proposal and mockup:** reviewed together with stages 55–57 (`stage-54-57-map-editor.md` and
  its HTML mockup in the project files).

## The approved design

### What's wrong today

- Several things can be picked only by Shift/Ctrl-clicking them one by one, or on a phone by
  turning on "Select several" and tapping each one. Thirty markers in a region means thirty clicks.
- Once several are picked, the panel can only **Group** them or **Delete** them. To move ten
  villages to another layer, or give eight roads the Road style, the author still edits them one by
  one.
- There is no way to say "everything like this": all the rivers, everything in the Names layer,
  every zone with the Marsh style.

### The design

**Picking by area.** With the Select tool:

- **Shift-drag on an empty part of the map draws a box.** Everything that lies *inside* the box
  is picked. Alt is added to the drag to also take what the box only *touches*. Shift-drag over
  picked items adds to the pick; Ctrl/⌘-Shift-drag takes away.
- The Select tool's options bar (the bar under the map bar, as other tools have) gets three
  buttons: **Click · Box · Lasso**. In Box or Lasso a plain drag draws the shape and two fingers
  or the middle mouse button pan. Click stays the default, so a plain drag still pans the map as
  it always has.
- **Lasso** is a free-hand loop. What lies inside it is picked.
- Locked layers and hidden items are never picked. If the box covers locked items, the strip
  says "3 locked left out".

**Picking by kind.** In the right-click menu of an item, and in the panel:

- **Select all like this ▸** Same style · Same kind (all paths, all markers…) · Same layer ·
  Same type (markers whose entries are Settlements, say).
- **Select all** (Ctrl/⌘-A): everything that can be picked in the shown, unlocked layers.
- **Invert the pick** (Ctrl/⌘-Shift-I).
- On a Layers row, ⋯ → **Select everything in this layer**.

**One panel for many.** The "Several picked" card becomes a real panel:

- It opens with a count by kind ("12 picked: 7 markers, 3 paths, 2 zones"). Each kind has a chip.
  Clicking a chip narrows the pick to that kind, so "box the region, then keep only the markers"
  takes two clicks.
- The actions shown are the ones that apply to *all* of the picked items:
  - **Layer** (a picker): moves them all to another layer.
  - **Style** for paths and zones (a picker), **Colour** and **Size** for markers and labels.
    Where the values differ, the control shows "Mixed".
  - **Names on the map** on/off, **Show / Hide**, **Lock**.
  - **Group**, **Duplicate** and **Delete N**, as today.
- **Moving them together.** A drag on any picked item moves all of them. The arrow keys nudge
  them by one screen pixel, or by ten with Shift. One Undo undoes it.
- With 2 or more zones picked, the panel also shows the zone tools of stage 55.

### Phone

- "Select several" becomes a mode switch with three choices: **Tap · Box · Lasso**. In Box or
  Lasso, one finger draws and two fingers pan.
- The panel is the bottom sheet the Several card already uses. The kind chips scroll sideways.

### Keyboard

Ctrl/⌘-A selects all. Ctrl/⌘-Shift-I inverts. Esc clears the pick. Arrows nudge. Delete deletes.
Ctrl/⌘-D duplicates. B and Shift-B are taken (Biomes), so **Box** and **Lasso** have no single
letter of their own: Shift-drag is the box everywhere.

### Empty states

- A box that catches nothing says "Nothing inside the box" in the strip and picks nothing.
- If nothing picked can share a control, the panel shows only Layer, Show/Hide, Lock and Delete.

### Decisions

1. **What a plain drag does with the Select tool.** (a) It pans, as today; Shift-drag boxes, and
   the Box and Lasso modes make a plain drag pick. (b) A plain drag on empty map boxes, as in
   drawing programs, and panning needs Space or two fingers. **Recommend (a).** Panning is what
   people do most on a map, and it keeps every existing habit and test.
2. **Inside or touching.** (a) The box picks what lies wholly inside, and Alt picks what it
   touches. (b) It picks what it touches. **Recommend (a).** Zones are big, so "touching" would
   pick the whole country every time.
3. **Several picked, mixed values.** (a) Show "Mixed", and a choice sets all of them. (b) Hide
   controls whose values differ. **Recommend (a).**

## As built

- **Where it lives.** `map/marquee.ts` finds the shapes inside a box or loop (wholly inside, or
  touching with Alt). `map/pickMany.ts` holds the rest as pure functions: what can be picked,
  Select all, Invert, Select all like this, the kinds picked, the shared settings and Duplicate.
  The gesture machine (`map/gesture.ts`) has a new `marquee` state: a drag on nothing draws a box
  or a loop when `ctx.marquee` is set (Box or Lasso mode, or Shift held in Click mode). A second
  finger lets it go and pinches.
- **Moving together.** With two or more picked, the pointer's drag group is everything picked
  (minus what is locked). A drag on any picked item moves all of them as one step, names placed
  by hand included. The arrow keys nudge them by a pixel (ten with Shift) instead of panning.
- **The panel.** Chips by kind (click keeps only that kind, ✕ leaves it out). Then Layer, Path
  style and Zone style (separately, since styles are per kind), Names on the map, and Label
  colour and size, each showing "Mixed" where the picked differ. The list of what is picked is
  folded under "N picked". Actions: Group, Duplicate, Hide, Delete N.
- **Not built:** a per-item **Lock**. Features have no lock of their own; layers and groups do.
  Marker colour and size exist only on star maps, so the panel offers them for labels only.
- **Same type** reads each entry's type from the server: the map's `entries` now carry `type`
  (its own `type` field, else its folder's).
- **The Select options bar** (Pick by Click · Box · Lasso, Select all) shows once the first
  "Pick a tool" hint is closed, so the two never sit on top of each other. On a phone it shows
  at the top of the map while Select several is on (the pick strip has the foot).
- **Follow-up (2026-12-10, Elad):** the rail's Select button, held down (or right-clicked, or
  ArrowDown), lists Pick by Click · Box · Lasso and Select all; a plain click still picks the
  tool. The options bar stays. The drawing bar (Path, Zone) is one small row on a desktop: how to
  draw moves to screen-reader text and the finish button's tooltip.
- **Duplicate** puts the copies exactly over the originals and picks them, ready to drag.
- **Keys:** Ctrl/⌘-A, Ctrl/⌘-Shift-I, Ctrl/⌘-D, arrows to nudge. Right-click on an empty place
  also has Select all; a Layers row's ⋯ has "Select everything in this layer".
- **Tests:** `pickMany.test.ts` (15), new marquee cases in `gesture.test.ts`, and
  `e2e/mappicking.spec.ts` (desktop and phone).
