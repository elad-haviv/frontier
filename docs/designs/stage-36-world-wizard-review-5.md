# World Wizard: fifth UX review applied (moons and rings, belts and comets, clock, calendar, sky)

The review (24 findings: 5 high, 11 medium, 8 low) was checked finding by finding. Status is done,
partly or skipped, with the reason.

| # | Status | Note |
|---|---|---|
| 1 | done | Two dashed circles (solid moons break up / rings stay rings), labels at 45 degrees with a halo, ring hint reworded |
| 2 | partly | Light-dependent colour and opacity, shadow of the planet, strips across the width with gaps, ends run to the horizon. Not done: stars dimmed behind the ring (the ring is translucent, so they show through) |
| 3 | done | Suns drawn before moons, dark disc over the sun, edge-on line at the equator, ring words by latitude |
| 4 | done | Wording follows the moon's tilt against the eclipse limit; the tilt is a fact in stage 5 |
| 5 | done | No tide box for gas and ice giants (a "Tidal stretch" fact), highest/lowest wording, alert only above 3 m on the world |
| 6 | done | Events and Calendar tabs under the sky; months with season bar, equinox/solstice tags, mark legend, one month at a time on a phone, new-moon outline, day-list paragraph replaced by a count |
| 7 | done | Days are buttons with labels, one tab stop with arrow keys, click sets noon of that day |
| 8 | done | "575 days and 4 hours", short last day, cumulative season lengths, leap-day note |
| 9 | done | Tools and picture sticky together, then time control, list, place; live summary line (polite, once a second) |
| 10 | done | Two rows of four steps, one play/jump block, Earlier / Later, month tooltip |
| 11 | done | Names to the right, collision handling with leader line, halo, larger text on a phone, compass cut at 84 degrees |
| 12 | done | Daylight rule, brightness words, eight compass points |
| 13 | partly | Smoothed cells, graticule with labels, "You" ring, new caption with your place. Not done: land under the map (the surface is not available at the system level) |
| 14 | partly | "Anywhere" group and a "Sky over 28N, 14E" line. Not done: settlements and own places (they exist only once the surface is built, and need a map-to-globe conversion) |
| 15 | done | Short tab names on a phone, one line, scrolls sideways |
| 16 | partly | Panel text, diagram caption, "Add moons" in the clock panel. Not done: extra buttons under the diagram (they would duplicate the panel's buttons) and scrolling to them on a phone |
| 17 | done | |
| 18 | done | Mass against Saturn's rings, in words |
| 19 | partly | Hours and minutes, short warning in the list. Not done: digit grouping in the number field (a number input cannot show separators) |
| 20 | done | Planet at its true radius, red outline for a moon that would hit it |
| 21 | partly | "Next back in year N" under the comet's timing. Not done: exit arrows, closest-point tick, generated comet names |
| 22 | done | `aria-describedby` to the list, close-up label |
| 23 | done | Steps below year 1 disabled with a reason, "Nothing earlier" message |
| 24 | partly | "planet g" in the Moons heading, the planet picker (with type and distance) and the sky. Not done: "Name all planets" button |

---

## World Wizard UX/UI review 5: moons and rings, belts and comets, clock, calendar and sky (stages 5 to 7 of the solar system)

I changed no repository files and ran no tests or builds. I looked at all 24 builder screenshots in
the screenshot folder
(cited as `desk-*` and `phone-*`), read the screens in `apps/web/src/pages/wizard/system/`
(`MoonDiagram`, `MoonsPanel`, `SmallPanel`, `ClockPanel`, `SkyBlock`, `SkyView`, `system.css`) and the
engine in `apps/web/src/wizard/system/` (`moons.ts`, `clock.ts`), and checked them against the
design note ("The full solar system") and the owner's spec (stages 5, 6 and 7).

Tags: **[Shot]** seen in a screenshot; **[Code]** found in the code (file and line given);
**[Inferred]** worked out from both, not run.

On the six things you asked me to check:

| Your note | Verdict |
|---|---|
| Ring arch is a flat grey block | **Confirmed**, and it is worse in daylight and at the equator (findings 2, 3) |
| Roche circle inside the ring although the text says 3.2 radii | **Confirmed. It's a real bug**: the diagram and the panel use two different Roche limits (finding 1) |
| Calendar is 576 unbroken days | **Confirmed** (finding 6). The day count also disagrees with the "575 days" readout (finding 8) |
| Time controls wrap awkwardly | **Confirmed**: "+1 year" ends up alone on a second row on desktop (finding 10) |
| Too much scrolling between the picture and the controls | **Confirmed on the phone**. On desktop the picture stays at the top while you scroll, but the list of what's in the sky scrolls away (finding 9) |
| Single-letter planet labels overlap the dots | **Confirmed**, and the labels are about 7 px tall on a phone (finding 11) |

---

### High: wrong pictures or wrong numbers

1. **High. The moons diagram draws a different Roche limit from the one the panel talks about.** [Shot][Code]
   - Where: Moons tab. `MoonDiagram.tsx:74`, compared with `moons.ts:371`.
   - What the user sees: `desk-4` and `phone-4` show a ring from 1.4 to 2.2 planet radii, with the dashed "Roche limit" circle *inside* the ring. The ring panel says "holds together out to 3.2 planet radii (the Roche limit)". By the panel's own number, the whole ring is safely inside the limit, so the circle should be outside it. The author cannot tell which one to believe. The label also sits on top of the ring band and is hard to read.
   - Cause: the diagram always draws the *solid-moon* limit for rock (`1.26 × R × ∛(ρ_planet/3.3)`, about 1.5 R here). The ring panel uses the *rubble/ring* limit for the ring's own material (`2.44 × R × ∛(ρ_planet/ρ_ring)`, 3.2 R here). The moon warnings use both (`moons.ts:205–206`).
   - Fix:
     - Draw two dashed circles, both computed from the selected item:
       - inner circle, labelled **"Solid moons break up inside here"**: `rocheSolidKm` of the selected moon, or of a rock moon (density 3.3) when a ring or nothing is selected;
       - outer circle, labelled **"Rings stay rings inside here"**: `rocheRadii × R` of the selected ring, or of ice (density 0.9) when nothing is selected.
     - Put both labels to the right of the circle at 45° (`x = r·0.71 + 2, y = −r·0.71`, `textAnchor="start"`), not on top of it. Give each a dark halo (`paint-order: stroke; stroke: #11161e; stroke-width: 2.5px`) so it reads over a ring.
     - In the ring panel, replace the jargon with: "Ring material of this kind stays a ring out to 3.2 planet radii; past that it clumps into moons. Saturn's rings reach 2.3."

2. **High. The sky draws the rings as a flat, opaque grey slab.** [Shot][Code]
   - Where: Sky tab, whole sky. `SkyView.tsx:90–111` and `142–144`. Shots `desk-5`, `desk-6`, `desk-7`, `phone-5`, `phone-6`.
   - What the user sees:
     - One flat colour (rock, `ringColor`) at one opacity, by day and by night.
     - By day it is a grey band darker than the blue sky. Real rings by day are pale and see-through.
     - By night the whole arch is lit evenly. Near midnight the part of the ring inside the planet's shadow should be dark, and that dark gap is the most striking thing about a ringed sky.
     - The ends stop in square vertical cuts well above the horizon (`desk-6`, left and right ends), because any quad with a point below the horizon is dropped (`line 96`).
     - The ring's gaps (the ring has a gaps setting) are not drawn.
   - Fix:
     - **Colour and opacity by light.** Take the ring colour by material (ice `#e9e5dc`, rock `#c2ae94`, dust `#9a8c7a`).
       - By day (sun above −6°): mix it 60% toward the sky colour at that height, at opacity `0.25 + 0.35 × thickness`.
       - By night: draw the sunlit part at opacity `0.45 + 0.45 × thickness`. For each segment, test whether its midpoint is in the planet's shadow: the point lies on the night side, `dot(p, sunDir) < 0`, and is within one planet radius of the planet–sun line. Draw shadowed segments at opacity 0.08.
     - **Depth across the band.** Fill each ring with a gradient across its width, from 0.7× the opacity at the inner edge to 1× at the outer. Draw each evenly spaced gap as a 1-unit band in the sky colour.
     - **Meet the horizon.** Don't drop quads. Clip each quad at altitude 0 by linear interpolation, so the band runs down into the horizon at its true azimuths.
     - Draw the stars *after* the ring (stars are behind it in reality) but at 40% of their opacity where they fall inside the ring path. Clipping is simplest: draw the stars twice, once clipped by the ring path at 40%.

3. **High. The sky is wrong during an eclipse, and the ring line is wrong at the equator.** [Shot][Code]
   - Where: Sky tab, whole sky. `SkyView.tsx:186–239`. Shots `desk-9b`, `phone-9b`.
   - What the user sees:
     - At the moment of an 84% eclipse, the whole-sky picture shows a *white sun with the label "Aldmere I" under it*. The moon is drawn first and the sun is painted over it (and both are drawn 6× larger than life), so the eclipse is invisible except in the close-up.
     - At the equator the list says "Rings: an arch across the sky", but nothing is drawn. Seen from the equator the ring is edge-on: a thin line from east to west through the point overhead.
   - Fix:
     - Draw the suns before the moons.
     - Where a moon has `coversSun > 0`, draw it as a near-black disc (`#05060a`, as the close-up already does, `SkyView.tsx:340`) at the same ×6 scale, so the bite shows.
     - At more than 98% hidden, keep the white corona ring (`line 226`).
     - Ring text by latitude:
       - when `|lat| < 1°`: "**Rings**: seen edge-on, a thin bright line from east to west straight overhead", and draw a 0.8-unit line along altitude 90° to 0° at az 90° and 270°;
       - when the ring is below the horizon: "not visible from this latitude" (already there);
       - otherwise: "an arch across the southern sky" (northern hemisphere) or "the northern sky" (southern hemisphere).

4. **High. "Eclipse seasons every 283 days" contradicts a list with an eclipse every 6 days.** [Shot][Code]
   - Where: Sky and calendar, right panel. `ClockPanel.tsx:192–198`. Shots `desk-10`, `phone-10`, `desk-8`.
   - What the user sees: the facts say "eclipses can only happen then" (every 283 days). The event list shows a total solar eclipse on day 5, a total lunar eclipse on day 11, a solar one on day 18, a lunar one on day 24, and so on. The calendar lights up every new and full moon. This moon's path is almost flat against the planet's orbit (generated moons get 0–5° of tilt 90% of the time, `moons.ts:507–511`), so the "eclipse season" is wider than the month and almost every new and full moon is an eclipse. The sentence gives the opposite impression.
   - Fix:
     - Choose the wording from the moon's tilt against the planet's orbit, compared with the moon's eclipse limit. The limit is about the sum of the sun's and moon's apparent radii plus the moon's parallax (`asin(R_planet / a)`). The clock already has these numbers.
     - If tilt < limit: "**Eclipses**: Aldmere I's path lies almost flat with the planet's, so nearly every new moon hides the sun somewhere and nearly every full moon is darkened."
     - Otherwise keep "**Eclipse seasons**: about every 283 days the sun lines up with the moon's path; eclipses happen only near those times (a window of about N days)."
     - Add the moon's tilt to the moon's facts in stage 5: "Tilted 1.2° to the planet's orbit: eclipses almost every month (our Moon: 5.1°, a few a year)."

5. **High. The moons tab tells a gas giant about "extreme tides".** [Shot][Code]
   - Where: Moons tab, planet g. `MoonsPanel.tsx:111–124`, `moons.ts:445–453`. Shots `desk-2`, `phone-2b`.
   - What the user sees: a pink alert reads "Tides are extreme: 5.37 m at new and full moon, 5.31 m at the quarters (Earth: about 0.55 m)". A gas giant has no sea and no coast. "New and full moon" means nothing with seven moons. The pink box looks like an error.
   - Fix:
     - Gas and ice giants: drop the tides box. Add one fact line instead: "**Tidal stretch**: its moons pull the planet's cloud tops about 5 m out of round (no sea to feel it)."
     - Rocky and ocean planets with more than one moon: say "at the highest tides" and "at the lowest tides" instead of "new and full moon" and "the quarters".
     - Use the warning colour only when the tide is above 3 m on the world itself. Otherwise use the neutral note style (`ws-note`).

### Medium: layout, wording and scrolling

6. **Medium. The calendar is one undivided wall of 576 numbers, in the narrowest column.** [Shot][Code]
   - Where: Sky and calendar. `ClockPanel.tsx:342–403`, `system.css:1131`. Shots `desk-8` and `phone-8` (on the phone, 58 rows, about 3,100 px of scrolling).
   - What the user sees:
     - No months, no seasons, eight or ten columns that line up with nothing.
     - Every new and full moon is highlighted (here they are all eclipses), so the highlight means nothing.
     - Above the grid, a paragraph lists every new and full moon day number (`phone-8`, 80 numbers).
   - Fix:
     - Move "Calendar" (and "What happens", see 9) out of the right column into the middle column under the sky, as a two-tab area: **Events | Calendar**.
     - Group the days by the surface map's twelve months, which already exist (`monthRows`):
       - one block per month, headed "**Month 3** · days 97–144 · northern spring";
       - a 4 px colour bar on the block's left edge for the season (winter `#7d9cc4`, spring `#7fb07a`, summer `#d6a84a`, autumn `#c77a4a`);
       - a solstice or equinox day gets a small label under its number ("Equinox").
     - Grid: `repeat(8, 1fr)` on desktop. The number keeps 11 px, the moon 12 px.
     - On the phone (under 600 px), show **one month at a time** with "‹ Month 2" and "Month 4 ›" buttons and the month name between them. Swiping is not needed.
     - Mark by kind, with a legend above the grid ("● eclipse ● comet ● moons meet ● season begins"): eclipse an orange dot, comet a blue dot, moons meeting a purple dot, season start a green dot. Keep the cell background highlight for eclipses only.
     - Delete the paragraph that lists the days, since the grid shows them. In its place put one line: "Full moons: 46 this year, the next on day 12."
     - Draw a new moon as a dark disc with a light outline (`stroke="#9aa3b5" stroke-width="0.8"`), so it does not read as a filled "full" circle.

7. **Medium. The calendar can't be reached by keyboard or touch, and an event's name is only in a hover title.** [Code]
   - Where: `ClockPanel.tsx:382–400`.
   - What the user sees:
     - Days are `<li title=…>`, so on a phone and with a keyboard you cannot learn what the dot on day 6 is.
     - A screen reader hears only "6".
     - A day cannot be opened in the sky.
   - Fix:
     - Make each day a `<button>` with `aria-label="Day 6: new moon. Total solar eclipse"`.
     - Click or Enter sets the sky to noon of that day (`st.setHours(hoursOf(clock, year, d, 12))`) and puts the day's summary in the note.
     - Use one tab stop for the grid, with arrow keys moving a day (←/→) or a week row (↑/↓).
     - Show the selected day with the same outline as "today" (`is-today`).

8. **Medium. The length of the year disagrees with itself.** [Shot][Code]
   - Where: facts and the time control. `ClockPanel.tsx:171–176`, `SkyBlock.tsx:198`, `clock.ts:1317`.
   - What the user sees:
     - "Year: 575 days = 576 Earth days", but the day slider reads "1 of 576" and the calendar has 576 days.
     - The four seasons add up to 576.
     - Day 576 is really only a fraction of a day, and every new year starts at a different time of day. Nothing says so.
   - Fix:
     - Write the year as days plus the leftover hours: "**Year**: 575 days and 1 hour (576 Earth days)". With `n = floor(yearDays)` and `rest = (yearDays − n) × 24`, round rest to whole hours. When rest is under 0.5 h, write "exactly 575 days".
     - Calendar and slider: show `n` full days. When rest ≥ 0.5 h, add a last cell with a dashed border, labelled "576 (short day, 1 h)".
     - Under the grid add: "The year isn't a whole number of days, so each year starts about 1 hour later in the day. A culture's calendar will add a leap day every 24 years or so."
     - Round the season lengths so they add up to the year: use cumulative rounding (each length = rounded end − rounded start).

9. **Medium. The sky page puts the time control below the list and the place, so you can't watch the words change while stepping time.** [Shot][Code]
   - Where: `SkyBlock.tsx:356–509`. Shots `desk-5`, `desk-7`, `phone-5`, `phone-6`.
   - What the user sees:
     - On a phone the order is picture (180 px), the list (about 430 px), place (300 px), then the date and sliders. The first step button is about 1,100 px below the picture, and the picture is not sticky there.
     - On desktop the picture stays at the top while you scroll (good), but the direction switch and the list of what's in the sky scroll away.
   - Fix (both widths): order the page as
     1. tools (Whole sky | Close-up; facing);
     2. picture;
     3. **time control**: date line, two sliders, step buttons, play and jump;
     4. "What's in the sky" list;
     5. Place.

     Then:
     - Desktop: keep the sticky area, but make it hold the tools row and the picture together (`.ws-sky-sticky` wraps both).
     - Phone (under 600 px): make the picture sticky under the app header (`top: 56px`), capped at `max-height: 34vh`.
     - Put a one-line live summary under the picture inside the sticky area, for example "Day 5, 17:10 · sun 12° up · Aldmere I new, 0.44° wide · 84% eclipse". Use `aria-live="polite"`, throttled to once per second while playing.

10. **Medium. The step buttons wrap into a ragged row with "+1 year" on its own.** [Shot][Code]
    - Where: `SkyBlock.tsx:261–279`, `system.css:1025–1036`. Shot `desk-7`.
    - Fix:
      - Lay the steps out in two rows of four equal columns (`display:grid; grid-template-columns: repeat(4, 1fr); gap: .3rem`). The first row reads "− 1 year | − 1 month | − 1 day | − 1 hour", the second "+ 1 hour | + 1 day | + 1 month | + 1 year". Back steps sit above forward steps, and smallest steps are nearest the middle.
      - Label the groups visually and for screen readers with `aria-label`s "Step back" and "Step forward".
      - On the phone the same 4-column grid fits at 390 px (each about 80 px wide, 2.75 rem tall).
      - Put the play button, speed and "Jump to" with Previous/Next on one row on desktop: `grid-template-columns: auto auto 1fr auto auto`.
      - Rename "Previous" and "Next" to "◀ Earlier" and "Later ▶". Next to "Any event" they currently read like paging through something.
      - The "+1 month" step follows the first moon's month, and with no moons a twelfth of the year. Make its tooltip say so: "One month of Aldmere I (12.45 days)", or with no moons "A twelfth of the year (48 days)".

11. **Medium. Labels in the sky are single letters on top of the dots, and tiny on a phone.** [Shot][Code]
    - Where: `SkyView.tsx:159–161` and `205–207`, `system.css:995–1002`. Shots `desk-5` ("g" printed over the f dot), `desk-6` (faint "b", "e", "d" over the sun's glow), `phone-5`.
    - Fix:
      - Label planets with their name, or "planet f" when it has only a letter.
      - Put the label to the **right** of the dot (`x + r + 2.5`, `y + 2.5`, `textAnchor="start"`).
      - Avoid collisions: sort the labels by y. If two fall within 9 units of each other, move the later one down by 9 units and draw a 0.4-unit leader line back to its dot.
      - Give labels the same dark halo as finding 1.
      - Font size: `.ws-sky-label` 7 → 8 units on desktop, and under 600 px `font-size: 12px` (the SVG is about 340 px wide there, so 7 units is about 6.6 px today). The compass becomes 9 units, and 12 px on the phone.
      - Compass: don't draw a label whose `|off| > 84°`. Today "N" and "S" are cut in half at the edges (`desk-5`).

12. **Medium. Planets are drawn and listed in broad daylight, as "bright" stars with a number nobody understands.** [Shot][Code]
    - Where: `SkyView.tsx:145–155`, `SkyBlock.tsx:447–455`. Shots `desk-6`, `phone-6`.
    - What the user sees: at noon, b, d and e are drawn beside the sun with labels and listed as "a bright wandering star … (brightness 3.0)". A magnitude-3 planet is a faint star and invisible by day. "Brightness" grows smaller as the planet gets brighter, which nobody will guess.
    - Fix:
      - Visible by day (sun above −6°) only when the magnitude is below −3.5. Then draw at full opacity, and the list says "can be seen even in daylight".
      - Other planets by day: don't draw them, and the list says "f: up, but lost in the daylight".
      - Replace "a bright wandering star (brightness −1.5)" with words from the magnitude:
        - below −3: "brilliant, brighter than anything but the moons";
        - −3 to −1: "brighter than any star";
        - −1 to 1: "as bright as the brightest stars";
        - 1 to 3: "an ordinary star";
        - otherwise: "faint".

        The list line then reads "**f** (a planet): brighter than any star, 7° up in the east". Name the direction from the azimuth: 8 compass points.

13. **Medium. The eclipse "where it is seen" map is a blob on a blank rectangle.** [Shot][Code]
    - Where: `ClockPanel.tsx:48–99`. Shots `desk-10`, `phone-10`.
    - What the user sees: orange squares on dark blue, two hairlines, no land, no scale, no "you are here". The caption ("latitude up the page, longitude across") is a reading lesson, not an answer. The author cannot tell which of their countries sees the eclipse.
    - Fix:
      - Draw the world's land underneath, in `#3a4636`, using the surface's land mask when the surface has been made. When it hasn't, draw only the graticule.
      - Draw lines every 30° at `rgba(255,255,255,.12)`, labelled "60°N 30°N 0° 30°S 60°S" on the left and "180°W 90°W 0° 90°E 180°E" along the bottom (10 px).
      - Mark the chosen sky place with a white ring and the label "You".
      - Smooth the cells: draw at 8 px, then `imageSmoothingEnabled` with a 2× upscale, or bilinear-blend the values.
      - Caption: "Orange: sees part of the eclipse. Deep orange: sees it total. About 5% of the planet sees something. From your place: 84% of the sun covered at 17:09." Take the last sentence from `nextEclipseFrom`.
      - On desktop it should go in the middle column, with finding 6's move.

14. **Medium. The "Place" choice offers only latitudes, never the world's own places.** [Code][Shot]
    - Where: `SkyBlock.tsx:87–93` and `469–507`.
    - What the user sees: "Custom / Middle latitudes, north (45°) / Equator / …". A choice changes the latitude only and leaves the longitude as it was. The spec says "from any point … or from a site".
    - Fix:
      - Group the select:
        - **"Places in Aldmere"**: the settlements and the author's own places that have a position, each with lat and lon, so a choice sets both;
        - **"Anywhere"**: the latitude presets;
        - **"Custom"**: shown only when the numbers match nothing.
      - Show the result under the select as "Sky over Churqiano (28°N, 14°E)".
      - When the surface has no places yet, the group shows one disabled option: "No places yet: name some on the surface".

15. **Medium. On the phone the four view tabs wrap, and "Sky and calendar" ends up alone on a second row.** [Shot]
    - Where: the orbit view tabs (SystemScreen). Shots `phone-1`, `phone-2`, `phone-4`.
    - Fix:
      - Shorten the labels to **Orbits | Moons | Small bodies | Sky and calendar** on desktop and **Orbits | Moons | Belts | Sky** under 600 px, with the full name in `title`/`aria-label`. "Small bodies" also matches the stage name.
      - Keep the tabs on one line (`flex-wrap: nowrap; overflow-x: auto`), so a fifth tab later scrolls instead of wrapping.

16. **Medium. A new world's empty moons stage gives no hint of what it would look like.** [Code]
    - Where: `MoonsPanel.tsx:175–181`, `MoonDiagram.tsx`, the Sky tab.
    - What the user sees: new worlds start with no moons (the design note says so). The diagram then shows only the planet, a dashed circle and the scale. The panel says "Aldmere has no moons or rings yet. Make some, or add one by hand." in grey hint text under the buttons. In the Sky tab, Close-up offers only "The star", the calendar has no phases, and nothing says why.
    - Fix:
      - In the diagram with no moons and no rings: a centred caption in 9-unit text, "No moons yet", and under it "Make moons from the seed, or add one by hand". Put real buttons below the SVG ("Make moons" as the primary style, "Add a moon").
      - Panel text when nothing has been made: "**No moons yet.** A world like this usually gets one to three; a giant gets many. Make moons picks them from the seed; you can then change or remove any." When made and still empty, keep today's line.
      - In Sky and calendar with no moons, at the top of the clock panel: "No moons: there are no months, phases or eclipses. **Add moons**". The last two words are a button that switches to the Moons tab with this world picked.
      - On the phone, when an empty stage chip (5 or 6) is tapped, scroll to these buttons.

### Low: polish, wording and accessibility

17. **Low. Stray space before a full stop in the small-bodies empty state.** [Code]
    - Where: `SmallPanel.tsx:121–124` renders "No belts or comets . That is a result too."
    - Fix: build the sentence as in `MoonsPanel`: `No belts or comets{made ? ". That is a result too." : " yet. Make some, or add one by hand."}`. Also add the same "many systems have them; Make picks them from the seed" sentence as finding 16.

18. **Low. Ring mass shows as "about 1.8e+2 × 10¹⁵ kg".** [Shot][Code]
    - Where: `MoonsPanel.tsx:515`, shot `desk-4`.
    - Fix: compare it with Saturn's rings (about 1.5 × 10¹⁹ kg): "**Mass**: about 0.01 of Saturn's rings (180 million billion tonnes)". Format with words (thousand, million, billion), as the distances already do. Never print `e+`.

19. **Low. Short moon periods show as a decimal of a day, and a warning in the list is just the word "warning".** [Shot][Code]
    - Where: `MoonsPanel.tsx` (list subtitle, the Period field and the facts). Shots `desk-3`, `phone-3`.
    - Fix:
      - Under 2 days, show hours and minutes: "every 1 h 30 min", "Period: 1 h 30 min". The number field keeps days but shows "= 1 h 30 min" after the unit.
      - Group the digits in the Distance field (6,690).
      - In the list, replace " · warning" with an amber "⚠ Would hit the planet". Use the first warning's short form (add a `short` text to each moon warning: "Would hit the planet", "Inside the break-up line", "Too far: drifts away", "Crowds Aldmere II").

20. **Low. In the moons diagram the planet is drawn smaller than its own surface.** [Code]
    - Where: `MoonDiagram.tsx:135` draws the planet at `R0 × 0.8`, but one planet radius maps to `R0` (`toR`, line 60). A moon at 1.1 radii, which the panel says "would hit the planet", is drawn clear of the planet's disc (`desk-3`).
    - Fix: draw the planet at `r = R0`. Draw a moon whose closest point is under the surface at `R0` with a red outline. On the scale line, add "planet drawn to scale with the distances".

21. **Low. Comet orbits run off the edge with no hint of where they go, and every comet is "Comet N".** [Shot]
    - Where: Belts and comets tab (`OrbitView`, `SmallPanel`). Shots `desk-1`, `phone-1`.
    - Fix:
      - Where an orbit leaves the frame, put a small arrow and "→ 101 AU" (its farthest point) at the exit.
      - Mark the closest point with a 3-unit tick and "closest 0.4 AU".
      - Draw a comet that is off-frame now as an arrow on the frame edge pointing toward it.
      - Name generated comets with the name generator (as moons can be named), or at least "Comet of year −262" from its last return.
      - Under "Last at its closest", add the next return in calendar words: "next back in year 71".

22. **Low. The sky pictures say almost nothing to a screen reader.** [Code]
    - Where: `SkyView.tsx:118` (`aria-label="Sky facing east"`) and the close-up.
    - Fix:
      - Link each picture to the list with `aria-describedby="sky-list"` (give the `ul` that id). The list already says everything.
      - Close-up label: "Close-up at true size on the star: 84% covered by Aldmere I".

23. **Low. You can't step back before year 1, and nothing says so.** [Code]
    - Where: `SkyBlock.tsx:162` clamps time to 0.
    - Fix: on year 1, disable "−1 year" (and any step that would go below zero) with the title "Time starts at year 1, day 1". When a jump finds nothing earlier, say "Nothing earlier: time starts at year 1." instead of "No earlier event of that kind was found."

24. **Low. Unnamed planets make moon names like "g IV" and labels like "Moons and rings of g".** [Shot]
    - Where: everywhere a planet has only its letter.
    - Fix: anywhere a bare letter is shown as a name, write "planet g": "Moons and rings of planet g", moons "g IV" stay, and the planet select reads "planet g (gas giant, 9.3 AU)". Offer "Name all planets" (name generator) once, as a ghost button in the Planets panel.

---

### What works and should stay

- The physical checks are sentences, never blocks, and the close-up eclipse (`desk-9`) is clear and correct.
- The moon editor's comparisons ("Our Moon is 3,475 km across", "Our Moon: 60") are exactly the right kind of plain language.
- "Make … / Add …" with "That is a result too" for empty results is a good pattern. Extend it as in finding 16.
- Every control is a native input or button, and the motion respects the system's reduced-motion setting.
