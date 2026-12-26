# Stage 77: Check a text against the lore

Asked by Elad on 2026-12-24: "can we plan and make a feature to check texts for consistency against the lore?"
Approved by Elad on 2026-12-25, as shown, with every recommended decision.

Read as: any text, above all one that isn't in the library (a chapter, a scene, session notes), and also a saved entry.

## 1. What's wrong today

- **Consult** (stage 24) is the only check, and it lives in the editor, so it works only on an entry you are editing.
- It is a second opinion, not a full check. It shows at most 8 findings across lore, clarity, gaps, voice and structure. Past 12,000 characters it reads only the opening of an entry (plus your changed passages).
- It looks up entries once for the whole text: up to 6 that link here and 8 that the text names or the search finds. In a long chapter most of what is mentioned is never compared.
- The only world rule it knows (the Nirani have no visual culture) is written into the code. Avalymia's own rules, in AGENTS.md, are not read.

## 2. The design

**Ask the lore** gets a second tab, **Check a text**.

1. Paste a text, open a .txt or .md file, or choose an entry. Press **Check**.
2. The text comes back with the lines marked, and the findings beside it:
   - **Contradicts the lore**, with the line from the entry it disagrees with, quoted word for word. **Breaks a world rule** is the same, from your rules.
   - **Might contradict**, when it could be a character's belief, a lie or a figure of speech.
   - **New to the lore**: names and facts no entry covers, with **Draft an entry**.
   - **Agrees**, with the line that supports it.
3. For each contradiction: **Use this** (puts the suggested wording in the text, with Undo), **It's intended** (stays quiet when you check again), or **Open entry** (when it's the lore that needs changing).
4. **Copy text** takes the corrected text away. **Check again** runs it on the text as it is now.

An entry's ⋯ menu gets **Check against the lore**, which opens the same screen with that entry. A fix there is an unsaved change to the entry.

Consult stays as it is, for a quick opinion while you edit.

**Phone:** the text fills the screen. Tapping a marked line, or **Next**, brings the finding up from the bottom.
**Keyboard:** Tab moves through marked lines, Enter opens one, Esc closes it or stops a check. Ctrl/⌘+Enter starts a check, as in Ask.
**Other states:** checking (with progress and Stop; you can leave the page), nothing contradicts, no model chosen, offline.

## 3. How it stays honest

- The text is split into passages. For each one Frontier lists the statements it makes and finds the entries that bear on them, so a long chapter gets the same care at the end as at the start.
- A contradiction is shown only if its quote is found word for word in the entry. Without one it is dropped.
- Each contradiction is looked at a second time, against the entry it cites, before you see it. This is to cut false alarms.
- "Not in the lore" is never called a contradiction.
- The result names the entries it read and says that others could still disagree. It can miss things, and it never claims a text is fully consistent.
- Published entries only, with their properties and their chronicle years. Appendices are left out, as in Ask.

A long text takes several model calls per passage, so it costs more than a Consult. It uses the model chosen for lore conversations, and its cost shows with your other AI spending. Frontier has no spending cap. The number of passages is shown before you press Check.

## 4. Decisions

1. **What can be checked?** *Recommended: pasted text, a file, or one entry.* Scanning the whole library against itself is a good second step. It costs far more, and it needs its own list to work through.
2. **Where does it live?** *Recommended: a second tab in Ask.* A place of its own in the side bar would be easier to find, but the bar already has eight places.
3. **What does it report?** *Recommended: contradictions first, with New and Agrees one tap away.* Contradictions alone would be quieter, but you'd lose the list of new names worth an entry.
4. **Are checks kept?** *Recommended: yes, the text and its findings, visible only to you, until you delete them.* That lets you leave and come back, and it remembers what you marked as intended. They are never part of the library, its history or an export.

## 5. Building it

- Server: `ai/loreCheck.ts` (passages, statements, comparison, second look), sharing `lookUp` and the quote check with `lore.ts` and `review.ts`; world rules read from the library's AGENTS.md instead of the code; `routes/loreCheck.ts`; a private store beside `consults/`.
- Web: the tab in `Ask.tsx`, a results page at `/ask/check/:id`, the item in the entry's ⋯ menu.
- Tests: false quotes dropped, long texts read to the end, intended findings stay quiet, a person sees only their own checks; browser tests on phone and desktop.
- Before it ships: a trial on a passage with planted contradictions, to see how many it catches and how many false alarms it raises.

## 6. As built

- A check needs Frontier to stay open. The AI key is the device's own and is on the server only while a request lasts, so closing the app stops the check. Other pages of Frontier can be looked at meanwhile, what was found is kept, and **Continue** goes on from the passage where it stopped. The mockup's "You can leave this page" became words that say this.
- The most checked at once is 90,000 characters, about 15,000 words.
- The trial with planted contradictions on a real model was not made while building: no model could be reached from there. The tests use a stand-in, so they say nothing about how many contradictions a real model catches or how many false alarms it raises.
- Code: `ai/loreCheck.ts` (the work), `ai/checks.ts` (what is kept), `routes/loreCheck.ts`; on the web `pages/CheckText.tsx`, `pages/LoreCheck.tsx`, `components/loreCheck/`. `packages/vault` has the passages and the finding of words in a text, shared by both.
- Left for later: scanning the whole library against itself.
