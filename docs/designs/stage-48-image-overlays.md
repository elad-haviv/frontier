# Stage 48: placing and ordering a map's images by hand (F-41, F-42)

Cards: **F-41** "Map image overlays improvements" (drag, resize and rotate on the map; eye icons;
drag to reorder; why aren't images in the layers?) and **F-42** (reorder by dragging), which is
F-41's third point and is built with it.

## What's wrong today

- An image that covers only part of the map (a harbour plan, a storm chart) can only be placed by
  typing four numbers (Left, Top, Right, Bottom) under the target button in its row. You can't see
  what you're doing until you stop typing, and there is no way to turn it at all.
- The Images list uses checkboxes, while the Layers list right under it uses eye icons. Two looks
  for one idea.
- Images are reordered with up and down arrows; layers are dragged by a grip. Two ways again.
- Images sit in their own list, always drawn under every layer, so they can't be put between
  layers or moved from one layer to another the way markers, paths and zones can.

## The design

### 1. Images are map items, in layers, like markers, paths and zones

The separate **Images** list goes away. Every image is an item of a layer, listed in that layer
next to its markers, paths and zones, with the same row: `⋮⋮ grip` · `thumbnail` · `name` · `eye`
· `⋯`.

- **Grip**: drag the row to a new place in its layer, or into another layer (drop it on a
  layer's name to put it on top there). The map is drawn in list order, so an image can sit
  above one layer's roads and under another's markers. On touch, only the grip drags.
- **Eye** shows or hides the image (open eye = shown, closed = hidden, dimmed row), in reading
  and editing alike. Hiding or locking its layer hides or locks it too, and it follows the
  layer's time (dates) like any feature.
- **⋯**: Place on the map, Exact position…, Rename, Move into layer…, Move up, Move down (for
  the keyboard), Fit to the whole map, Take it off the map.
- Images can be put in groups with features (stage 19), and move with the group.
- Existing maps: their images go into a new bottom layer, **Base map**, in their current order,
  so every map looks exactly as before until you move something. A new image goes into the
  current layer, on top.

### 2. Placing an image right on the map

Click an image's row, or click the image itself on the map (Select tool, editing only), and a
frame appears around it:

- **Drag inside** to move it.
- **Corner handles** resize, keeping its proportions (hold Shift to free them).
- **Side handles** stretch one side.
- **The round handle above** turns it about its middle; hold Shift to turn in steps of 15°.
- A small bar over the frame shows the name, its angle (type a number), **Straighten** (back to
  0°), **Opacity** (see decision 4) and **Done**.
- **Exact position…** in ⋯ still opens the four numbers, plus the angle, for exact work.
- Each change is one step for Undo.

An image that covers the **whole map** (a globe's picture, or the base picture of a flat map)
gets no frame and can't be picked on the map, so the base never gets nudged by accident. Its ⋯
has **Exact position…** only. Anything made smaller than the whole map gets a frame.

**On a globe**, an image lies on the sphere: moving it slides it over the surface, the frame bends
with the globe, and turning it turns it about its own middle. The frame's far side, when it goes
round the edge, is drawn faint. The same works on a globe laid flat and on a flat map.

### Phone

- Rows keep their grip in the Layers sheet (44 px); dragging works within and between layers.
- Tapping an image's row closes the sheet and shows the frame on the map with larger handles
  (44 px touch targets). A bar at the bottom replaces the tools while placing: name, angle,
  Straighten, Done. Two fingers still pan and zoom the map while placing.

### Keyboard

With an image's frame shown: arrow keys move it (Shift: ten times further), `[` and `]` turn it
1° (Shift: 15°), `+` and `-` grow and shrink it, Enter or Escape ends placing. In the list, the
row's ⋯ has Move up and Move down, and the row can be focused and shown or hidden with Space,
as layer rows are.

### Empty states

- A map with only its whole-map picture: Base map shows that one row, no frame offered, and
  **Add an image…** at the end of Layers while editing.
- A hidden image can't be placed; its ⋯ › Place on the map shows it first.

## Saved

Each image gets a `layer`, a `rotate` (degrees, clockwise, about the middle) and an `opacity`,
and its place in its layer's order is kept with the features'. The extent stays as it is: the
image's size before turning. A map without layers on its images is read as having them all in
Base map.

How it's drawn (not visible, but it's the cost): images are drawn today on their own surface
underneath everything. To draw them between features, each image is drawn into the feature
drawing at its turn, so the globe's bending of a picture keeps working.

## Decisions

1. **The whole-map picture.** Recommended: **it's an item too**, in Base map, so you can hide it,
   put a layer under it, or drag it anywhere; it just gets no frame and can't be picked by a
   click on the map, so empty land doesn't select it. The alternative is to keep it outside the
   layers, always at the very bottom.
2. **Picking an image on the map.** Recommended: **a click picks the topmost thing under the
   pointer**, image or feature, as for features today (editing, Select tool). Partial images
   only.
3. **Corner handles.** Recommended: **keep proportions** (Shift to free). The alternative is free
   by default, Shift to keep.
4. **Opacity.** Recommended: **an opacity slider in the placing bar**, saved with the image,
   since lining a plan up over the land is far easier when you can see through it. The
   alternative is to leave it out of this stage.

## Approved

Elad approved this design with all four recommended decisions on 2026-12-08.

## As built: what differs from the above

- **Images are drawn with the zones.** Within the map, all zones are drawn first (in layer
  order), then paths, then markers, then labels. An image is drawn at the start of its layer's
  zones, so it can sit above one layer's zones and under another's, but it is always under every
  path, marker and label. Inside one layer, images are listed and drawn before its features; they
  can be reordered among themselves but not placed between that layer's features.
- **Base map comes first in the list**, since the first layer in the Layers list is drawn
  underneath.
- **Groups and dates for images are not built.** Images follow their layer's eye and lock only.
  ⋯ has no "Move into layer…"; drag the row instead.
- Images under the lowest shown zone layer stay on the map's own picture surface; images between
  layers are drawn by a second hidden renderer and copied into the feature drawing at their turn.
