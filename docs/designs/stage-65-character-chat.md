# Stage 65: Character chat, overhauled

- **Status:** Approved by the author with all four recommended decisions (2026-12-11).
- **Mockup:** shared in the session (`stage-65-character-chat.html`). Screenshots of the build: [shots/stage-65/](shots/stage-65/).
- Follows [stage 27](stage-27-talk-with-a-character.md). The first-person and citation fix went ahead separately as PR 61.

## 1. What's wrong today

- **While waiting, nothing seems to happen.** The page shows one grey line, "Yagon is thinking…", with no motion and no clock. Your own words stay in the box, greyed out, and don't appear in the conversation until he answers. You can't tell if it's working, how long it has been, or stop it.
- **The answer arrives all at once**, often after 10 to 30 seconds, although the AI writes it word by word.
- **One reply looks like several messages.** Each of his lines is its own block with its own "Improvised" tag, note and "Add to Yagon's entry" link, so a three-line answer becomes three blocks and nine pieces of small print.
- **"Say it" looks broken.** With an empty box it uses the disabled style (dashed grey outline), which looks like a missing button. The box and button are two separate pieces.
- **There's no sense of who is speaking.** There's no name or picture next to his lines, and no times.
- **The header is a document title**, so on a phone it takes up half the screen before the conversation starts.
- **Errors are vague:** "The character did not answer." sits under the box with no way to retry, and your words are left in the box.

## 2. The design

**Header.** It's compact: Yagon's picture (or his initial), "Talk with Yagon", and the moment he speaks from on one line. A writer gets a "Name it" link when no moment is set. On the right are outline pills for "New conversation" and "Conversations 2". On a phone it becomes one row: picture, name and moment, then "Profile" and a conversations icon with its count.

**Conversation.**
- Your words are a soft rust bubble on the right, with the time under it. They appear the moment you press Enter.
- His reply is **one card** on the left, with his picture and name above it. Each line is a paragraph in the serif face, ending with a small chip:
  - The source entry's name links to that entry.
  - "Improvised" has a dashed red edge, and the line gets a faint dashed underline.
- "Add to Yagon's entry" appears for one line at a time: when you hover it on desktop, or tap it on a phone. A line that was added shows "✓ Added to entry".
- Long conversations get a day divider ("Today", "Yesterday").

**Waiting.** This is the main change.
1. **Thinking:** his picture gets a slow pulsing ring, and a bubble shows three bouncing dots. Under it, "Thinking · 0:07" counts up every second, so you can see how long you've waited.
2. **Taking long:** after 20 seconds it says "Still thinking · 0:24 · Taking longer than usual".
3. **Writing:** as soon as the AI starts writing, his words stream into the card with a blinking caret, and the label becomes "Writing · 0:09".
4. **Checking:** when he's done, "Checking against the entries…" shows for a moment. Then the source and Improvised chips appear. They can only appear at the end, because each line is checked against the entries once it's complete.

**Box.** It's one rounded field with the button inside it, focused with a rust ring.
- "Say it" is a rust filled pill when there's text. With an empty box it's a quiet outline, not dashed.
- While he answers, the button becomes **Stop** and you can already type your next line.
- Enter sends and Shift+Enter makes a new line, both shown as key caps.

**New conversation.** In the middle of the thread: his picture, "Yagon is listening", and one sentence on what Improvised means. Above the box, "Try asking" offers question pills: the standard opener plus each "Not known" trait as a question. On a phone the pills scroll sideways in one row.

**Didn't answer.** Your bubble stays in the conversation, marked "Not answered". In his place is a red-edged card, for example: "Yagon didn't answer. The AI took longer than 2 minutes, so Frontier stopped waiting. Your words are kept." It has **Try again** (main pill) and **Edit what you said**, which puts the words back in the box. If you press Stop, your bubble says "Stopped · not answered".

**Profile.**
- On desktop it's a side column the full height of the page, so it no longer floats as a short card. The moment is at the top in its own small card, saying which entries it keeps from him.
- Each kind of trait shows its count. An empty kind says so ("Nothing yet. Edit to add…") instead of being hidden.
- Each "Not known" trait has "Ask". Edit is an outline pill.
- On a phone, "Profile" opens it as a bottom sheet.

**Phone.** The header row stays at the top and the box stays at the bottom, above the keyboard and the safe area. The conversation scrolls between them. Line actions appear when you tap a line. Every button is at least 44 px.

**Keyboard and screen readers.**
- Enter sends and Esc stops while he answers.
- "Add to Yagon's entry" appears when a line gets keyboard focus.
- The waiting card is a polite live region that announces "Yagon is thinking" once, not every second, and announces the answer when it's done.
- The animations stop under prefers-reduced-motion. The dots and caret become a still "…" and the clock keeps counting.

**Under the hood.**
- `POST /api/characters/say/stream` answers as server-sent events, like `/api/lore/stream`: `run` first, then `text` pieces as they're written, then `done` with the checked lines, or `error`.
- `provider.complete` already streams through `onStream`. Because the answer is JSON, the server takes the lines' text out of the partial JSON as it grows.
- Stop uses the same run-and-abort pattern as Ask.
- The clock reuses Ask's `duration()`.
- Models that can't stream answer in one piece, so you'd see the dots and clock and then the whole reply.

## 3. Decisions (all approved as recommended)

1. **Stream his words as they're written?** *Recommended: yes.* The sources and Improvised chips appear when he's done. The other option is dots and a clock only, with the whole answer at once (less work, but it feels slower).
2. **Add a Stop button while he answers?** *Recommended: yes.* It becomes "Try again" or "Edit what you said". The other option is no stop, so you wait out the 2-minute limit.
3. **One card per reply, with a small chip per line?** *Recommended: yes.* The other option keeps one block per line, as today, but tidier.
4. **"Add to Yagon's entry" only on hover or tap, or always shown?** *Recommended: on hover, focus or tap.* It keeps the conversation readable, and the source chips stay visible all the time.

## 4. As built (2026-12-12)

- **Server:** `POST /api/characters/say/stream` (events `run`, `text` with the lines so far at most
  every 80 ms, `done` or `error`) and `POST /api/characters/runs/:run/stop`, both open to readers.
  `CharacterTalk.say` takes `signal` and `onText`; `writtenLines()` reads the lines' `text` out of
  JSON that is still being written (the quotes' own `text` is skipped), and anything in an
  unclosed bracket is held back so a citation is never seen while it is written. Lines saved from
  now on carry `at` (when said).
- **Page:** `Talk.tsx` groups a run of the character's lines into one card (`turnsOf`), shows
  `Waiting` (dots, the clock, "Still thinking" past 20 s, the words once they come) and a failure
  card with Try again and Edit what you said. A stopped or failed answer saves nothing. Leaving
  for another conversation stops reading the answer; the server still saves it.
- **Picture:** the first image linked in the character's entry, else their initial.
- **Left out:** the brief "Checking against the entries…" between the last word and the chips;
  the chips appear as soon as the checked lines arrive.
