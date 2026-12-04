# Stage 36: Bring an existing world, a map-file import (FW-30)

Part of the World Wizard (see `stage-36-world-wizard.md`, "Adopting an existing world"). The owner's
request: "The picture step reads a land mask or a height map. Add a fuller map-file import where you
say the projection, the hemisphere or part of the world, and the colour key. Also: replacing a Given
picture without unlocking its stage first." The owner approved the proposal ("Fix problems suggested by
agents") with the recommended answer to all five decisions.

## What is wrong today

- A coloured map is read as greys, so a painted map gives nonsense (brown mountains became sea).
- Replacing a Given picture changes the saved world but not the map: the stage is locked, so it is
  never made again.
- The owner's real maps (Ezob, Istandir) have no key box. They are painted and textured, with
  lettering, scrolls and compass roses. Ezob's pale sea is close to its ice and desert; it has a
  matching grey height map. Istandir has a 200 km scale bar (about 1,000 km wide). Book maps are black
  line art.

## Design

Step 2 of "Bring an existing world", in three parts.

1. **Your pictures.** A height map is offered first, then a painted map, then a land mask. With a
   painted map chosen, "Do you also have a height map of it?" offers the height map; the world then
   reads the height map and keeps the painted map with it to look at, not read.
2. **Find the sea.** You click the sea; a slider says how close a colour must be; "only what touches"
   (a flood fill from the click) stops at coastlines, so black line art works. "Leave out a box" covers
   a watermark or a title. Three brushes paint land, sea or "not the map" over lettering, scrolls and
   icebergs. Pixels that are not the map are never counted as sea (or land) in any share, and take their
   nearest neighbour in the mask the world is made from.
3. **Where it lies.** A whole world, or a part. A part is sized by drawing along the map's scale bar
   and typing its length (km or miles; or typing the picture's width), then placed by dragging on a
   small world that zooms in on where it is dropped. The four edges can still be typed.

Replacing a Given picture: it stays locked and Given. Its stage is made again once, before and after
is shown, and there is one Undo. Nothing later runs by itself. For the developer: the stage is opened
in the engine only (not in the saved inputs), previewed, and locked again when kept; Cancel puts the
engine back and records nothing; Undo and Redo make the locked stage again from the stored result.

Phone and desktop: the pictures take a pointer or the keyboard (arrows move a cross, Enter uses the
tool; on the small world arrows move the map a degree, + and - zoom). Empty states say what to do
next ("Click the sea to start", "Draw the bar and type its length").

## Decisions, as approved

1. A painted map gives land and sea only at first (no mountains or ice).
2. A part is placed by dragging on a small world, its size from the scale bar.
3. One map of the land per world.
4. Replacing a Given picture as described above.
5. With both a painted map and a height map, the painted map is kept with the world to look at, not read.

Cut: joining colours, finding a key box.

## What was built

**Round A, replacing a Given picture.** `WizardSession.replaceGiven` (open the stage in the engine,
preview, re-lock on Confirm as one undo step, restore on Cancel); Undo and Redo of a replacement make
the locked stage again at both sizes; the stage's land share follows the new picture. The import dialog
says the stage stays locked and offers "Replace and compare". Tests: `session.given.test.ts`.

**Round B1, the sea reader.** `tools/seaReader.ts` (sea fill, tolerance, only-what-touches, left-out
boxes, brushes, gaps are not sea, the mask, the share), `tools/SeaReaderUi.tsx`, the painted-map choice
in `AdoptFlow`, the height map offered first, and `adopt.looked` (the painted map kept to look at,
listed on "What you brought"). The reader works on a copy of the picture at most 1,024 pixels on its
long side and keeps the land it made as a black and white picture in the project's uploads.

**Round B2, a part of the world.** `tools/placement.ts` (the size from the scale bar, kilometres to
degrees, the box round a centre, the small world's window) and `tools/PartPlacerUi.tsx`. The box goes
to the picture's frame as degrees, as before.

Tests: `seaReader.test.ts`, `placement.test.ts`, `session.given.test.ts`, and the browser spec
`wizard-mapimport.spec.ts` (desktop and phone) with made-up pictures (`tools/samplePictures.ts`).

## Later

- Laying a projected map on the globe (the picture is still a flat map over a latitude and longitude
  box; the part is sized as a flat map, so a very large part is only approximate).
- Heights, ice and mountains read from a painted map.
- Replacing a Given picture with a painted map from the import dialog (the dialog still takes a land
  mask or a height map; the sea reader is in the bringing flow).
- A part that crosses the date line.
