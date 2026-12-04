# Stage 38: the AI proposes a type's properties from the text

- **Status:** Approved by Elad on 2026-12-04, with decisions A, B, C and D as recommended. Open question settled by default: link properties such as mother and father are proposed as well as relations, marked "Also proposed as a relation".
- **Board card:** F-2

- **For:** Elad Haviv. **Status:** proposal, for approval with the decisions below.
- **Parents:** [stage 35, types](stage-35-types-and-properties.md), [stage 33, relations from the prose](stage-33-relations-from-prose.md), [stage 3, field proposals](stage-3-review-and-ai-basics.md)
- **Mockup:** the mockup reviewed on 2026-12-04 (the entry with its Properties panel, the inbox, a type's "Fill from the text", desktop and phone).

## What's missing today

1. **A type's properties start empty, and stay empty.** Wren's entry says she was "Lady of the
   Marches" and "heir of House Varn", but `title` and `house` are blank until someone types them.
   With 200 persons nobody will.
2. **Propose fields reads dates, the type and relations only.** And because the answer is kept
   until the text changes, entries read before a property was added are never read for it.
3. **Proposals live in the inbox.** The Properties panel, where the empty field is, shows nothing.
   The entry page shows a proposed date in italics with a "proposed" link, and that is all.

## The design

**One reading, as in stage 33.** Propose fields, "propose on each publish" and the folder run also
read the entry's type's properties, in the same request. The model gets each property with its
kind, its choices and, for a link, the type it points at, and the properties the entry already has
a value for are left out of the request. It answers per property with the sentence, the exact words
that state it, and whether the sentence **says** it or it is only **worked out**. There is no
percentage: "Not said directly" is the only confidence shown, as for relations.

**Checks before anything is shown** (as for dates and relations): the sentence is in the entry and
the words are in the sentence; a **choice** must be one of the choices (case and plurals aside),
otherwise it is shown as "not a choice" with the nearest one (Decision C); a **number** must be in
the words as digits or words; a **checkbox** only when the words say yes or no; a **date** property
(year-month-day) only when the text writes such a date. The type's *usual dates* (born, died) stay
`time` rows in the entry's own words ("the third winter of the Long Frost"), proposed as today but
now shown in the "As a person" section. A **link** is matched like a relation's who: by title,
then other names, entries of the property's type first; "→ entry", "→ entry, as 'Corin'", or "no
entry yet" with the closest "Is this Ilsa Varn?" (Decision D). Map, chronicle and tree links are
not proposed (the prose rarely names them).

**Never overwrite.** A property the entry sets, or one the type gives a value, is not asked about.
If the text and a value set later disagree, the proposal turns into "no longer applies" (Dismiss
only). A proposal is never written until accepted; Accept writes to the draft, as today.

**Rejecting.** Reject keeps path, key and the sentence's hash: not proposed again while that
sentence stays the same. Editing the sentence makes it fair game again, as for dates.

**Where you decide** (Decision B):
- **The Properties panel** (editor). Under "As a person", an empty property with a proposal shows
  the value in proposal blue, dotted, with a ? mark, and Accept / Edit / Reject. Pointing at it, or
  focusing it, marks the words in the text (the browser's highlights, as stage 33). "Why?" opens
  the sentence. The section head carries "Accept the 3 clear ones" (said directly, matched, a valid
  choice), with Undo. When nothing is proposed: "Propose from the text" with the model's name.
- **The entry page.** Proposed values show in italics with "proposed", like dates today; a writer's
  click opens the Properties panel on that field.
- **The inbox.** A PROPERTY tag beside DATE and RELATION; filter "Properties"; keys `j k a r e`
  as today; "Accept the clear ones" per entry.

**In bulk: "Fill from the text" on a type's page** (Settings › Types and dates › person). It says
how many entries of the type there are, how many were never read for these properties (added to the
type after they were read), the cost with the model's name, and that dates and relations come too.
Start runs the existing browser-driven folder run over the type's entries (this device's key, one
entry at a time, while the page is open; "Continue" in Propose for a folder). It ends with
"23 values proposed for 8 entries. Review in the inbox" (opened on the Properties filter for that
type). Adding a property to a type does not start a run; the type page shows "9 entries not read for
title" with the button.

## Phone and desktop

- **Desktop:** the Properties panel beside the text, so the marked words and the field are seen
  together. The inbox as today.
- **Phone:** the Properties sheet. A proposed property is two lines: name, then the value with ?.
  A tap opens a sheet over it: the sentence with the words marked, how a link matched, Accept, Edit
  (the entry picker or the choices, full height), Reject. "Accept the clear ones" sits at the head
  of the section. The type page's Fill block is one column; the run goes on while the page is open.

## Empty and failure states

- **No AI model, or no key on this device:** no buttons; the type page says "Set up AI in
  Settings to fill these from your entries." A reader sees proposals but no buttons.
- **Nothing found:** "Nothing in the text for title, house or born." under the section, once.
- **A type with no properties:** no Fill block. **All read:** "All 14 persons were read for these
  properties." with "Read again" hidden (the cache makes it free anyway).
- **Offline:** proposals already made are shown (they come with the entry). Accept in the panel
  writes the draft on the device, like any field, and the decision is sent when back. Asking the AI
  needs a connection: "Proposing needs a connection."
- **Spending:** each entry read is one line in Your AI spending, under "Proposing fields"; the run
  stops and says why when the provider refuses (key, limit).

## Keyboard

Panel: Tab reaches each proposed value, then Accept, Edit, Reject; Enter on the value opens Why?;
Escape closes it. Edit on a link is the usual combobox (type to filter, arrows, Enter, Escape).
Inbox: `j` `k` `a` `r` `e` as today, listed in the ? sheet.

## Decisions

**A. When it reads.** (1) Only when asked, per entry. (2) **One reading with Propose fields, on
publish and the folder run, plus "Fill from the text" per type; adding a property never starts a
run by itself.** (3) Re-read every entry of a type each time a property is added.
*Recommend (2):* no new habit to learn, no surprise spending, and the bulk case has a clear home.

**B. Where proposals are decided.** (1) The inbox only. (2) **The inbox and inline in the
Properties panel, one component for both (like `ProposedRelation`).** (3) Inline only.
*Recommend (2):* the field is where you judge a value; the inbox is where you clear 40 at once.

**C. A choice the text names but the list lacks** ("Marshal"). (1) Drop it silently. (2) **Show it
as "not a choice", with the nearest choice to accept instead, and for an owner "Add 'Marshal' to
the choices".** Never written as an invalid value.
*Recommend (2):* it tells the owner the list is missing something, which is the useful news.

**D. A link to a name with no entry** ("Ilsa Thorne"). (1) Only propose links to existing
entries. (2) **Offer the closest entry ("Is this Ilsa Varn?"); else write the name as a link
to an entry not yet written, which then shows under Keep going's Wanted.**
*Recommend (2):* same as stage 33's D, and the name is not lost.

## Build notes

- **Server.** `ai/fields.ts`: `PROMPT_VERSION` 3; the request carries the type's properties
  (key, kind, options, `to`) minus those with a value; the answer gains `props: [{ key, value,
  quote, words, stated }]`; the cache key holds the property list, so adding a property makes the
  next request ask again. New pure `ai/propProposals.ts` (`checkProps`: choice, number, checkbox,
  date; links through `matchName` from `relationProposals.ts`), with tests. `proposals/store.ts`:
  op `set_prop` `{ key, value, kind, quote, words, stated, match?, maybe?, notChoice? }`; reject
  `{ path, op, key, quoteHash }`; "already set" reads drafts. Accept uses `setFrontmatterKey`.
  `state/proposals/read-for-props.json` (path → property keys read), for the type page's count.
  `POST /proposals/fields` per entry unchanged; `GET /types/:name/unread` (count, paths, estimate).
- **Web.** `components/ProposedValue.tsx` (+css; inline, sheet and inbox); `CustomProperties.tsx`
  `GivenRow` shows it when empty, plus "Accept the clear ones"; `Fields.tsx` italic proposed
  values for type props; the inbox gets the PROPERTY tag and filter; `pages/settings/Types.tsx`
  a Fill block reusing `folderRun.ts` with a list of paths; the highlight code from stage 33.
- **e2e stand-in** answers `props`. **Size:** about 4 days (server 1.5, panel and inbox 1.5,
  type page and run 0.5, tests 0.5).
- **Open note:** `mother`/`father` as link properties say what `relations` already say. Both are
  proposed from the same sentence; the field says "Also proposed as a relation". A later stage
  could offer to use relations for them instead.

## As built

What was built follows the design above; where they disagree, this section is right.

**Files.**
- `packages/schema`: the `set_prop` operation and its rejection (`state.ts`); `AcceptProps`,
  `TypeUnreadResponse`, `EntryFields.proposalId` and the inbox item's `type` (`api.ts`).
- `apps/server/src/ai/propProposals.ts` (new): the checks, as pure functions: the nearest choice,
  numbers and dates in the words, yes or no for a checkbox, link matching with the property's type
  first and "Is this …?" by first name, and which properties may be asked (`askable`).
- `apps/server/src/ai/fields.ts`: the same request now carries the type's properties; the answer
  has `props`; `PROMPT_VERSION` is 3, and the cache key holds the type and the properties asked, so
  adding a property asks again. `unreadFor` counts a type's entries not yet read for its properties.
- `apps/server/src/proposals/store.ts`: `set_prop` kept, one per property; rejections by property
  and sentence; `acceptProps`, which writes all the accepted values to the draft at once and is
  undone with the same Undo as relations; which entries were read for which properties
  (`read-for-props.json`).
- Routes: `POST /api/proposals/:id/props` and `GET /api/types/:name/unread` (both writers).
- Web: `components/ProposedValue.tsx` and `.css` (new, the one component for the panel and the
  inbox), additions in `CustomProperties.tsx`, `Properties.tsx`, `Fields.tsx`, `Edit.tsx`
  (`?props=key` opens the panel at that field), `Entry.tsx`, `Inbox.tsx`;
  `pages/settings/FillFromText.tsx` and `fillFromText.css` (new), shown in `Types.tsx`.
- Tests: `apps/server/test/aiProps.test.ts`; `apps/web/e2e/aiprops.spec.ts`; the e2e stand-in
  reads "Her <property> was <value>." and treats "perhaps" as not said directly.

**Differs from the design.**
- **Phone:** a tap on a proposed value opens it in place, under the field (the sentence, the match,
  Accept, Edit, Reject), not in a separate sheet: the Properties panel is already a sheet on a phone.
- **"Accept the N clear ones"** shows only when two or more are clear; for one, its Accept is enough.
- **Accepting in the panel** writes the value into the editor's text like any field, then tells the
  server the proposal was decided. Offline, the value is still written; a proposal whose value the
  entry now has is dropped when it is next listed, so the decision is not lost.
- **The inbox's "Accept the clear ones"** accepts an entry's clear properties and relations
  together, with one Undo.
- **The inbox's type filter** is a select beside the chips, shown when more than one type has
  proposals, or when the inbox is opened on a type.
- **"Not read for"** on the type page is grouped by count ("3 not read for title, age and rank, 2
  not read for house"), and says "none read for these yet" when nothing has been read.
- **The run** is the folder run, named "<type> entries"; a stopped run is continued from Settings ›
  Propose for a folder, as the design says.
- **A choice not in the list** is kept as the proposal's word (`notChoice`), with the nearest choice
  as its value. "Add '…' to the choices" saves the type and then accepts the word.
- **A reader** sees proposed values in the panel and on the entry's page, without buttons.

**Not built in this stage.**
- "Read again" for a type whose entries were all read.
- A spending limit per type run; the cost shown is an estimate.
- The type's usual dates still show as dates, not inside the "As a …" section.
- Using relations for `mother`/`father` instead of link properties (the open note above): both are
  proposed, and the field says "Also proposed as a relation".
