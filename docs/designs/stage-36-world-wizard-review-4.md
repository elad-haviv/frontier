# World Wizard: fourth UX review applied (travel times, story constraints, region level)

The review (27 findings: 7 must, 14 should, 6 nice) was checked finding by finding before any
change. Status is done, partly or not done.

## The search bug (finding 1)

Confirmed by a unit test before the fix (`stages/civ/spatial.test.ts`): on a 200-cell chain the old
`shortestPath` found no way to most targets. `shortestPath`, `spreadFrom` and `costFrom` kept costs
in `Float32Array`s and compared them with full-precision heap keys. A second fault showed up once the
first was fixed: a candidate compared unrounded can be "better" than the stored value and still store
as the same number, so it was pushed again for ever (a region trip hung). Every candidate cost is now
rounded to Float32 before it is compared, stored and pushed. The tests (chain reaches every cell from
both ends; symmetric costs give equal cost both ways and match a plain double-precision Dijkstra, at
three scales) are kept.

Civilisations moved, as expected (medieval state share of peopled land, seeds 3 11 48213 77 1234):
before 63 81 84 73 74 % (mean 75.0), straight after the fix 90 100 97 95 97 % (the old tuning had
been compensating). `OUTER_PER_TECH` in `civ/polity.ts` was retuned from 12 to 1.35 (the other
constants, reach and settling, were tried first and barely moved it): now 77 67 78 77 79 % (mean 75.6;
eight seeds 67 to 84 %, mean 76 %). Settlement mix at full size: hamlets 14-18 of 36 before, 19-20
(55 %) now, towns about 25 %, cities and capitals 6-9. Ruins per world (8 seeds): 3 0 1 6 2 0 5 3
(mean 2.5) before, 1 0 1 5 0 0 1 3 (mean 1.4) now; raising the abandonment rate to restore the mean
broke "follows the count setting" (it counts ruins), so the original 0.01 was kept and the lower mean
is reported. Simulation: 0.9 s at n=96. No test threshold was changed or loosened.

## Findings

1. Done: see above.
2. Done. `fitMap` turns the globe or flat map to a new route (bounding cap fills about 70% of the
   shorter side, within the zoom limit), also on "Show the way on the map", on a picked region area and
   in the region map. The A and B markers shrink when close, so the line shows between them.
3. Done, after re-measuring: with the search fixed the surface "Ferry over a lake" and the climb
   numbers were still wrong, so the travel tool has its own ground costs (`travel/ground.ts`): a lake
   is a boat at 60 km a day plus half a day to get on and off, a climb is time by the metre (an hour
   per 600 m on foot, 800 m by horse), a big river is a half-day delay (none on a road), "Mountains"
   only on steep or high-relief edges, otherwise "High ground". The Civilisations costs are untouched.
   Measured (region grids): open ground 24 km/day on foot, 40 by horse; main road 28 and 57; forest
   16; marsh 10; ferry 60. Calibration tests on both the surface grid and a region grid.
4. Done: card, check and fix all use `shownDays`; an applied fix always holds.
5. Done: number fields keep what is typed, commit in range, restore and explain on leaving.
6. Done: a travelling day is eight hours ("about 4 hours", "under an hour"); magic keeps 24.
   Weeks from 14 days, months from 60.
7. Done: "about" in the big line, whole days from three on the surface, a plain-words footnote (out by
   about a fifth) with "Open a region here", "within about N km" for near statements.
8. Done: the map is scrolled into view on arming, a bar says "Tap the map to set From" with Cancel,
   Escape cancels and returns focus, the filled field is scrolled to and lit.
9. Done: with Travel times open a click on a place sets the first empty end, else To; a point
   picked in the sea is moved to the shore and says so.
10. Done: four-season strip and one sentence comparing them, naming the main cause.
11. Done: the ship message tells frozen sea (and when it opens) from different waters.
12. Done: fixes ordered number, season, place (with distance and direction), way, road; magic last;
    "at least" swaps over 50% above the number are not offered.
13. Done: biomes are chosen from the surface cell and its neighbours by distance with noise, behind a
    four-octave warp; surface rivers wander; the picture is drawn at several pixels a cell with
    bent edges; fields spread by cost-distance over the ground, not in discs.
14. Done: named market towns and large villages (up to 50, 100 or 150) plus unnamed villages and
    hamlets of 250 people drawn as dots (2.5 km apart, at most 6,000 dots; a dot then stands for
    several, and the panel says so). People add up to the surface's (test, within 25%; measured within
    1%).
15. Done: names avoid every surface name and those of the regions before it in the list; a village
    added by hand is named at once; one word ("Unnamed settlement") if ever missing.
16. Done: the Key could not be opened (the map captured the click); fixed, and the heights key is a
    ramp from the region's own lowest to highest land.
17. Done: live line for the area (land share, towns, roads, states), a "mostly sea" warning under 30%,
    the inheritance sentence, and places standing in the sea listed under Needs attention.
18. Done: opening a region scrolls to the top and focuses its name; on a phone a tapped place gets a
    one-line sheet with Open.
19. Done: stage 6 shows "Tool", "Back to the surface" is in the region's Across the world, the phone
    header is one link.
20. Done: the time column does not wrap.
21. Done, with a different cause: village tracks were thinned to 40 points and laid down as straight
    lines, so the raster missed cells of the drawn way. Ways now keep every bend. The breakdown names
    Main road, Secondary road and Track.
22. Done: a new statement starts from the tool's ends, way and season, or asks for the places.
23. Done: deleting a place that statements use asks first (surface and region); a statement whose place
    is gone offers the nearest one.
24. Done: "200 km across, normal detail (2.1 km)".
25. Done: "Holds: 1 · Fails: 0 · Cannot be checked: 0".
26. Done: prose names ("jungle", "marsh") in sentences and lists.
27. Not done: the slider is not cheap; the number field and the list of fixes stay.
