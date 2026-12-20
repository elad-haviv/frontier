# Stage 76: a calmer top bar on entries

Asked by Elad on 2026-12-20, with a phone screenshot of "Universal Resonance Field": "The top bar
is really way too crowded, can you think like an expert UX/UI designer and make the best of it?"

Mockup: https://claude.ai/artifact/FW8o7HCEArkbvnqMGdkN7w (phone and desktop, today and proposed,
interactive). Shots in stage-76-shots/ (today-* = the app now, mockup-* = proposed, light and dark).

## 1. What's wrong today

- **Phone:** one 48px line holds ☰, the title, Back to last entry, Compare (with a count), Search,
  Pin, ⋯ and a boxed Edit, plus Outline once you scroll and the offline/unsent marks when they
  apply. Eight to ten targets on a 393px screen leave the title about 70px, so it reads "Univer…".
  The name is also printed big right below, so the truncated copy adds nothing.
- Icons of different weight compete: the orange Compare badge pulls the eye more than Edit, the
  page's main action. Back sits after the title, not where iOS puts back.
- **Desktop:** 13 unlabelled icons (pin, outline, in trees, graph, comments, private notes, full
  width | rename, move, history, export, edit). Five open panels that already have their own tab
  strip once open, so the bar duplicates the panel's tabs. Edit, the main action, is an unlabelled
  boxed pencil.

## 2. Proposed design

**Phone** (5 targets): `☰•  ←  [title]  🔍  ⋯  (✎)`
- Back moves left, next to ☰ (hidden when there is no previous entry).
- The title is hidden while the big heading is on screen and fades in once it scrolls away (the
  iOS large-title pattern): the name, and under it in small type the section reached. Tapping it
  opens the Outline as a bottom sheet (replaces the Outline icon that appeared on scroll).
- Compare leaves the bar: the dot on ☰ says something waits (texts to compare now count), the
  menu button's tooltip and description say how many, and Compare stays in the side bar's
  waiting links in the alert colour.
- Pin moves into ⋯ as the first item (a checkbox item: "Pin to Working on ✓").
- Edit becomes a round pencil in the accent tint (no box).
- Offline/unsent marks stay, left of Search, only when they matter.

**Desktop**: `crumbs  ‹ Last: X  ……  📌  ▥²  ⋯  [✎ Edit]`
- One side-panel button replaces the five panel icons; it opens the last-used tab, and shows the
  open-comments count. All panels (Outline, In trees, Graph, Comments, Private notes, History,
  Export) are tabs inside, as today.
- Full width, Rename, Move, History, Export always live in ⋯ (not only when narrow).
- Pin stays an icon (shows state; shortcut P). Edit gets a text label.

## 3. Empty and edge states
- No previous entry: no back arrow; the title gets the room.
- No headings: title without ▾; tapping goes to the top.
- Read-only entry or a reader: no Edit; ⋯ only lists what they can do.
- No open comments: no badge on the panel button.
- Other pages (maps, editor, Home) keep their bars; only entries change.

## 4. Keyboard and accessibility
- Existing shortcuts stay (P pin, Alt+← back). New: `]` shows/hides the side panel on desktop.
- ⋯ is a real menu (arrows, Esc). The phone title is a button named "Outline", out of the tab
  order while hidden.

## 5. Decisions

Approved by Elad on 2026-12-20: all four recommended options (the first of each pair).

1. Phone title: hidden at the top, fades in on scroll with the section, tap for Outline
   (recommended) / always show the name.
2. Compare on phone: ride on the ☰ dot and the side bar (recommended) / keep its own icon.
3. Desktop panels: one side-panel button, panels as tabs (recommended) / keep the 5 panel icons and
   only move Full width, Rename, Move, History, Export into ⋯.
4. Edit: labelled button on desktop, round tinted pencil on phone (recommended) / floating pencil at
   the bottom right of the phone.

## 6. As built

- Phone line: `PhoneBar` takes an optional `lead` (the back arrow) from `usePageTitle(title,
  extra, lead)`. The entry passes its title as a button (`.phone-entry-title`), hidden with
  `is-hidden` until the title row has scrolled away.
- `EntryToolbar` (desktop) is pin, Side panel, ⋯, Edit; `EntryPhoneActions` is ⋯ (Pin first) and
  Edit. The Side panel opens the tab kept in `frontier.shell.page`, if this entry has it, else
  Comments when some are open, else Outline, else Graph. Shortcut `]` (`entry.panel`).
