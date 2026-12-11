# Stage 60: the same row actions for features as for layers

## What's wrong today

In the map editor's Layers pane, rows grew one stage at a time and never got evened out:

| Row | Buttons on the row (desktop, on hover) | ⋯ / right-click menu |
|---|---|---|
| Layer (16c) | eye, lock, properties, delete, ⋯ | yes |
| Group (54) | lock, eye, ⋯ | yes |
| Image / paint / heat (48, 56, 57) | eye, ⋯ | yes |
| Label (49) | eye, ⋯ | yes |
| Zone, path, marker | eye only | **none** |

On top of that, a feature's eye is hidden until the mouse is over the row, so a zone row looks
completely bare (Elad's screenshot). Features and images also have **no lock of their own**: stage
54 left a per-item lock out on purpose ("Features have no lock of their own; layers and groups
do"), and stage 48 said images follow their layer's lock only.

Everything the rows lack already exists on the map: right-clicking a zone on the map gives Edit,
Zone style, Zone shapes, Select all like this, Duplicate, Move to layer, Bring forward, Send back
and Delete. The Layers pane just never reused that menu.

## The design

One shape for every row: **name · count (layers and groups) · eye · lock · one kind action ·
delete · ⋯**. The eye always shows; the others show on hover or focus, as on layers today.

| Row | Kind action (3rd button) | ⋯ menu |
|---|---|---|
| Layer | Properties (as now) | as now |
| Group | — (adds delete) | as now |
| Zone / path | Style: a small menu of the zone or path styles | the map's right-click menu for it, plus Rename |
| Marker / label | Edit: picks it and opens it in the side bar | the map's right-click menu, plus Rename |
| Image / paint / heat | Look… (paint, opacity, blend, mask) | as now |

- **Lock on a feature or image** (new, saved in the map file as `locked`): it can't be picked,
  dragged or reshaped on the map, and box/Select-all leave it out ("2 locked left out", as for
  locked layers). From the list it can still be picked to edit in the side bar. Name in italics, as
  locked rows are today.
- **Rename** (F2 or double-click the name) sets the feature's own name. A feature named by its
  entry shows the entry's title in the box; clearing the box goes back to the entry's title.
- **Several rows picked**: eye, lock and delete on any picked row act on all of them.
- **One menu**: the row's ⋯, the row's right-click and the map's right-click show the same list
  for a feature, built from one place, so they can't drift apart again.

### Phone

Rows a finger can hit, as today: eye, lock and ⋯ on the row; the kind action and delete move into
⋯ (as layers already do on a phone).

### Keyboard (row focused)

F2 rename, Delete delete (undo-able as on the map), Ctrl/⌘+L lock, H hide, Shift+F10 or the
menu key opens ⋯. Arrow keys, Enter and Ctrl/⌘+G stay as they are.

### Empty / edge states

- A feature inside a locked layer shows its lock greyed (locked by its layer), as sublayers do.
- Locked features in an unlocked layer: "Select everything in this layer" skips them.
- Not editing (reading the map): eye only, as now.

## Decisions (approved by Elad, 2026-12-11, all as recommended)

1. **A lock on single features and images**: yes.
2. **Buttons on a desktop row**: eye, lock, kind action, delete, ⋯ (as layers).
3. **A feature's ⋯ menu**: the map's right-click menu for it, plus Rename.
4. **Several picked**: a row's eye, lock and delete act on all of them.

## Not in this stage

Per-feature colour swatches on the row (zones keep their style's colour), dates on rows, and any
change to how the map draws.

## As built

- `locked` (optional, true only) on every feature and on images, written last in each item so
  older files keep their bytes. `featureLocked(map, feature)` and `imageLocked(image, layers)` in
  `@frontier/schema` say whether one is locked by itself, its group or its layers.
- A locked feature is left out of taps, boxes, Select all and Split, shows no corner handles,
  and cannot be dragged or deleted with the map's Delete key ("It is locked."). Find areas and
  Find paths treat it as in a locked layer. A locked image is not picked by a tap, and its
  "Place on the map" is greyed.
- One list of a feature's actions (`components/map/menuActions.tsx`) draws both the map's
  right-click menu and the row's ⋯ and right-click menus. The map's menu gains Hide and Lock.
  The row leaves out "Branch a path from here" (it needs the place clicked), and shows the zone
  tools only on a feature that is picked. The list takes an optional `detail` action for the
  Detail control planned for stage 61.
- The row's Style button lists the path or zone styles, as the right-click Style submenu does.
- Images also get a lock, Look and delete (take off the map) button; groups a delete button.
- Keys on a focused row: H, Ctrl/⌘+L and Delete on every kind of row (Delete asks first where
  it did before, as for a layer with features), F2 to rename a feature.
- Labels lose the stage 49 "Move up / Move down / Move into" items; Bring forward, Send back and
  Move to layer in the shared menu do the same.
