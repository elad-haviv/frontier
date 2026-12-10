# Stage 58: editing shapes freely (points, turn, size, flip)

- **Status:** Approved by Elad 2026-12-10 with all recommended decisions (1a, 2a, 3a, 4a). Built; see "As built" at the end.
- **Board card:** F-53 (Maps: edit polygons more freely)
- **Mockup:** `stage-58-shape-editing.html` (Proposed desktop, Proposed phone, Today), artifact
  https://claude.ai/artifact/VdBkVTnsn4matsuNGQrpvb, shots in
  `stage-58-shots/`.

## What's wrong today

- **Points one at a time.** A selected path or zone shows its corners and a "+" on each side. A
  corner can be dragged or removed (right-click), and a "+" adds one. There is no way to pick
  several points, so moving a stretch of coastline means dragging ten corners one by one.
- **Shapes only move.** Paths, zones and everything picked (stage 54) can be dragged and nudged,
  but never turned, sized or flipped. Images and labels already have a frame with turn and size
  handles (stages 48 and 49), so shapes are the odd one out.
- **No numbers.** There is no "turn by 90°" or "make it 50% bigger".
- **Phone.** Corners are small, and nothing else can be done to a shape.

## The design

One idea, used twice: **a frame around what is picked.** Pick shapes and the frame goes round the
shapes. Go into a shape's points and pick some of them, and the same frame goes round just those
points, so turning or sizing part of a polygon is the same skill as turning a whole one.

### 1. The frame (whole shapes)

With the Select tool, anything picked (one path or zone, or many, or a group) gets a thin frame
with eight square handles and a round **turn** handle above it, as images have.

- **Corner handle:** sizes it, keeping its proportions. **Shift** stretches freely. **Alt** sizes
  about the middle instead of the opposite corner.
- **Side handle:** stretches one way only.
- **Turn handle:** turns it about the **pivot** (a small ⊕ in the middle). **Shift** snaps to
  15°. The pivot can be dragged anywhere, e.g. onto a river mouth to swing a river about it.
- **Drag inside:** moves it, as today.
- **Options bar** (one compact row, as Elad likes): ↺ 15° · ↻ 15° · Turn by [ ]° · Size [ ]% ·
  Flip ⇋ · Flip ⇵ · **Edit points**.
- **Markers and labels** that are picked along with shapes move with them (their place turns and
  sizes with the rest); their own look (size, the label's angle) stays. See decision 3.
- **Joined paths** keep their joins: a road ending on a turned border follows it.
- The frame stays upright (north up). After a turn it fits the shape again.

### 2. Points (part of a shape)

**Double-click** a path or zone, press **Enter**, or press **Edit points**, to go into its points.
With several shapes picked, all of their points can be picked together (a shared border edited on
both zones at once). **Esc** or **Done** comes back out.

- **Click** a point picks it. **Shift-click** adds or takes away.
- **Click a line** (the side between two points) picks both its ends. Shift adds the next one.
- **Shift-drag** draws a box; the options bar has **Pick by Click · Box · Lasso** as stage 54 does
  for shapes, so a plain drag can box or lasso points too. Ctrl/⌘-A picks every point.
- **Drag** any picked point to move them all. Arrows nudge (Shift: ×10).
- **Two or more picked:** the same frame appears round them: size, stretch, turn and flip just
  that part of the shape.
- **"+" handles** stay: drag one to add a point there.
- **Strip at the foot:** "4 of 18 points · Delete · Add points between · Done".
  - **Delete** removes the picked points (a zone keeps at least 3, a path 2; the button says why
    when it can't).
  - **Add points between** puts a new point in the middle of every picked line, for finer work.
- **Pull neighbours** (soft editing, a toggle in the options bar with a **Reach** slider): points
  that are not picked but lie within the reach follow the drag, less the further they are, so a
  coastline bends smoothly instead of making a spike. The reach shows as a faint circle.
- Holes and parts of a zone (stage 55 rings) are points like any other.

### Globes

The frame is drawn on the screen as on a flat map, but the change is made on the sphere: turning
is about the axis through the pivot (`turnAbout`, already used for images), and sizing scales the
distance from the pivot along great circles, so a shape keeps its form wherever it is. Moving
stays as it is today (`moveBy`). Shapes on the far side of the globe are left out of the frame.

### Phone

- Pick a shape: the frame shows with **bigger handles** (a finger's reach), and the bottom sheet
  has **Edit points**, ↺ ↻, Flip ⇋ ⇵ and a **Size** field.
- In points, a **tap toggles** a point (no Shift on a phone), and the top strip has
  **Tap · Box · Lasso** and **Pull**. The foot strip is the same as on a desktop.
- One finger on a handle or a picked point edits; two fingers always move the map.

### Keyboard

Enter (or double-click): edit points. Esc: back out. Ctrl/⌘-A: all points. Delete: remove points.
Arrows: nudge. **[ and ]**: turn by 15° (Shift: 1°). **Shift-H / Shift-V**: flip across / up and
down. Alt-drag a corner: size about the middle.

### Empty states

- One point picked: no frame (a point can't be turned); it moves as today.
- Nothing picked in points: the strip says "Click a point, or Shift-drag a box round some".
- A shape whose layer is locked can't go into points: "Its layer is locked".

## Decisions

1. **How to reach points.**
   (a) A mode: double-click / Enter / Edit points. Corners of a selected shape can still be
   dragged one at a time without it, as today.
   (b) No mode: points are always pickable whenever a shape is selected.
   **Recommend (a).** Box-picking points and box-picking shapes both want Shift-drag; a mode keeps
   them apart, and it is what drawing programs do.
2. **What a corner handle does.**
   (a) Keeps proportions; Shift stretches (as image frames do, stage 48).
   (b) Stretches freely; Shift keeps proportions.
   **Recommend (a)**, for one rule across images, labels and shapes.
3. **Markers and labels picked with shapes.**
   (a) Only their places move with the frame; their size and angle stay.
   (b) Labels also turn and grow with the frame.
   **Recommend (a).** Names should stay readable and match their style.
4. **Pull neighbours (soft editing).**
   (a) Build it now, as a toggle with a Reach slider.
   (b) Leave it for later.
   **Recommend (a).** It is what makes coastlines and borders quick to reshape, and it is a small
   addition once picked points move together.

## Not in this stage

Smooth/sharp per point (curves stay per shape), simplify, shared borders between zones, snapping
the frame to other shapes, turning images inside a mixed pick (images keep their own frame).

## As built

- The frame (`components/map/ShapeFrame.tsx`) is an SVG over the map, as the image and label
  frames are. Its pure parts: `packages/geo/src/reshape.ts` (`sizeAbout`: scaling on a flat map,
  and along great circles from the pivot on a globe; `pullWeight`) and `map/reshape.ts` (point
  keys, `reshapeMap`, delete, add between). The page's state is `map/useShapeEdit.ts`.
- Turn by and Size % live in the panel's Shape section (beside Edit points and turn/flip), not in
  the options bar, which keeps one compact row: Pick by, Select all, turn left/right, flip across
  and upside down, Edit points.
- The pivot is dragged through the map's own gestures, so a tap on it still reaches the shape
  under it. A mouse or pen drags it; on a phone a finger in the middle of a shape drags the
  shape, as before, so the pivot stays in the middle there.
- A double-click on a member of a selected group goes inside the group, as before; a second
  double-click then goes into its points.
- On a globe, points on the far side are left out of the frame's box.
- The picked points are drawn on the canvas, under the frame's handles; on a phone the handles are
  bigger and the bottom sheet steps aside when going into points.
- Keys: `[` `]` turn 15° (`{` `}` 1°), Shift+H flips across, Shift+V upside down, Enter goes into
  points, Esc comes out, Ctrl+A picks all points, Delete deletes them, arrows nudge them.

### Added after approval: freehand zones

Elad asked (2026-12-10) for a zone tool that traces: hold and draw round an area, and it becomes a
zone. Held down (or right-clicked), the rail's Zone button lists **Points** (click each corner, as
before) and **Freehand**; the Zone options bar has the same choice (on a phone, only while Freehand is on, so the bar stays
short over the short map), and the button shows a pencil
while Freehand is on. In Freehand a drag draws a loop, as Select's Lasso does; let go and the loop
is simplified (Douglas–Peucker, 2.5 px, `traceZone` in `map/tools.ts`) into a zone, curved when
Curved is on, and selected. Taps do nothing in Freehand; Space-drag or two fingers pan. Paths stay
point by point.
