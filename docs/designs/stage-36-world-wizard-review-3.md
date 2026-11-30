# Stage 36: World Wizard, UX review 3 (Life and Civilisations screens)

The approved list of changes after the third review of stages 10 (Life) and 11 (Civilisations).
This file records what the screen does now. The engine's side of the list (names, counts, colours,
figures, wording) is in `apps/web/src/wizard/`.

## Sketch while the full size is on its way

A coarse run (32 cells to a face edge) makes different peoples, names and species from the full run
(96). While the full run is pending (`SessionState.fullPending`, set by the session, cleared when the
full frame lands, fails or is cancelled), the screen draws the territories as a sketch:

- No state, culture or faith names on the map; the key says "Sketch: the full history is on its way".
- Nothing of the peoples or the species is listed in Places ("Ready in a moment"), nothing can be
  named, locked or picked; the History tab and "What this run made" say "Working out the full
  history…". The Life chooser lists only the maps of the whole world.
- The re-run compare shows the full-size world the author was looking at as "Before", draws borders
  and names on both halves, keeps the Year bar, and says what changed in four lines (states kept,
  gone and new; peoples and settlements; people; history). The "After" half is a coarse sketch and
  says so.

## One card, two tabs

Places and History are one card with a tablist (arrow keys, Home, End). History is the default on
Civilisations, Places everywhere else, and the last choice is remembered per stage. The History tab
appears once stage 11 has run; its filter line reads "Showing 44 of 124: All · Notable · Major".

## The map

- Picking a place in Places puts the time control back to Now (or, for a ruin or a fallen state, to
  the last moment it stood) and puts the event pin down. Leaving the layer puts the pin down.
- Peopled land (2 or more people to the square kilometre) that no state rules is hatched in its
  people's colour; the key says "Lands of the X (no state)" and "Empty land".
- State names are spaced capitals; settlements stay mixed case. A picked event's title is a dark
  pill above its marker and wins over the names around it. Names are written round the key and the
  pickers, never under them. Borders are smoothed with two rounds of corner cutting.
- On the Life and population maps only settlements and the picked place are drawn.

## Phone

The key shows up to four swatches (or the ramp bar) and a chevron when folded. The Year bar sits right
under the map. The sea-level column is for Land and sea and Heights; elsewhere it is a "Sea 0 m"
button. History lists fifteen events and a "Show more" button, so the page scrolls and not the list.

## Not built yet (said on the stages)

Life: migrations, the homelands of thinking peoples, evolution trees. Civilisations: the author's own
peoples and what each needs, events added by hand, provinces and vassals.

## Left from the review

Fills are still drawn from the grid (only the borders are smoothed); the fills of a sketch are not
faded; the key's rows pick a place but do not outline it on hover; Make maps has no choices yet for
cultures, religions, species ranges or the plant-cover picture; the Places overlay is not a separate
switch for the Life and population maps.
