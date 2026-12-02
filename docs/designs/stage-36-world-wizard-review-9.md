# World Wizard: ninth UX review applied (import and checks)

The review (23 findings: 7 high, 11 medium, 5 low) was checked finding by finding. Status is done,
partly or skipped, with the reason.

| # | Status | Note |
|---|---|---|
| 1 | done | The places that wait are said in a banner above the map after the first build ("2 of your places are waiting for a spot: ...") with "Find spots for them" and "I'll place them myself" (the next click on the map puts the first waiting place). The badge counts each waiting place as a note. The wizard's spots are chosen by what the place is (`placementsFor`: a port takes a coastal cell, a peak or a mine high ground or hills, a town watered land by the same test the checks use), the choice is marked Inferred (hollow diamond, "spot chosen by the wizard") and told afterwards with Show on the map and Undo in the banner. The step-3 hint is reworded. The stale reason reads "Your places changed" (`forced` is now "your places" in `engine/reasons.ts`). Tests: kind-aware placement leaves the checks nothing to say, port cell is coastal, by-hand placing |
| 2 | done | `previewFix` makes the fix on a copy and diffs it, so the list cannot differ from the change: the new distance, card values that change (with units), places that move, strokes removed, and the stages that go out of date. The button is named by its result ("Move Close Moon out to 21,646 km"). A line that touches something Given shows first with the Given pill and the fix becomes "Change what you gave" with a second confirmation; `applyFix` refuses unless told `allowGiven`. After it, a box in the panel says what was done with Undo (focused) and "Run the N stages again" counted from the real stage states. The out-of-date list before the press is predicted from a table of which card values each stage reads (`staleAfter`); the box afterwards is measured. See below for the 31 to 24 hours finding |
| 3 | done | A live table under the textarea (line, name, kind with the word that made a landmark, where or "waits for a spot"); the bad number is named once, in its row ("95 is not a latitude ... Did you mean Vale, 20, 95"); map-like numbers get their own sentence; `Name, x%, y%` is read through the picture's frame (`degreesOnPicture`) and every waiting row has "Place on the picture" (the next click on the picture writes the line). No more `setError` copy; Next with a bad line focuses the first bad row and says "Fix or delete the line marked in red (1)"; `aria-invalid` and `aria-describedby`. Tests: parsing with and without coordinates, error wording, picture frame |
| 4 | done | A Given, locked land stage shows "Land share: 42.5%, from your picture" as text read from the built mask by area (no slider, presets or roll; Replace the picture and Unlock to change it); heights the same. The author's places are diamonds with bold names on the map (hollow when the wizard chose the spot) with a key row; "What you brought" lists each place with Show. Given is a solid pill with a lock and Inferred a dashed one, explained in one sentence in the review, the card and the checkbox. See below for the 42.5% and 30% finding |
| 5 | partly | The feature is "Checks" everywhere the author reads it (badge, panel, row, aria-labels, report, entry path "World checks/", undo labels). Moon, card, galaxy-band and habitable-zone texts are rewritten with the physics name as an aside in the "why". The wording of the older planet, orbit, ring and belt notes, which come from the stages' own warning texts, is unchanged |
| 6 | done | On a phone the badge is on the surface as a 44 px icon button with the count in a circle, after redo; the sheet has a sticky head with a handle that toggles 50% and 86% of the height, a one-line summary, and the filters behind one "Filter · n" button. Not done: dragging the handle (it toggles) |
| 7 | done | The clean state lists, per level, the checks that passed (check icon) and those that had nothing to look at (dash, with the reason: no regions yet, the surface is not built); the headline counts both; a dismissible once-per-world explanation; rules have `looksAt`; the badge shows a check mark at zero. Tests: `checkSummary` |
| 8 | done | One button "Keep it as it is…" with an optional reason; stored as "intentional" with a reason and "accepted" without (`keepFinding`); older marks read the same (`keptWords`); the kept list shows the reason, level and place and "Show it again"; order fix, Go, Keep. Tests: mark migration |
| 9 | done | Icons and fills for the three severities, left borders of different widths and styles, the badge shows the worst severity's icon, and the label names the problems |
| 10 | partly | One pattern (what as a sentence, where as a path, why with the physics name as an aside) for moons, the card and planes. Other rules keep their wording |
| 11 | done | Grouped under severity headings, or "On this level" and "Elsewhere"; level chips only when their count is above 0; filters hidden at five findings or fewer; Kind and How serious under "More filters"; "Clear filters"; a switched-off count in the summary |
| 12 | partly | The panel docks at 64 rem and wider (the page makes room), a ring pulses three times and stays as a still ring with the finding's words until the map is touched or the panel closes, "Go" on a moon or plane opens the stage and picks the body (`stage` and `ref`), and below 64 rem the sheet closes with a "Back to checks" chip. Not done: a right inset for the map under an overlay (the sheet closes instead) |
| 13 | partly | Frame first as two cards, a drop zone, a full-width preview with the equator and 30 and 60 degree lines, a sentence that the edges meet, a warning for a shape that is not about 2 to 1, pole sentences (no land, mostly sea, mostly land). Not done: the small turning globe beside the preview |
| 14 | done | `min-width: 0` and wrapping in the card, the intro on step 1 only, one "Step n of m" line with a progress bar on a phone, a sticky nav bar |
| 15 | partly | The report has a date, the seed, the check counts, severity groups, kept items with their reason and place, switched-off checks by title, and what was checked; the CSV has date, fix and rule title columns; the saved entry says it waits among unsaved changes. Not done: the "Open it" button |
| 16 | done | Focus goes to the next finding, or the summary, or the Undo of the done box; the count is spoken once in a hidden live region; `aria-controls`; the severity word first; roving tabindex with arrows, Home and End; Escape only when focus is in the panel or on the badge and no other popover is open |
| 17 | done | While running: "Checking… 12 of 26", old findings at 60% opacity |
| 18 | partly | "What you brought" is first in the left column, one line per item with the value on the right and Show, one line per place, folded to a line after the first visit. The card still lists the stage item rather than opening it exactly |
| 19 | done | Ghost button, stacked under "New world" on a phone, and the empty-state sentence |
| 20 | partly | `accent-color`, the drop zone, and styled selects in the panel and the flow. The map's "Layer" menu is untouched |
| 21 | done | The "Coming later" box is one line inside the checks fold |
| 22 | done | "Switch all back on" and counts in each level's legend |
| 23 | done | Empty name with "e.g. Avalon", "Build the world", "The wizard will build your world around these", "Fill in what you know. The wizard makes up the rest to fit.", the kept fold hidden when empty |

Two causes found while applying it:

- The day that went from 31 to 24 hours: the fix for a moon called `syncPlanetFromSystem`, which writes every value the solar system derives onto the planet card. In the review's world the card said 31 hours and the solar system's planet said 24, so moving a moon also rewrote the author's day. That was wrong: a moon changes only the tides. The moon fix now writes only the tide range. The card fix still rewrites the card from the orbit, but it lists each value first and refuses to change a card value that holds a Given fact unless the author confirms. Given facts now keep the number the author gave (`Given.value`) so a fix can tell.
- 42.5% against 30%: step 2 measures the picture by area (42.5%), but adopting never wrote that into the crust stage, so the stage showed its default `landFraction` of 30% on a slider that did nothing. The adopted world now stores the share step 2 read, the stage shows the share of the built mask as text, and says so when fitting the picture to the grid moves it by 0.2 points or more.

Tests changed: the report tests follow the new report ("Checks of", the kept wording, titles instead of ids, the new CSV columns); the moon test reads the new sentence ("too close ... to hold together" with the Roche limit in the why); the card test reads "a day lasts 31 hours"; the import-model pole test reads "no land" for 0%; the browser spec follows the new panel, the table, the banner and the larger world of findings (a second moon and plane, so that the filters appear). Nothing was skipped or weakened.

---

## World Wizard UX/UI review 9: "Bring an existing world" and the checks (World-lint)

I changed no repository files and ran no tests, builds or the app. I looked at every screenshot from 01 to 23 and from 40 to 62 in `/tmp/claude-0/-home-user/99894b9b-be4a-59e1-ae5e-db97da4cce45/scratchpad/shots/audit/`. They are cited as `desk-NN` and `phone-NN`. I read:

- the engine: `apps/web/src/wizard/audit/` (`adopt.ts`, `engine.ts`, `report.ts`, `schema.ts`, `types.ts`, `rules/*.ts`)
- the screen: `apps/web/src/pages/wizard/audit/` (`AdoptFlow.tsx`, `AuditPanel.tsx`, `AuditHost.tsx`, `LintBadge.tsx`, `audit.css`) and the World-lint row and "Go to the place" in `pages/wizard/WizardPage.tsx`
- the design note, `docs/designs/stage-36-world-wizard.md` § "Import and audit" (line 731 on)
- the owner's spec: lines 239–249, the edit contract at 187–203, and lines 50, 110 and 1150

Tags: **[Shot]** seen in a screenshot; **[Code]** found in the code (file and line given); **[Inferred]** worked out from both, not run.

Two captions do not match their pictures:

- `desk-10` says the placed places are checked and "the audit finds nothing wrong with them". The picture was taken while the checks were still running ("Checking the world…"). The finished run on the phone (`phone-49`) shows two new findings that the placement itself caused (finding 1).
- `desk-11`/`phone-50` say the "World-lint" row counts the findings. On the phone that row is a screen further down, and `phone-46`/`phone-50` show no count anywhere (finding 6).

### Your points, in short

| Your question | Verdict |
|---|---|
| Does the author understand what "Bring an existing world" will and won't do? | **Partly.** The opening sentence is good. But the screen after the build contradicts it. The locked land stage still offers "Roll the land again", "A preset" and a Land share of 30%, while the mask gave 42.5% (`desk-07`). The author's places look like any generated town. Nothing says what happens to library entries they pick (finding 4) |
| "Given" and "Inferred" | "Given" is explained once, in grey text. **"Inferred" is never explained.** It shows only for a height map, and its pill looks like "Given", like the severity pills and like a selected chip (findings 4, 9) |
| Nothing brought is changed | Said three different ways: "without asking", "a run never changes them", "never changed by a run". A fix can move one of your places without saying it is one you gave. The moon fix also rewrote the planet card's day, unannounced (findings 2, 4) |
| Places step forgiving? | **No.** The parser is fairly forgiving (`,` `;` tab, N/S/E/W, `#` comments), but the hint does not say so. An out-of-range line gets a range lecture, not "95 is not a latitude". The same error is printed twice. There is no preview of how each line was read (finding 3) |
| Places without a position | The flow promises "the wizard finds a place for it once the world is built". **It does not.** The places wait silently until the author happens to open World-lint, which says "0". When placed, a "port" lands inland, and the checks then flag it (finding 1) |
| Asked for something the author can't know | **Latitude and longitude of their towns.** An author with a drawn map knows where a town is on the picture, not its latitude (finding 3). Axial tilt is optional and fine |
| "World-lint" vs "Checks" vs "audit" | **Three names for one thing, plus a fourth.** The badge says "Checks", the panel and row say "World-lint", the report says "Audit of …" and is saved under "World audits/". Jargon: Roche limit, Hill sphere, habitable band/zone, break-up line, ms, seed, run, Markdown/CSV, "forced changed" (finding 5) |
| Severities understandable, not colour alone | The words are good and do not rely on colour. But the three pills have the same shape. The badge shows the worst severity only by the colour of its number. "Cannot be true" red is almost the brand rust (finding 9) |
| "Accept as is" vs "Mark as intentional" | **Not clear, because they do the same thing.** Both silence the finding and put it under "Set aside". The only difference is an optional note (finding 8) |
| "Let the wizard fix it" says what will change, and that it can be undone | **No.** "Move it to a safe distance" also rewrote the card's day (31 → 24). It put 8 surface stages out of date and created a new finding. The Undo it promises is under the panel (finding 2) |
| Many findings; none | Many: no grouping. With level chips and two dropdowns the first finding starts 250 px down on desktop and 610 px down on a phone. None: a bare "Nothing to report" that proves nothing (findings 7, 11) |
| Panel covers the map; "Go to the place" | **Confirmed.** The 30rem panel covers the right third of the map, and `fitMap` centres the spot in the full map width. "Go" on a moon only opens the system level (finding 12) |
| Badge hidden on the phone surface | **Confirmed** (`audit.css` 323). The row count exists, but the row is off-screen and shows nothing at 0 (finding 6) |
| 8 default worlds give zero findings | An author will rarely see a finding, so they will doubt the checks run at all. The clean state must show what was checked, and must say which checks had nothing to look at (finding 7) |
| Phone layouts | Step 2 overflows the card sideways. The intro repeats on every step. The sheet's filters push the findings off-screen (findings 6, 14) |
| Keyboard and screen reader | Focus is lost after a fix or a mark. The summary re-announces after every edit. Place errors are not tied to the field (finding 16) |
| Saved report | Rules switched off are listed by internal id ("system.card-vs-orbit"). No date, no list of what was checked, no grouping. Set-aside items lose where and why (finding 15) |

---

### High: a promise is broken, or the author cannot do the job

1. **High. Places "without a position" are not placed when the world is built, the only way to place them is hidden, and the placement ignores the kind.** [Shot][Code]
   - Where:
     - The hint in `AdoptFlow.tsx` 485–487 ("the wizard finds a place for it once the world is built"); `desk-04`, `desk-06` ("2 waiting for a position").
     - The only button is inside World-lint (`AuditPanel.tsx` "Find places for them"; `desk-09`, `phone-48`), whose badge reads "Checks 0".
     - `adopt.ts` `positionsFor` 326–330 scores settlements by habitability only.
     - `phone-49`: after placing, "Port Sel is called a port but lies far from the sea" and "Civilisations is out of date: forced changed."
   - What is wrong for the user:
     - They are told the wizard will place them. It doesn't, and nothing on the built world says two places are missing.
     - The badge says 0, so they have no reason to open the panel.
     - When they do place them, the wizard puts their port inland, and then the wizard's own check scolds them for it. That is the opposite of building trust.
     - Desktop: once "Find places for them" is pressed, the box simply vanishes (`desk-10`). It does not say where the places went.
   - Fix:
     - **Banner on the surface after the first build of an adopted world** (above the map, full width of the map column, `--paper-raised`, 1px `--rule` border, 12px radius, 12/16px padding):
       "**2 of your places are waiting for a spot:** Port Sel, The Spire. [Find spots for them] [I'll place them myself]".
       "I'll place them myself" turns the map into a place-picker: the next click on land drops "Port Sel", then "The Spire". Show the banner while `adopt.unplaced.length > 0`.
     - Count the waiting places in the badge as notes ("Worth a look"), so it never reads 0 while places wait.
     - After "Find spots for them", replace the box with: "Placed: **Port Sel** on the coast near 12°N 40°E · **The Spire** on high ground near 31°S 8°W. [Show on the map] [Undo]".
     - In `positionsFor`, score by kind: port words (the PORT_WORDS list the surface rule uses: port, harbour, haven, quay, wharf, landing) take only coastal land cells, scored by habitability. Mountain, peak and spire words take height. Everything else takes habitability.
     - Mark a position the wizard chose as Inferred: "Port Sel: spot chosen by the wizard (Inferred)".
     - Change the hint to: "A place without a position waits. After the world is built you can let the wizard find it a spot, or click where it goes."
     - Fix the reason "forced changed": the stale-stage reason must be a sentence. Map it to "Civilisations is out of date: your places changed." (printed by `rules/surface.ts` 509).

2. **High. "Let the wizard fix it" changes more than its label says, shows no before and after, and its Undo is hidden under the panel.** [Shot][Code]
   - Where:
     - `desk-14` → `desk-15`, `phone-53` → `phone-54`. `rules/system.ts` 93–97 (label "Move it to a safe distance"; detail "…just outside the break-up line, or inside the stable limit…"). `AuditPanel.tsx` fix button (detail only in `title` and in a grey hint below the other buttons).
     - The header's undo and redo arrows (`desk-07` at x≈1782) sit under the 30rem panel in `desk-15`.
   - What is wrong for the user:
     - After the fix, the moon finding **and** the card finding ("the card says 31, the orbit gives 24") are both gone. So the card's day was rewritten too.
     - Climate through Civilisations (8 stages) turn "Out of date", and a new finding appears: "Climate and 7 more stages are out of date".
     - None of this was said before the press. The detail says "or", so even the moon's new distance is not stated.
     - The owner's edit contract (spec 199–200) asks for a before-and-after the author approves.
     - "Undo takes it back" points to a button the author cannot see.
   - Fix:
     - Put a **before/after list** right under "Why", above the buttons. Two columns (`grid-template-columns: 1fr auto 1fr`), 0.85rem, the arrow in `--ink-soft`:
       - "Close Moon's distance: 8,400 km → 9,600 km"
       - "Planet card, day: 31 h → 24 h" (only when it changes)
       - "Out of date afterwards: Climate, Water, Erosion and 5 more (run them again to see the change)"

       The engine fix gets a `preview(inputs)` that returns these lines. The apply already knows them.
     - Label the button with the result, not the method: "Move Close Moon out to 9,600 km". Drop "Let the wizard fix it:" from the button. Put it as a small heading above the list instead: "The wizard can fix it".
     - If a line touches something Given, show it first with the Given pill: "**Given** Planet card, day: 30 h (you gave this) → 24 h". Make the button secondary with the text "Change what you gave". Never apply it in one click.
     - After applying, show in the panel, at the top of the list, a `role="status"` box (`--paper-raised`, 3px left border `--accent`): "Done: Close Moon moved to 9,600 km; the card's day is now 24 h. [Undo]". The Undo button calls `session.undo()`. Keep the box until the next edit.
     - Move "Run what's out of date (8)" into that box when the fix staled stages: "[Run the 8 stages again]".

3. **High. The places step asks for latitude and longitude, gives unhelpful errors (twice), and never shows how each line was read.** [Shot][Code]
   - Where: `desk-04`, `phone-43`; `adopt.ts` 54–110; `AdoptFlow.tsx` 476–500 and `problemHere` 229–231 (the same message again via `setError`, printed under the library search).
   - What is wrong for the user:
     - An author bringing a drawn world knows where Karo is **on their map**, not its latitude.
     - "Vale, 95, 20" gets "latitude goes from −90 to 90 and longitude from −180 to 180". It doesn't say 95 is the problem, or that they probably wrote x before y. The compass-letter form and `;` or tab separators work, but are not mentioned.
     - Unknown kinds silently become "landmark".
     - The second copy of the error sits under the wrong field.
   - Fix:
     - **Show a read-back table** under the textarea, live, one row per line, 0.85rem: `Line | Name | Kind | Where`. Where reads "20°N 10°E", "waits for a spot", or, in `--danger`, "not read: 95 is not a latitude (it must be 90 or less)". Kinds read "town" or "landmark (from “mountain”)". This replaces the separate red paragraphs.
     - Error wording by case:
       - Latitude out of range, longitude in range: "Line 2, Vale: 95 is not a latitude (from 90 S to 90 N). Did you mean “Vale, 20, 95” (latitude first)?"
       - Both out of range: "Line 2, Vale: these look like map coordinates, not latitude and longitude. Leave the position out and place it on the map later."
     - **Positions from the picture:** when a picture was brought (step 2), show it beside or under the textarea (full card width, 2:1) with the read places as dots. Each "waits" row gets a [Place on the picture] button: the next click on the picture sets its latitude and longitude from the picture's frame. Also accept `Name, x%, y%` ("Karo, 30%, 40%" = 30% across, 40% down the picture) and say so.
     - Hint text: "One place a line: `Name`, `Name, kind` (town, port, mountain…), or `Name, latitude, longitude` (31.2N, 12E works too). Leave the position out if you don't know it; you can place it later."
     - Don't repeat parse problems through `setError`. When Next is pressed with problems, focus the first bad row of the table and put "Fix or delete the lines marked in red (1)" next to the Next button.
     - Wire the textarea with `aria-invalid` and `aria-describedby` pointing at the table's problem summary.

4. **High. After the build, the world does not look like "what you brought is kept exactly": the locked stage still offers to replace it, the numbers disagree, and the author's own places are invisible.** [Shot][Code]
   - Where: `desk-07`, `desk-08`, `phone-47`; `StageControls.tsx` 123 ("Set by the imported mask." under a 30% Land share); the review hint in `AdoptFlow.tsx` 610–614; the "What you brought" card.
   - What is wrong for the user:
     - Step 2 said "Land covers 42.5%". The Land and sea stage, marked Locked and Given, shows Land share 30% with an active-looking slider. It also offers "A preset / My own stack", "Replace the imported mask…" and "Roll the land again".
     - On the globe, none of Karo, Port Sel or The Spire stands out among Mataulu, Faerlion and the rest.
     - "3 places you named" is a count, not names.
     - "Inferred" appears only for a height map and is explained nowhere.
     - The promise is worded three ways ("without asking", "a run never changes them", "never changed by a run"), and "a picture's stage", "seed" and "run" are jargon.
   - Fix:
     - When `crust.source === "import"` and the stage is locked, show the true share read from the mask ("Land share: 42.5%, from your picture"). Show it as text, no slider. Hide "A preset / My own stack" and "Roll the land again". Keep "Replace the picture…" and add "Unlock to change it". Same for heights.
     - Draw Given places with their own marker: an 11px rust (`--accent`) diamond with a 2px white outline, label in bold. Add a map key row: "◆ Your places".
     - "What you brought" lists each place: "◆ Karo, 20°N 10°E [Show]", "◆ Port Sel, spot chosen by the wizard [Show]", "◆ The Spire, waiting for a spot". Each [Show] calls the same `goTo`.
     - One sentence everywhere (step intro, review, card): "**Given**: what you brought. It is kept exactly and locked; no run changes it, and the wizard asks before any fix touches it. **Inferred**: worked out from what you brought, like the coast read from your height map."
     - Pills:
       - Given: solid `--accent` background, white text, 12px lock icon before the word.
       - Inferred: transparent background, 1px dashed `--ink-soft` border, `--ink-soft` text, no icon.
     - In the review, replace the hint with: "The rest of the world is made to fit these. You can look at it, change it or make it again. Building takes a few seconds after you press Make the world."
     - On step 1 under "Places", add: "Entries you pick are linked to their place on the map; the entries themselves are not changed."

5. **High. One feature, four names, and terms an author will not know.** [Shot][Code]
   - Where:
     - The badge: "Checks 3" (`LintBadge.tsx` 31).
     - The panel title, the row and aria-labels: "World-lint" (`AuditPanel.tsx` header, `WizardPage.tsx` 914, `LintBadge.tsx` 16–17).
     - The report: "# Audit of …" (`report.ts` 16). The entry: "World audits/<name> audit.md" (`AuditHost.tsx`). Undo entries: "Audit: …".
     - The texts: "Roche limit", "Hill sphere", "habitable zone/band", "break-up line", "stable limit", "26 checks, 16 ms", "forced changed".
   - What is wrong for the user: they see "Checks" in a header and "World-lint" in the panel that opens, and may think they opened something else. "Lint" is a programmer's word. The physics terms make a "Cannot be true" finding read like a textbook rather than a story problem.
   - Fix:
     - Call it **"Checks"** everywhere the author reads it: badge "Checks 3", panel title "Checks", row "Checks", aria-label "Checks: 3 things to look at", report "# Checks of Troubled world", entry "World checks/Troubled world checks.md", undo labels "Checks: Move Close Moon out to 9,600 km". Keep "World-lint" only in code and the design note.
     - Summary line: "3 things to look at. 26 checks ran. Nothing changes until you press a button." Drop the milliseconds.
     - Rule texts:
       - Moons: "Too close to its planet: closer than about 9,500 km, the planet's pull would tear a moon apart into a ring." Then: "Beyond about X km the planet cannot hold a moon; it would drift off round the star."
       - Rule list: "A moon too close to hold together, or too far for its planet to keep."
       - "habitable zone": "the band round the star where the starlight lets oceans stay liquid".
       - "habitable band": "the part of the galaxy calm enough for life".
     - Keep the technical name only as a grey aside in "Why", for those who want it: "(This distance is called the Roche limit.)"

6. **High. On a phone the surface has no badge, and the sheet hides the findings under its filters.** [Shot][Code]
   - Where: `audit.css` 322–325 (`.ww-lint-badge.is-on-surface { display: none }`); `phone-46` and `phone-50` (no count anywhere on screen); the row in `phone-47` (no count at 0, a scroll away); the sheet in `phone-51`, `phone-53` and `phone-60` (first finding at y≈1240 of 1992 px; the fix button cut at the bottom).
   - What is wrong for the user: on the phone surface, the screen used most, there is no sign that anything was found. When they do open the sheet, it shows the title, a two-line summary, 7 level chips in two rows and two full-width dropdowns before the first finding. On a 13 mini nothing would show.
   - Fix:
     - Show the badge icon-only on the phone surface: remove the `display: none`. In the toolbar row (`Seed · Random · ⊞ · ↶ · ↷`), place it after redo as a 44×44 px button: ListChecks icon with the count as a 18px circle at top-right. The colour and shape follow finding 9. `.ww-lint-word` is already hidden on phones.
     - In the sheet (≤48rem):
       - Summary on one line: "3 things to look at".
       - Replace the chips and dropdowns with one row: a "Filter" button (with the active filter count, e.g. "Filter · 1") that opens the level chips and the two dropdowns in a fold.
       - Default: show findings straight under the summary.
     - Give the sheet a drag handle (36×4 px, `--rule`, centred, 8px from the top) and two heights: 50vh (findings visible, map still in view) and 86vh.
     - Make the sheet's head sticky (`position: sticky; top: 0; background: var(--paper)`), so Close and the count stay in reach while scrolling.

7. **High. With zero findings on all default worlds, the clean state has to prove the checks ran, or the author will never trust them.** [Shot][Code]
   - Where: `desk-23`, `phone-62`, `desk-09`; `AuditPanel.tsx` clean text ("Nothing to report. Every check that can run on this world agrees with it.").
   - What is wrong for the user:
     - They see "Checks 0" in grey on every world, and a panel saying "Nothing to report" twice (summary and box) above 7 chips that all say 0.
     - Nothing says what was looked at.
     - Nothing separates "checked and fine" from "had nothing to check": no story statements written, no regions, no sites, surface not built.
     - A feature that never speaks looks broken or decorative.
   - Fix:
     - In the clean state, hide the chips and dropdowns (they filter nothing).
     - Show a checked list instead, one line per level, 0.9rem, a 16px check icon in `--success` for passed and an em dash in `--ink-soft` for "nothing to check":
       - "✓ Space: 6 checks passed"
       - "✓ Solar system: 7 checks passed (orbits, moons, rings, the planet card…)"
       - "✓ Surface: 8 checks passed on the built map"
       - "— Regions: no regions yet, nothing to check"
       - "— Sites: no sites yet"
       - "— Story: no story statements yet. [Write one]"

       The engine already knows `rulesRun` and `surfaceChecked`. Add per-rule "had something to look at" to the run result.
     - Headline: "**All clear.** 21 checks found nothing that contradicts itself; 5 had nothing to look at yet."
     - Under it, once per world (dismissible): "Checks look for things in your world that cannot both be true, like a town standing in the sea, or a moon so close it would break apart. They never change anything on their own."
     - Badge at 0: the word plus a small check mark ("Checks ✓"), not "0", so it reads as a result, not as nothing.

### Medium: works, but is confusing or slows the author down

8. **Medium. "Accept as is" and "Mark as intentional" do the same thing.** [Shot][Code]
   - Where: `desk-14`, `desk-17`, `phone-56`; `AuditPanel.tsx` `mark()`; both go to "Set aside", and only intentional has a note.
   - What is wrong for the user: two buttons, one meaning, so the author stops to work out a difference that doesn't exist. "Why is it so? (a myth, your will; optional)" reads oddly.
   - Fix:
     - Replace both with one button: "**Keep it as it is…**". It opens the field, labelled "Why? (optional, for your notes: a myth, a curse, a story reason)", and the buttons [Keep it] and [Cancel].
     - Store `as: "intentional"` when a reason is given and `"accepted"` when not. Older marks still read.
     - Under "Set aside", show "Kept: <reason>" or "Kept, no reason given", plus where (level) and a [Show it again] button. Rename "Report it again" to "Show it again".
     - Button order in a finding: [fix (primary)] [Go to the place] [Keep it as it is…].

9. **Medium. The severities are worded well but look alike, the badge uses colour alone, and "Cannot be true" looks like "Given".** [Shot][Code]
   - Where: `.ww-sev` in `audit.css` 195–215 (same pill, only the colour changes); the badge count colour (`audit.css` 24–34); `desk-12`; "Given" pill in `desk-06`.
   - What is wrong for the user: scanning a long list, the three pills differ only in hue. The badge's worst severity is colour only. The rust red is the brand colour of buttons, selected chips and the "Given" pill.
   - Fix:
     - Give each severity an icon and a fill, at 14px, before the word:
       - **Cannot be true**: lucide `OctagonX`, white text on `#a3261b`, solid pill.
       - **Probably not meant**: `TriangleAlert`, `#7a4d00` text on `#fbecc8`, no border.
       - **Worth a look**: `Eye`, `#2f4f6e` text on transparent, 1px solid `#9db3c8` border.
     - Card left border: 4px for Cannot be true, 3px for Probably not meant, 2px dashed for Worth a look, so the edge differs in shape as well as colour.
     - Badge: show the same icon as the worst severity before the count (OctagonX, TriangleAlert or Eye). Add it to the aria-label: "Checks: 3 things to look at, 2 cannot be true".
     - Keep `--accent` rust for "Given" (finding 4 makes it solid with a lock). The red differs, and the icons make them unlike.

10. **Medium. Finding texts repeat themselves and stack colons.** [Shot][Code]
    - Where: `desk-12`: "Close Moon: Too close: inside the Roche limit (about 9,526 km) the planet's pull tears a moon apart. It would become a ring." Then "Where: Close Moon", "Why: The planet's tides would pull a moon this close apart." Also "The planet card disagrees with the orbit: day length: the card says 31, the orbit gives 24." `rules/system.ts` 85 (`${m.name}: ${w.text}`).
    - What is wrong for the user: the title already carries the why, "Where" says only the name, and two colons in a row read as a log line.
    - Fix: one pattern for every rule:
      - **what** = a sentence about the thing: "Close Moon is too close to Troubled world to hold together."
      - **where** = the path: "Solar system › Moons › Close Moon (8,400 km from the planet)".
      - **why** = the reason: "Closer than about 9,500 km, the planet's pull would tear it apart into a ring."
      - Card: "The planet card says a day lasts 31 hours, but the planet's spin gives 24."
    - Show the what at 0.95rem with weight 600, and the tags line ("Solar system · Physics") at 0.78rem as now.

11. **Medium. With many findings there is no grouping, the filters take more room than the results, and an empty filter is a dead end.** [Shot][Code]
    - Where: `desk-12`, `desk-13`, `desk-21`, `desk-22`; `AuditPanel.tsx` filters and "Nothing matches this filter."
    - What is wrong for the user:
      - Seven level chips (four of them "0"), a Kind dropdown and a How-serious dropdown sit above every list.
      - The list is one flat run, problems first, with no headings.
      - On the Space and System levels the filter still starts at "All", so the author sees surface problems first while looking at space (`desk-21`).
      - "Nothing matches this filter." has no way back.
    - Fix:
      - Group the list under severity headings, h3 at 0.8rem uppercase `--ink-soft`: "Cannot be true (2)", "Probably not meant (1)", "Worth a look (1)". Inside each group, sort by level (space → story), then by name.
      - Show a level chip only when its count is above 0. The "All" chip stays. Move Kind and How serious into a "More filters" fold, closed by default.
      - Hide every filter when there are 5 findings or fewer.
      - When the panel opens on a level, put that level's findings first under a line "On this level (2)", then "Elsewhere (1)". Keep "All" selected so nothing is hidden.
      - Empty filter: "Nothing matches these filters. [Clear filters]".
      - When a check is switched off, say so in the summary: "3 things to look at · 1 check switched off for this world [Show]".

12. **Medium. "Go to the place" goes behind the panel on desktop, shows no mark, and on the System level does not reach the thing.** [Shot][Code]
    - Where: `audit.css` 41–53 (fixed panel, `width: min(30rem, 100vw)`, over the content); `WizardPage.tsx` 389–410 (`fitMap` on the full map); `goTo` for `system` only sets `{level: "system"}`.
    - What is wrong for the user: on a 1440 px screen the panel covers the right 480 px, about 40% of the globe (`desk-12`). A town fitted to the map centre can sit under the panel. Nothing flashes where the problem is. For "Close Moon" the author lands on the Orbits tab, not the moon.
    - Fix:
      - At ≥64rem, dock the panel instead of floating it: give the wizard root `padding-right: 30rem` while the panel is open (or a grid column of 30rem), so the map shrinks and nothing is under the panel. Below 64rem keep the overlay, and pass a right inset of 30rem to `fitMap`.
      - On arrival, draw a pulse ring at the spot: 28px circle, 2px stroke in the severity colour, scaling 1 → 1.6 and fading over 1.2 s, three times. Then keep a static 20px ring until the panel closes or another finding opens. Add a label chip above it with the finding's short what ("Drownport stands in the sea").
      - System level: pass `stage` and `ref`. Open the Moons tab and select the moon (`setParams({ level: "system", stage: "moons", ref })`). The same applies to planets, rings and the card.
      - On a phone, where the sheet closes on Go, show a floating chip at the bottom (48px high, 16px from the bottom edge): "← Back to checks (3)". It reopens the sheet on the same finding.

13. **Medium. The picture step does not show how the picture wraps round the world, and assumes a whole-world map.** [Shot][Code]
    - Where: `desk-03`, `phone-42`; `AdoptFlow.tsx` 348–470.
    - What is wrong for the user:
      - The preview is about 90×45 px, too small to judge a coastline.
      - Nothing says that the left and right edges meet, or that the top row becomes the north pole. Most authors' maps are of one continent, and their map would be stretched round the whole globe.
      - "The picture covers only a part of the world" is an easy-to-miss checkbox.
      - "Near the north pole: mostly sea (0% land)" says "mostly" for none.
    - Fix:
      - Before "Choose file", ask as two large radio cards (each 50% wide, 96px tall): "**My map shows the whole world**: a flat world map, about twice as wide as tall. The left and right edges meet." / "**My map shows one part of the world**: a continent or a region. You say where it lies."
      - If the image is not between 1.8:1 and 2.2:1 and "whole world" is picked, show: "This picture is 4:3, not 2:1. A whole-world map is usually twice as wide as tall. Is it one part of the world?"
      - Preview: the full card width at 2:1 (about 560×280 px on desktop), with dashed lines at the equator and at 30° and 60°, labelled at the left edge. Add a 160 px globe turning slowly beside it on desktop (under it on a phone), showing the read land.
      - Pole sentences: "no land" at 0%, "mostly sea" under 30%, "mostly land" over 70%.
      - Style the slider and the file input in the app's look (finding 20).

14. **Medium. The adoption steps overflow on a phone, the intro repeats on every step, and Next falls below the fold.** [Shot][Code]
    - Where: `phone-42` (help text, slider and the three "implies" rows run past the card's right edge), `phone-43` (Next cut at the bottom), `phone-44`/`phone-45` (the 4-line intro and the 2-row step pills take 730 px before the step's own content).
    - Fix:
      - Add `min-width: 0` on the card's flex/grid children, and `overflow-wrap: anywhere` and `max-width: 100%` on `.ww-adopt-card p, input[type=range]`. Make the implies rows `width: 100%; box-sizing: border-box`.
      - Show the intro paragraph on step 1 only. On later steps show one line: "Step 3 of 5: Places".
      - On a phone, replace the pills with that line plus a 4px progress bar (`--accent` on `--rule`).
      - Make the nav bar sticky at the bottom on ≤48rem: `position: sticky; bottom: 0; background: var(--paper); padding: 12px 16px calc(12px + env(safe-area-inset-bottom)); border-top: 1px solid var(--rule)`. Next goes on the right, full height 48px. Back and Cancel go on the left as text buttons.

15. **Medium. The saved report lacks what a reader needs and lists switched-off checks by internal id.** [Code]
    - Where: `report.ts` 15–48 and `AuditPanel.tsx` (`rulesOff: [...off]` passes ids).
    - What is wrong for the user: "## Rules switched off / - system.card-vs-orbit" is meaningless. The report has no date, no seed, no list of what was checked, findings are not grouped, and set-aside items lose their where and why. A report kept in the library should still make sense in a month.
    - Fix: write it as:
      ```
      # Checks of Troubled world
      2 December 2026 · seed 48213 · 26 checks, 25 on

      3 things to look at: 2 cannot be true, 1 probably not meant.

      ## Cannot be true
      ### Close Moon is too close to Troubled world to hold together.
      - Where: Solar system › Moons › Close Moon
      - Why: …
      - The wizard can fix it: Move Close Moon out to 9,600 km.

      ## Kept as they are (1)
      - The Lonely Plane cannot be reached from this universe. (Space › Planes) Your reason: “Reached only in dreams”.

      ## Checks switched off for this world
      - The planet card disagrees with the orbit

      ## What was checked
      Space 6 · Solar system 7 · Surface 8 · Regions 2 (nothing to check) · Sites 2 · Story 2
      ```
      - Pass rule titles, not ids, into `rulesOff`.
      - CSV: add `date`, `fix` and `rule` (title) columns.
      - After "Save as an entry", show "Saved as **World checks/Troubled world checks** (not yet saved to the library: it waits with your other unsaved changes). [Open it]". Put the check icon inline, not on its own line (`desk-20`).

16. **Medium. Keyboard and screen-reader gaps.** [Code]
    - Where: `AuditPanel.tsx`.
    - What is wrong, and the fix:
      - **Focus is lost when a finding goes away** after a fix, "Accept" or "Keep it". The pressed button is removed from the DOM, so focus falls to `<body>`. Fix: before applying, note the index. After the edit, focus the next finding's head button, or the previous one, or the summary when the list is empty. When the "Done … [Undo]" box from finding 2 appears, focus its Undo.
      - **The summary is `role="status"`** and re-renders after every run, which happens 350 ms after each edit. A screen reader then repeats "Nothing to report. 26 checks, 14 ms…" while the author paints. Fix: make the summary plain text. Add a separate visually hidden `aria-live="polite"` node that speaks only when the count changes: "Checks: now 3 things to look at."
      - **Finding heads**: add `aria-controls` pointing at the body's id. Put the severity word in the accessible name first, with a pause: wrap the pill in `<span>Cannot be true.</span>`.
      - **Places errors** are not tied to the textarea (finding 3).
      - **Arrow keys**: let Up and Down move between finding heads within `ul.ww-findings` (roving tabindex). Home and End go to the first and last.
      - **Escape** is caught on `document` and closes the panel even when focus is in another popover on the map. Fix: only close when focus is inside the panel or on the badge, or when no other `[aria-expanded=true]` popover is open.

17. **Medium. While checking, the panel says "Nothing to report" before it knows.** [Shot][Code]
    - Where: `desk-10` ("Checking the world…" above a box saying "Nothing to report. Every check that can run on this world agrees with it."); `AuditPanel.tsx` clean branch ignores `run.running`.
    - Fix: while `run.running`, replace the clean box with "Checking… 12 of 26" (from `run.progress`) and keep the old findings dimmed to 60% opacity until the run ends. Then fade to the new list. The progress bar stays as is.

18. **Medium. "What you brought" is a cramped count list, placed below "Across the world".** [Shot]
    - Where: `desk-08` (the 300 px column wraps "Day length: 30 / hours"); `phone-47`.
    - Fix:
      - Show each item on one line with the value right-aligned in a two-column grid: `Day | 30 hours`, `Year | 420 days`, `Moons | 2`, `Land and sea | land.png`.
      - Places get one line each (finding 4).
      - Put the card first in the left column of an adopted world, above PIPELINE, collapsed to one line after the first visit: "What you brought: 5 things, all kept [Show]".
      - Each line gets a [Show] link to its stage or the system level.

### Low: polish

19. **Low. The worlds page button looks like a browser default, and on a phone the order is reversed.** [Shot] `desk-01`: "Bring an existing world" is light grey with a grey border, not the app's ghost button. `phone-40`: it sits next to the title while "New world" wraps under it.
    - Fix: use the app's `ww-ghost` style (paper background, 1px `--rule`, 10px radius, 44px high).
    - On ≤48rem, stack "New world" (primary) then "Bring an existing world", both full width, under the title.
    - Empty-state text, add: "Already have a world, a map, a list of towns? **Bring an existing world** and the wizard builds around it."

20. **Low. Native controls break the look.** [Shot] Blue system checkboxes (`desk-02`, `desk-19`), blue range slider (`desk-03`), grey "Choose File" (`desk-03`) and system selects (`desk-12`).
    - Fix: set `accent-color: var(--accent)` on `.ww-adopt, .ww-audit-panel`.
    - Replace the file input with a dashed drop zone, full width, 120px high, 1.5px dashed `--rule`, 12px radius. Text: "Drop your map here, or **choose a file** (PNG, JPEG or WebP)". After a choice, show the file name and [Change].
    - Style selects like the "Layer: Satellite" menu button.

21. **Low. "Coming later" boxes take prime space.** [Shot] A 6-line dashed box ends every view of the panel (`desk-09`, `phone-57`), and step 1 has one too. Fix: in the panel, move it into the "Checks" fold, after the list, as one line: "More checks are coming: a tension map, checks against the encyclopedia's trees and timelines, and fixes that add a ridge or an anomaly."

22. **Low. Switching checks off: no way back in one go, and the list is long.** [Shot] `desk-19`. Fix: at the top of the fold, "25 of 26 on · [Switch all back on]" (shown only when some are off). In each level fieldset's legend, add the count ("Solar system · 6 of 7 on").

23. **Low. Small wordings.** [Shot][Code]
    - The default name "Brought world" (`desk-02`): leave it empty with placeholder "e.g. Avalon". Make the empty name the step's error ("Give the world a name").
    - "Make the world" → "Build the world".
    - "Here is what the world will be built around" → "The wizard will build your world around these".
    - "Check again" is fine. "Set aside (0)" → hide the fold when empty.
    - "Keep it, it is intentional" → "Keep it" (finding 8).
    - "Fill in what you know; leave the rest blank to have it made." → "Fill in what you know. The wizard makes up the rest to fit."
