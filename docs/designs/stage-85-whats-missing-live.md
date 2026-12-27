# Stage 85: What's missing, live

Asked by Elad on 2026-12-27. Approved the same day, with every
recommendation.
Mockup: https://claude.ai/artifact/4p2VRkjXuSUb1cDayVAqgW (playable; phone and desktop together).

## What's wrong today

1. One sentence, "Reading this entry and its neighbours…", stays for the whole wait. It does not say
   how many entries, which ones, or whether anything is happening.
2. The open questions run together in one paragraph, and are gone when the page is left.
3. "Great Library of Amarah" was proposed although "The Great Library of Amarah" exists. The check
   compared names letter for letter, so a leading "The" got past it. Fixed with this stage.

## The design

**While it works.** A bar in four steps, one line that changes, a short list, the time and Stop.

| Step | The line says | Where it comes from |
| --- | --- | --- |
| 1 Reading | "Reading Frostglent and 6 linked entries" | the server's own list (at most 8 linked entries; "8 of its 14" when there are more) |
| 2 Thinking | "Thinking about Melidon Flemm", "Connecting Melidon Flemm and Vyrinea Feim" | the entries' names found in the model's thinking as it streams |
| 3 Entries | "Frostglent Pass has no entry yet", "… exists already, left out" | each name as the model writes it, checked against the library |
| 4 Questions | "1 question so far, 2 at most" | the questions as the model writes them |

- The line changes on what happens, at most every 2.5 seconds so it can be read.
- Some models do not show their thinking. Then step 2 turns through what the model was asked to do:
  pondering, looking for names with no entry, connecting the dots, looking for what is left open.
  These lines name no entry, because the app cannot know which.
- All entries go to the AI in one request, so there is a true count of what is read but no
  "3 of 7 read, 4 left". See decision A.
- A stopped or failed run looks as it does today. A provider that cannot stream goes from step 1 to
  the answer with the step 2 lines between.
- Reduced motion: the bar stands still and lines change without sliding. Screen readers hear the
  four steps and the end, not every line.

**Open questions** are a list, one a row, each with **Save as a note**. It adds a private note to
the entry (stage 43), titled "Open question", with the question as its text. The button becomes
"Saved in your notes" with Undo. An answer can go under it as a follow-up. A question already in
the notes shows as saved.

**Phone and desktop** use the same card. Buttons are 40 px or taller on the phone.
**Keyboard:** Stop and Save as a note are ordinary buttons in tab order; no new shortcuts.

## Decisions

- **A. Counting.** Recommended: one request, with the true total and the entry now being thought
  about. The other way is one request per entry, which gives "4 of 7 read, 3 left" but is slower,
  costs more, and sees links between entries less well.
- **B. Saving a question.** Recommended: one private note per question. The other way is one
  "Open questions" note that grows.
- **C. Where.** Recommended: this card and its "Draft this entry" wait now; other AI waits later.

## As built

- Server: `ai/working.ts` listens to the streamed answer. `POST /keep-going/whats-missing/stream`
  and `POST /lore/draft/stream` send `work` events (`AiWorkEvent` in the schema), then `done` or
  `error`. The addresses without `/stream` still answer in one piece, for Ask's draft and for an app
  still open on the old version.
- When a failed call is sent again, the card starts afresh.
- Web: `components/entry/aiWork.ts` makes the words, `AiWork.tsx` the card, `OpenQuestions.tsx` the
  list. The line with the count stays 3 seconds even when the model starts thinking at once.
- A draft's four steps are Reading, Thinking, Writing ("paragraph 2") and Checking.
- Undo beside a saved question goes away once a follow-up is written under the note, so it cannot
  take an answer with it.
