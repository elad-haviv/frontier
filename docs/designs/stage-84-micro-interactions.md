# Stage 84: Micro-interactions

Asked by Elad on 2026-12-27: "Brainstorm and suggest micro-interactions for the UI, consult top experts in the fields of design and UX/UI."

Mockup: `stage-84-micro-interactions.html` beside this file (ten working scenes, Today against Proposed).

## 1. Who was asked

Four AI expert reviewers, each reading the code and screenshots from one seat: a motion designer, a feedback and accessibility specialist, a touch and canvas designer, and a novelist who designs writing tools. They checked their ideas against published work by real practitioners (section 7). No outside person was contacted.

What all four agreed on: how often something happens decides how much it may move. Actions done many times an hour stay instant. Delight belongs at the end of a piece of work. Two seats said on their own that the save line should do less than it does today.

## 2. What's wrong today

- **Studio can lose text.** Tried on the current build: type in part 1 with the connection cut, open part 2, and the line says "Saved" though part 1 never was. Type in part 2 and part 1's text is gone for good. Code: `pages/WorkPage.tsx`, `flush` and `typed` hold one unsent part only.
- **Studio's two tabs have no styling** until the Look book has been opened, so the shelf reads "WorksLook book". `Looks.css` is only loaded by the Look book page.
- The app has skeletons, swipes and slide-ins, but no shared speeds: durations run from 120 to 300 ms, chosen file by file. Panels slide in and vanish on close.
- Maps, Graph, Trees and Chronicles jump when they move the view for you. Star maps already glide.
- Deleting a comment is final and silent. An Undo elsewhere is wiped out by the next message.

## 3. The ideas, ranked

Size: S is hours of building, M a larger change, L needs a prototype first.

### Trust: did that work?

| # | Idea | Where | Motion | Size |
| --- | --- | --- | --- | --- |
| 1 | Studio keeps every unsent part, says why a save failed, offers Retry, tries again by itself, warns before closing the tab | `WorkPage.tsx` | "Saved" fades in, 150 ms | M |
| 2 | The save line is quiet while you write: "Saving…" only when a save is slow, problems at once | `SaveStatus.tsx`, `WorkPage.tsx` | less than today | S |
| 3 | Undo waits while pointed at or focused, and a plain message can't replace it | `Toast.tsx` | rises 8 px, 160 ms; leaves in 120 ms | S |
| 4 | Comments: delete and resolve fold away, with Undo | `CommentsPanel.tsx` | 260 ms fold | M |
| 5 | Copy and Cut say so when the browser refuses | `EditorContextMenu.tsx` | none | S |

### Place: where did I go?

| # | Idea | Where | Motion | Size |
| --- | --- | --- | --- | --- |
| 6 | One camera glide for Maps, Graph, Trees and Chronicles; any touch stops it; no move if the target is already in view | `MapPage.tsx`, `GraphCanvas.tsx`, `TreeDrawing.tsx`, `Timeline.tsx` | 220 to 320 ms | M |
| 7 | Pointing at a Layers or Entries row lights its shape | `LayerTree.tsx`, `EntriesPanel.tsx` | on after 80 ms, off at once | M |
| 8 | "You landed here": a wash on the heading a link jumps to | `Entry.tsx` | held 600 ms, fades 600 ms | S |
| 9 | Picked up, put down: held rows, bars and nodes lift, dropped ones settle | `useDragOrder.ts`, `Timeline.tsx`, `usePanZoom.ts` | lift 100 ms, settle 120 ms | S |
| 10 | Folding a Tree branch keeps the pressed card still | `TreeDrawing.tsx` | others slide, 200 ms | M |
| 11 | Drawing a tie outlines the card it will land on | `Board.tsx` | 80 ms | S |
| 12 | A picture opens from its place and goes back | `Lightbox.tsx` | 260 ms in, 180 ms out | M |
| 13 | Browser tabs named after the entry | `panels.tsx` | none | S |

### Ink: rare moments

| # | Idea | Where | Motion | Size |
| --- | --- | --- | --- | --- |
| 14 | The ink dries: published paragraphs arrive in ember and turn to ink, once, at the last passage edited | `Edit.tsx`, `Entry.tsx` | about 1 s, colour only | M |
| 15 | No longer a stub: a line draws under the title when an entry first passes 80 words | `Entry.tsx` | 450 ms, once per entry | S |
| 16 | The spark's question travels to the top of the blank page | `Spark.tsx`, `Edit.tsx` | 240 ms | M |
| 17 | A chapter goes Final: the dot fills like ink; "The End" when all are | `WorkPage.tsx` | 180 ms, then 300 ms | S |

Later, if wanted: a map card that grows into the map (L), and names with no entry marked as unwritten while editing (M).

## 4. Shared rules

- Four speeds in `styles.css`: 100 ms (press, lift), 180 ms (arrive), 120 ms (leave), 260 ms (large or rare). One easing for arriving, one for leaving. No springs.
- Panels leave the way they came. Docked side bars stay instant.
- Focus and typing work from the first frame. Anything started from the keyboard is instant.
- The finger is followed one to one. Only moves the app makes by itself are animated.
- Reduced motion: every movement goes; the information stays as a still mark or words.
- No animation library.

## 5. Phone and desktop

- Phone: no pointing, so rows light on tap. The spark crossfades (120 ms), as the keyboard is rising. iPhone Safari can't vibrate, so nothing relies on it.
- Desktop: pointing lights shapes; dragging shows a grabbing hand.
- Empty states don't change: none of these ideas adds one.

## 6. Refused

Transitions on every page, tab or Library click. Bounce, map momentum, drifting graphs. Confetti, streaks, word-goal bars, typewriter sounds. A tick on every autosave. Tumbling dice on Random entry. "Are you sure?" on small deletes.

## 7. Published guidance used

- Emil Kowalski, You Don't Need Animations: purpose first, frequency decides, never animate keyboard actions, under 300 ms. https://emilkowal.ski/ui/you-dont-need-animations
- Rauno Freiberg, Invisible Details of Interaction Design: interruptible, follows the finger, repeated motion becomes a burden. https://rauno.me/craft/interaction-design and https://rauno.me/craft/novelty
- Page Laubheimer, Nielsen Norman Group: most animations 100 to 500 ms, exits shorter than entrances. https://www.nngroup.com/articles/animation-duration/
- Dan Saffer on microinteractions: reuse what is on screen, plan for the thousandth visit. https://smartdesignworldwide.com/ideas/microinteractions-details-matter/
- Val Head, A List Apart: large movement and parallax trigger motion sickness. https://alistapart.com/article/designing-safer-web-animation-for-motion-sensitivity
- Apple, Designing Fluid Interfaces (WWDC 2018): motion you can redirect. https://developer.apple.com/videos/play/wwdc2018/803/
- W3C, WCAG 2.2 on status messages and timing. https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html

The ink colour fade (14) is longer than the 300 ms advice on purpose: it is colour only and blocks nothing.

## 8. Decisions

1. **How much to build?** Recommended: all three groups, Trust first, each as its own pull request.
2. **The ink moments?** Recommended: keep all four; each happens once and blocks nothing.
3. **Sound?** Recommended: none.
4. **A motion switch in Settings?** Recommended: no; follow the device's reduced-motion setting, as the app does now.

## 9. As built

All 17 ideas, approved on 2026-12-27.

- **Shared:** speeds and easings are tokens in `styles.css` and `motion.ts`; `glide.ts` moves every camera. Leaving things are a copy that nothing can press or read, so the page itself never waits.
- **Camera:** a place already well in view is selected without moving the map. Farther than two screens, the view jumps. A chronicle glides to an event; its zoom stays instant.
- **Rows:** feature and group rows light their shapes; layer rows do not.
- **Trees:** folded branches slide as cards; their lines fade in where they end up. Above 150 cards nothing slides.
- **Ink:** passages are compared by their letters and digits, so changed formatting alone is not marked. A new entry opens at its top. "No longer a stub" is remembered on the device.
- **Spark:** the question travels only when the button goes straight to the editor, not through the New entry dialog, and only if the editor is there within 400 ms (100 ms was planned; the editor often takes 200).
- **Comments:** deleting can be undone for ten minutes while the server runs, by the person who deleted it. Deleting a single reply has no Undo.
- **Dates:** lifted bars on a chronicle get a shadow but are not enlarged, since their ends are dates.
