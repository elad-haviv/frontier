# Stage 49: the map editor's tools, on a globe first

Approved by Elad on 2026-12-08 with all five recommended decisions (FW-38). Built on branch
`claude/project-thread-juaaxi`.

Mockup: `stage-49-globe-map-tools.html` in the project files (Desktop / Phone, Proposed / Today, and a "No picture, no AI
model" switch). Shots: `stage-49-shots/mockup-*.png`.

## What's wrong today

- **One row of ten-plus equal buttons that overflows.** At 1280 px, or with the side pane open,
  Undo, Redo and even the active tool scroll out of sight (`today-desktop-1280-equirect.png`,
  `today-desktop-1440-tool-placeai.png`, the owner's shot).
- **Four kinds of thing look the same.** Drawing, measuring, picture analysis, AI and settings
  share one style. Snap is solid red, like a picked tool. Suggest biomes is always disabled on a
  globe but takes the widest button.
- **The view is split up.** Projection is a select in the title bar, Turn comes and goes, the globe
  has no compass, and zoom is in the far corner.
- **The tools cover the top of the globe**, and option panels stack under them, while the sides
  stay empty (`today-desktop-1440-tool-findareas.png`).
- **Phone:** two rows of 16 unlabeled squares and the title twice (`today-phone-globe.png`).
- **Labels are second-class.** A label is already a map feature, but Layers gives it a generic
  icon and it can only be changed in a form.

## The design

### 1. A tool rail on the map's left edge

A slim floating column (44 px), icons with a tooltip giving the name and key:

- **Draw:** Select `V`, Marker `M`, Path `P`, Zone `Z`, Label `W`.
- **Measure** `R`.
- **Find & suggest:** one button with a small corner mark. It opens a flyout.
- **Undo, Redo**, and **?** for the keys sheet, at the foot.

The active tool gets a soft rust fill and outline, so Done stays the one solid button. The rail
never overflows.

### 2. The Find & suggest flyout

Find areas `F`, Find paths `D`, Place with AI `G`, Suggest biomes `B`, each with one line on what it
does and its key. While one is active the rail button shows its icon. A tool that can't run is
greyed with the reason and a way out:

- On a globe, Suggest biomes: "Works on flat maps for now. Pick Flat at the bottom right."
- No picture: Find areas and Find paths say "Needs a map picture. Add one in Layers" (link).
- No AI model: Place with AI says "Choose one in Settings" (link), instead of vanishing.

### 3. One options bar for the active tool

At the top centre of the map, only when the tool has options, with a one-line caption under it:

- **Path:** Straight | Curved (`C`), Snap split button (toggle `S`, plus a menu: snap to paths,
  zones, markers, labels), "Drawing into Routes ▾", Finish.
- **Zone:** the same, plus the biome picker.
- **Marker:** Snap and the layer. **Label:** "Click the map, then type" and the layer.
  **Measure:** distance, km or miles, Clear. **Select:** no bar.
- **Find areas, Find paths, Suggest biomes:** the main choices (Add / Remove, Make zone) in the bar;
  sliders move to a side-pane tab named after the tool, as Place with AI does now.

### 4. The view cluster, bottom right

`Globe | Flat | Projection ▴` (the menu lists every projection, plus **Show: Relief `H`, Names
`N`**, which today have keys but no button), a compass, and zoom. The compass always shows north;
click it for the Turn panel (heading in degrees, as today, and **Face north**). Dragging spins the
globe.

### 5. A slim top bar

Back, title, save state, Time, Layers, **Done**, ⋯. The ⋯ menu keeps Copy a link, Terrain… (greyed
on a globe with the reason), Keyboard shortcuts, Delete map, and picture export when viewing.
Explore and Up / Down stay in the bar when they apply.

### 6. The map gets the room

Entering edit fits the map to the free area, and the app's left nav collapses to its icon strip.

### 7. Labels as features

Labels work like stage 48's images.

- **In Layers**, a label is a row: grip, a serif **T**, its words, eye, ⋯. Drag to reorder or drop
  on another layer's name. ⋯ has Edit words, Style…, Move into layer…, Move up / down, Delete.
- **On the map, with Select**, clicking a label (or its row) shows a frame:
  drag inside to move it, the **round handle** to turn it (Shift: 15° steps), a **corner** to size
  the text. A bar over the frame holds the **words**, **size**, **colour**, **letter spacing**, the
  angle, and Done. Each change is one Undo step.
- **On a globe** the label lies on the sphere, foreshortens near the edge and fades before the rim.
  A selected label taken round the back stays faint, with a dashed frame, so it can be dragged back.
- **A new label:** Label (`W`), click the map, type. It lands selected, in the bar's layer.
- The saved file doesn't change: words, place, size, colour, turn and spacing are already there.

## Phone vs desktop

- **One bottom row** with names: Select, Marker, Path, Zone, **More tools**, Undo. More tools is a
  sheet: Label, Measure, Redo, Select several, then Find & suggest with the same reasons. A tool
  from the sheet shows its icon and name on the More button while active.
- The **options bar** is one line above the row (Curved is one toggle there, to fit).
- A **view button** on the map opens the View sheet: Globe, Flat, projections, Turn with Face north,
  Relief, Names, Whole map. When the globe is off north a small compass appears under it.
- **Labels:** tap one for the frame with 44 px handles; a style line replaces the options line:
  words, size, colour, **Aa** (spacing and angle), Done.
- Layers is a sheet with the same rows and grips. The title appears once.

## Empty states

- First time in edit: "Pick a tool on the left, or press ? for keys", with a close button.
- No picture or no AI model: the flyout reasons above; picking Find areas anyway shows the reason
  and the link in its options bar and pane tab.
- An empty layer: "Nothing here yet. Drag something in."

## Keyboard

Every tool keeps its key, shown in tooltips, the flyout and the new **?** sheet. `Esc` closes a
menu, then deselects, then returns to Select. A selected label: arrows move it, `[` `]` turn it 1°
(Shift: 15°), `+` `-` size it, Enter edits the words, Delete removes it. Otherwise Shift + arrows
turn the globe. All other keys work as today.

## What doesn't change

The tools, their keys, how drawing works, the Find engines, Time, Styles, and the saved format.

## Decisions

1. **Where the main tools live (desktop).** (a) A vertical rail on the map's left edge; (b) keep a
   horizontal bar, icon only and grouped; (c) a floating bar at the bottom centre.
   **Recommend (a):** the globe's sides are free, it never overflows, and it matches Figma habits.
2. **The analysis and AI tools.** (a) One Find & suggest button with a flyout; (b) each its own
   rail button under a divider; (c) an "Assist" tab in the side pane. **Recommend (a):** four tools
   take one slot.
3. **Tools that can't run on a globe (Suggest biomes, Terrain).** (a) Hide them; (b) show them
   greyed with the reason. **Recommend (b), in the flyout and ⋯ only,** so the rail stays clean but
   nothing is a mystery.
4. **The view controls.** (a) A bottom-right view cluster with zoom and a compass; (b) keep them in
   the top bar but always show Turn. **Recommend (a):** they are about looking, not the document.
5. **Labels along a path or curve.** (a) Not in this stage: labels are straight words, turned
   and placed by hand (the bar's "Along a path" button is left out); (b) now: a label can follow a
   path you pick, or bend along a curve you drag; (c) later as its own stage, with the button shown
   now and greyed "Coming". **Recommend (a), with (b) as the next label stage.** Straight labels
   cover most names and need no new saved fields; following a path needs a new field and its own
   handles. The mockup's button marked "D5" only shows where it would sit.


## As built

- The rail, the Find & suggest list, the options bar (Snap, Straight / Curved, "Drawing into", Finish),
  the view cluster with the compass and zoom, the slim bar, labels as layer items with their frame and
  bar, the keys sheet from the rail and ⋯, and the first-time line are built as above.
- A tool that cannot be used is greyed in the list with its reason, and a way out sits under the list:
  "Add a map picture in Layers", "Choose an AI model in Settings" (a link), "Show the map laid flat".
- Turn on the globe and on the globe laid flat sets the longitude and latitude in the middle; Face north
  brings the middle back to the equator. A projection keeps its three angles, as before.
- On a phone the choice of view is one list (Globe, Flat, the projections) by the compass and zoom, at
  the top right, instead of a View sheet. Relief and Names keep their keys (H, N) and the Relief button
  on the terrain chip; they are not in the projection list, which is a plain select.
- A label's row in Layers has ⋯ and a right-click menu: Edit words and look, Move up, Move down, Move
  into each other layer, Delete. Rows drag between layers as before.
- On a globe a label fades in the outer tenth of the disc; it is not yet foreshortened.
- Entering edit on a desktop folds the side bar to its icons and fits the map; Done gives the side bar
  back as the person keeps it.
