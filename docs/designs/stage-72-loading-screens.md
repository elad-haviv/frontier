# Stage 72 — Loading screens that look alive (proposal)

Approved by Elad on 2026-12-13 with every recommended decision: skeletons, a sweep, the 4 s / 15 s slow-network lines, and phone and desktop alike.

Mockup: https://claude.ai/artifact/TaP2xCjaUAKbXs9HkRJrJt (stage-72-loading-screens.html)

## 1. What's wrong today

- About 45 screens show a plain grey "Loading…" or "Opening…" in `--ink-faint` text, with nothing
  moving (for example `Unpublished.tsx:372`, `Inbox.tsx:456`, `Entry.tsx:569`, `MapPage.tsx:1517`,
  `App.tsx:396/420`, every settings page, `LibraryBody.tsx:39`).
- A word that never changes looks the same as a page that has frozen. On a phone on 4G it can stay
  for 2–5 s, under a header and over a dark empty page, so it looks broken, not busy.
- Nothing hints at what is coming, so when the content arrives the whole page jumps in at once.
- We already have the right pieces, just not applied everywhere: `<Progress>` (a thin moving accent
  line, used while a page *reloads*), the plan for skeleton cards on the maps page (stage 23), a
  still `.mp-skeleton` in ModelPicker, and a text shimmer `.talk-wait-what` in Talk. Stage 11 says
  "the old content stays with a thin progress line" for *reloads*. That rule stays. This proposal
  covers the *first* load, when there is nothing old to show.

## 2. Proposed system: one rule, four kinds

**Rule:** for the first ~200 ms show nothing (the page background only). Most loads finish in that
time, so nothing flashes. After that, show the placeholder for the screen's kind. After 4 s, add a
quiet line of reassurance. Content then fades in over 150 ms in place of the placeholder.

| Kind | What it looks like | Where |
|---|---|---|
| **A. List page** | The page title (real text, since we know it) and 5 skeleton rows shaped like the list's rows: a small chip, a title bar, a shorter faint line, and a rule under each row | Unpublished, Inbox, Versions, History, Status, Chronicles, Conflict, Spending log, Invites, Members, AiApps, Backups, AllProjects |
| **B. Document page** | A big title bar (serif size), a meta line of 2–3 short chips, then 6 text lines of varied widths (100/96/88/92/70 %, then a gap, then 60 %) | Entry "Opening…", Edit, ChroniclePage, Conversation, Talk |
| **C. Panel / inline** | 3 bars only, compact, with no title and no delay text. Inside small regions it is placeholder-only | LibraryBody side bar (as tree rows with an indent), HistoryPanel, RelationsPanel, ThingEmbed, ImagePicker (grid of square tiles), ModelPicker (`.mp-skeleton` gets the shimmer), GeneratePanel, Travel, settings forms (label bar + input-height box ×3) |
| **D. Unknown shape / full screen** | A centred mark: the "FRONTIER" wordmark in serif (or a small compass glyph) with the existing `<Progress>` line, 8 rem wide, under it, and the current words ("Opening the map…") under that | App boot "Opening Frontier…", MapPage, StarMapPage, SystemMapPage, StackPage, Gallery's first load |

**Shimmer:** each skeleton bar is a block in `--rule` colour. A soft light band sweeps across all of
them together, left to right, as one sweep over the whole screen and not bar by bar. This reads as
"filling in".

**Reassurance (A, B, D only):** after 4 s, a `--ink-faint` line fades in under the skeleton:
"Still loading — slow connection?" After 15 s it changes to "This is taking longer than usual." with
a "Try again" text button (it calls the page's existing `load()`/retry). The existing `<Problem>`
still replaces everything on a real failure.

**Reduced motion** (`prefers-reduced-motion: reduce`): there is no sweep. The bars hold still at
opacity 0.6. Kind D's line becomes a full-width bar at 50 % (the rule Progress.css already has).
The timed text still appears, since it is the only sign of progress.

**Accessibility:** the placeholder wrapper has `role="status"` and `aria-live="polite"`, plus one
visually hidden label ("Loading your unsaved changes"). The skeleton shapes are
`aria-hidden="true"`. The page's main region gets `aria-busy="true"` until the content arrives.
The 4 s text lives inside the same status region, so a screen reader announces it once.

**Cost:** one `Loading.tsx` (`<Loading kind="list|doc|panel|screen" rows={5} label="…" onRetry?>`
with a `useDelayed(200)` hook inside) and one `Loading.css`. Each call site is then a one-line
swap. There are no new dependencies, and the effect is pure CSS.

## 3. Phone vs desktop

- It is the same system on both. On a phone (≤ 640 px) list rows drop the right-hand meta bar. Each
  row has two lines, as the real rows do, and the screen shows 6 rows so it fills the viewport.
  Desktop shows 5 rows with the meta bar on the right.
- Kind D sits at 38 % of the viewport height on a phone, not 50 %, so it doesn't feel lost below
  the thumb.
- The side bar (kind C) only matters on desktop and in the phone drawer. The drawer gets the same
  tree-row skeleton.

## 4. Decisions for the owner

1. **Skeletons or a spinner?** (a) Shaped skeletons (A–C) plus the mark for D; (b) one spinner
   everywhere; (c) just animate the "Loading…" text. **Recommend (a).** It feels fastest and shows
   what is coming, and it matches the skeleton cards already planned for maps.
2. **Shimmer sweep or soft pulse?** (a) A sweep of light across the bars; (b) bars gently pulse in
   opacity. **Recommend (a), the sweep.** It clearly says "working" on a dark screen. (b) is the
   fallback if it feels too busy.
3. **Slow-network message?** (a) After 4 s, "Still loading…", then after 15 s a Try again button;
   (b) no message; (c) message at 8 s only. **Recommend (a).**
4. **Desktop too, or phone only?** **Recommend both.** It's one component, and desktop shows the
   same frozen word today. On fast desktop loads the 200 ms delay means it is rarely seen at all.

## 5. Visual specs for the mockup

Dark theme (the owner's phone) / light values:

- Page `--paper` #171512 / #f7f3ea. Raised `--paper-raised` #1f1c18 / #fffdf8. Text `--ink`
  #ebe4d6, `--ink-faint` #9a917f / #6e665a. Rule `--rule` #35302a / #ddd4c2. Accent `--accent`
  #e08a5f / #9a3b1c, `--accent-soft` #3a261d.
- Fonts: titles `--serif` ("Iowan Old Style", Palatino, Georgia), UI `--sans` (system-ui).
- **Skeleton bar:** background `var(--rule)`. Radius 4px (chips 99px, thumbnails 6px). Text-bar
  height 0.8rem. Title bar 1.6rem high and 45–60 % wide. Chip 1rem × 3.5rem. Gap between lines
  0.55rem.
- **List row (A):** padding 0.9rem 0, `border-bottom: 1px solid var(--rule)`, like `.changes > li`.
  Row = [chip 3.5rem] + [title bar 40–70 %, varied per row], then a second line 25–35 % wide at
  opacity 0.6.
- **Doc (B):** title bar 1.9rem high, 55 % wide, margin-bottom 0.9rem. Meta chips 1rem high, 4–6rem
  wide, gap 0.5rem. Body lines 0.8rem with 0.7rem gaps. Max width matches the entry column.
- **Shimmer:** `background: linear-gradient(90deg, var(--rule) 0%,
  color-mix(in srgb, var(--ink) 10%, var(--rule)) 50%, var(--rule) 100%) var(--rule);`
  `background-size: 200vw 100%`, `background-attachment: fixed` (one sweep across all bars).
  Animate `background-position` from `100vw 0` to `-100vw 0`, 1.6 s, `ease-in-out`, infinite.
  Fallback pulse: opacity 0.55↔1, 1.4 s ease-in-out alternate.
- **Kind D mark:** "FRONTIER" in `.wordmark` style (serif 600, letter-spacing 0.14em, uppercase,
  1.1rem, `--ink-soft`) with opacity breathing 0.55→1→0.55 over 2.4 s ease-in-out. Under it, 0.9rem
  apart, the existing `.ui-progress` line, 8rem wide, 2px high, accent at 35 % sweeping every 1.1 s.
  Caption 0.85rem `--ink-faint`, 0.75rem below.
- **Timings:** placeholder appears after 200 ms with a fade in of 150 ms ease-out. "Still loading
  — slow connection?" appears at 4 s, 0.85rem `--ink-faint`, centred, fade 300 ms. At 15 s the text
  becomes "This is taking longer than usual." plus a quiet "Try again" button (accent text). Content
  arrival: the skeleton is removed and the content fades in over 150 ms (no fade under reduced
  motion).
- **Mockup interactions:** a phone frame (390×844) and desktop frame showing the Unpublished page
  with the header, a toggle for Dark/Light, a "Replay load" button with a speed slider (fast 150 ms
  / 4G 3 s / stalled 20 s) so the delay, the reassurance and the fade-in can be seen, a "Reduced
  motion" toggle, and tabs for kinds A/B/C/D (Unpublished, Entry, Settings + side bar, Map boot).

## 6. As built

- `components/ui/Loading.tsx` (`kind` = list, doc, form, panel, tree, tiles or screen) and `Loading.css`. Whole-page placeholders add `className="ui-loading-page"`, which gives them the `.entry` column.
- Each bar sweeps its own light band with `transform`, not a fixed background, because iOS Safari ignores `background-attachment: fixed`. All bars start together, so they still read as one sweep.
- Left as they were: the inline embed waits in ThingEmbed (inside entry text), ModelPicker's own skeleton, and the Maps page cards, which already pulse.
- Test: `e2e/loading.spec.ts` holds the unsaved-changes call and checks the rows, the slow line and the hand-over.

## 7. Chat suggestions (added 2026-12-13)

Elad asked for the same thing for the "You could say" suggestions in Talk. While the ideas are on
their way (the first time, after each answer, and after pressing ↻), the row shows three grey
chip-shaped bars with the same sweep instead of being empty or showing the old ideas. The fixed
starters ("What do you want most…") still show when no ideas come back.
