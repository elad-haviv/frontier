# Stage 80: Question me

Asked by Elad on 2026-12-26: "I need a feature where I get questioned by an AI with a rising degree
of difficulty to understand where I lost track of the lore: forgot stuff or let AI write too much
without sufficient oversight. This is in order to eventually make the world more in tune with how I
want it to be, so it can give me advice on what to reread, review or even rewrite based on my
answers."

Approved by Elad on 2026-12-26, as shown, with every recommended decision.

He also asked that thirteen experts be consulted before any mockup. Section 2 says who they were and
what each one changed.

Mockup: https://claude.ai/artifact/Jy4Mi8ctyaoFf8CruK955r (desktop and phone, a full session of
eight questions you can click through, with quotes from the real Avalymia entries).

## 1. What's wrong today

- Frontier can answer your questions (Ask) and check a text you wrote (Check a text). Nothing asks
  you anything. So nothing shows what is in your head and what is only on the page.
- Rereading doesn't show it either. Polished text feels familiar whether you wrote it or nodded at
  it.
- Avalymia has about 360 entries. Nearly all came in one import on 21 Nov, so History can't say who
  wrote them. The evidence that exists is thin and scattered: versions marked "via Claude", and
  about 25 AI session logs in the Appendices that list the files each session made or changed.
- Real drift is already there. Yagon says he "neither delights in nor actively seeks suffering".
  Demonic Society, listed as New in an AI session log, says "an Archdemon of Grief might subtly
  prolong a war to harvest a "vintage" of pure, refined sorrow".

## 2. Who was asked, and what changed

The first idea was a quiz: ten questions, five levels, the AI marks you, a map of your score per
subject. All thirteen attacked it, for the same reason: it puts the author on trial with the lore as
the answer key, when the lore is the suspect.

| Expert | What they changed |
| --- | --- |
| Novelist | What hurts fiction is what a scene leans on and you don't own. Every question lets you overrule the page. |
| Director | One thread, going deeper. Scenes are asked and never marked: show what the answer honours, breaks and adds. |
| Worldbuilder | Ask about what holds the world up, and what AI sessions made, first. Answer before you read. |
| Memory researcher | Say how sure you are before the entry shows. Never "correct" or "wrong". Ten answers support claims about ten lines. |
| Continuity editor | "Is this yours?" is separate from "did you remember it?". Add decide, keep open, cut. Decisions first in the notes. |
| Quiz designer | Your tap is the record. The AI's reading is a hint. |
| Detective | Questions carry no facts. Two lines are put side by side with equal weight. Where a line came from shows only after you rule. |
| Sommelier | Judge the words before the label. A blind "is this yours?" round is the best test of drift (kept for a second step). |
| Talmud scholar | Two sources can both hold. "Let it stand" is a real outcome. A study partner objects ("If so…") and then yields. Rejected lines stay on record so they don't come back. |
| Tax auditor | Mark lines, not entries, and tie each mark to a version. Trace each soft spot to the AI session it came through. Show how much was examined. |
| Pub quizmaster | You asked for a climb, so name the rungs. Write fifteen questions and keep eight. Open the next session with your last ruling. |
| App designer | A third tab in Ask and an item in the entry menu. "Open on purpose" belongs in the entry, so every AI respects it. |
| UX/UI expert | No green, no red, no ticks. The sureness buttons send the answer. Four taps and two quiet ones. |

Where they disagreed is where the decisions in section 8 come from.

## 3. The design

**Ask the lore** gets a third tab, **Question me**. An entry's ⋯ menu gets **Question me on this**.

### Starting

- **About**: What I'm working on (your pins and the entries around them, the default), a folder, one
  entry, or Where it's riskiest.
- **Length**: 5, 8 (default) or 12 questions.
- Frontier reads the entries (14 in the mockup), finds places where they pull against each other,
  writes about fifteen questions and keeps the best eight. This is one larger AI call.

### The climb

Harder never means more obscure. It means further from the page. The rung is named in small print
above each question.

1. **From the page.** Something an entry states outright, and that a story would lean on.
2. **Why.** The reason behind it, in your own words.
3. **In a scene.** Use the rule: what happens, what does someone see, what would he do?
4. **Two entries.** Two of your own lines that pull against each other. You say how it is.
5. **Your call.** No page can answer: what follows, what you intend, what stays a mystery.

It steps up after a firm answer, and stays on the rung after a soft one. Small facts (the name of a
room, how many sit on a council) are never asked from memory.

### One question

1. You answer in a sentence or two, typed or dictated. **Guessing**, **Fairly sure** or **Certain**
   sends it. Or: **I don't know**, **I never decided this**.
2. Only then the entry's line appears beside your answer, quoted word for word, with one line of
   **AI reading, may be wrong**: "Matches on where. The reason differs."
3. You tap what is true: **I had it**, **Forgot it**, **Not mine yet**, **Mine is right**. Two quiet
   ones: **Open on purpose**, **Bad question**. Your tap is the record, not the AI's reading.
4. After the tap, where the line came from is shown as a dated fact: "Listed as New in an AI session
   log, 11 Apr. Reworked through Claude, 13 Dec." Never before, so it can't colour your answer.

When two entries disagree, both lines are shown side by side and the taps become: **Yagon is
right**, **Demonic Society is right**, **Both hold**, **Decide later**. The AI never picks a side.
Your ruling is kept in your own words.

Once or twice a session the reading may push back with a line from another entry: "If so: Yagon's
entry says he pulls grieving souls into his realm "to shelter them from harsher fates". Free to go
where?"

### The notes at the end

No score. One sentence on where the footing gave ("Firm up to From the page. The footing gave at
Why."), then:

- **Said today**: your rulings and additions, in your words, each with Undo.
- **One door**, when two soft spots came from the same AI session: it names the session and the
  other entries it made, with **Question me on those next**.
- **Decide**, **Rewrite**, **Review**, **Reread**, in that order, a few items each. Every item shows
  your words beside the entry's, and has one button.
- **Open on purpose**: mysteries you chose to keep shut.
- A closing line that says how little was examined: "These notes rest on 8 answers."

What the buttons do:

- **Reread** opens the entry at the passage. The line is asked again, reworded, in a later session.
- **Review** opens the passage with where it came from, and three exits: Keep it, it's mine now ·
  Rewrite · Cut.
- **Rewrite** drafts the change from your own words as an unsaved change, and lists the entries
  that link to the old line.
- **Decide** shows the lines that bear on it and a box for your ruling.

### What is kept

- A mark per line asked (yours, forgot, not yours yet, to decide), private to you, tied to the
  version the line had. If anyone but you changes the line later, the mark lapses.
- Your rulings, with the lines they overruled. Frontier's AI is given them, so a rejected idea
  doesn't come back in a later draft.
- What is open on purpose. It is never asked again, and Ask, Check a text and Spark leave it shut.
- The entry page shows you one quiet line: "1 yours · 1 not yours yet · asked 26 Dec".
- The next session opens by asking one of your rulings back.

## 4. Phone and desktop

- **Desktop**: one column, 720px. Your answer and the entry's line sit side by side.
- **Phone**: the question fills the screen. The sureness buttons, then the taps, then Next sit in a
  bar at the bottom, under the thumb. Your answer and the entry's line stack.

## 5. Other states

- **Preparing**: progress with Stop. Frontier has to stay open, as with Check a text.
- **Enough for today**: always there. The notes are made from what you answered.
- **Stopped halfway**: the tab shows "3 of 8 answered · Continue". A half-typed answer is kept.
- **The reading is late or fails**: the quote and the taps don't wait for it. "No reading this
  time. Your tap is the record."
- **No model chosen**, **offline**: as in Check a text.
- **Too little to ask about** (a subject of one or two short entries): it says so and offers a
  wider subject.

## 6. Keyboard

- Ctrl/⌘+Enter moves from the answer to the sureness buttons. 1, 2, 3 send.
- After the reveal, 1 to 4 choose a tap, Enter goes to the next question. Esc leaves a box.
- Focus moves to the two quotes on the reveal, and to Next after a tap. The reading is announced
  politely when it arrives.

## 7. How it stays honest

- The entry's line is shown only if it is found word for word in the entry, as in Check a text.
- Questions are screened before you see them: one question each, no phrase lifted from the entry,
  nothing that gives away a later answer.
- Not every question comes from a suspect entry. Some are drawn from the rest, so that being asked
  never means "this one is wrong".
- "AI wrote this" is never claimed. Only dated facts are shown: a session log lists the file, a
  version says "via Claude", or the origin is unknown because of the import.
- Nothing in the library changes until you publish it. The AI never resolves a contradiction, fills
  a mystery, or adds lore of its own to a draft.
- The notes speak about the lines asked, not about the world. The tab shows how much has been
  examined: "8 lines asked in 6 of about 360 entries".

## 8. Decisions

1. **When do you see what the entry says?** *Recommended: after each answer.* It is the moment the
   session is for, and your judgement is freshest. The other way, all at the end, keeps later
   questions cleaner but makes eight answers in the dark. The questions are ordered so a reveal
   doesn't give away a later answer.
2. **Does the AI read each answer as it comes?** *Recommended: yes.* That is what lets it push back
   ("If so…") and what makes this questioning and not a form. It costs one small AI call per typed
   answer, and never makes you wait. The other way: you tap against the quote alone, and one call
   reads everything at the end.
3. **Is the climb shown?** *Recommended: the rung's name in small print, and one sentence in the
   notes on where the footing gave.* You asked for rising difficulty, so it should be felt. No score
   and no "level 3 of 5": several experts warned that a graded author stops answering honestly.
4. **Where does "open on purpose" live?** *Recommended: in the entry itself, hidden from readers.*
   Then Claude and the other AI apps see it too and leave the mystery shut. The other way, private
   to you like the other marks, is simpler but only Frontier's own AI would know.

As in stage 75, each of 1 to 3 can also be a switch in Settings › AI.

## 9. Version one, and later

Version one is everything above.

Later:

- A blind round, "Is this yours?": unlabelled passages, some yours, some from AI sessions. The
  sommelier's idea, and the sharpest test of drift. It needs more passages known to be yours than
  the import left.
- A scene you write out in full, run through Check a text.
- Marks on the Graph and a filter in the Library.
- Asking a forgotten line again after a week, as a Spark on Home.

## 10. Building it

- Server: `ai/questioning.ts` (choosing entries by links and origin, preparing and screening
  questions, reading an answer), sharing the lookup and the quote check with `lore.ts` and
  `loreCheck.ts`; origin from the "via Claude" versions and the session logs' file lists;
  `routes/questioning.ts`; a private store beside `checks/`.
- Web: the tab, the session page at `/ask/question/:id`, the notes, the item in the entry's ⋯ menu,
  the quiet line on the entry page, opening an entry at a passage.
- Not checked yet in the code: opening an entry at a passage, and a field in an entry that readers
  don't see (for decision 4).
- Tests: false quotes dropped, a reveal never shown before an answer, marks lapse when a line
  changes, a person sees only their own sessions; browser tests on phone and desktop.
- Before it ships: a trial session on a real model, to see how good the questions are. Check a text
  never had this trial.

## 11. As built

Everything in section 3 is built, with the four recommended decisions. The first three are also
switches in Settings › AI › Question me. What differs from the proposal, or was settled while
building:

- **Two lines of one entry.** The rung is still called "Two entries", but two lines that pull
  against each other inside one entry are asked about too. The taps then read "The first line is
  right" and "The second line is right". The trial below is why: the model found such a pair and
  the first screening threw it away.
- **Open on purpose** is the property `open-on-purpose` in the entry, a list of the questions kept
  open. The entry's page never shows it as a property. Writers see it in the quiet line under the
  title, and readers do not. It is in the file, so an export and the AI apps carry it. Ask, Check a
  text, Spark and Keep going are told to leave it shut. A question that rests on no line writes it
  into the entry the question is about.
- **A mark lapses** when its line is no longer in the entry word for word, whoever changed it. The
  proposal said "anyone but you". The exception: a line you rewrote from the notes, or a ruling you
  wrote in, is marked yours in its new words once you publish.
- **Rulings** are given to Ask, Check a text and Question me. Writing help and Draft an entry do not
  get them yet.
- **Readings at the end** (the other side of decision 2) are made one answer at a time when the
  session ends, not in one call.
- **Where it's riskiest** reads the library's history once, and that reading does not follow an
  entry through a rename. The origin shown after a tap does.
- **A ruling with no line** (from Your call) cannot be written into an entry from the notes. It is
  kept, asked back, and given to the AI.
- **Deleting a session** removes its questions and notes. Your marks and rulings stay.
- **The quiet line** on an entry's page is remembered on the device, so the text below does not
  jump when the server answers.
- Limits: 14 entries read for a session, 60,000 characters in all, a quoted line of 400 characters
  at most, two "If so" questions a session.
- Code: `ai/questioning.ts` (choosing, preparing, screening, reading), `ai/questionNotes.ts` (what
  is shown, what a tap records, the notes), `ai/questions.ts` (what is kept), `ai/origin.ts`,
  `ai/openOnPurpose.ts`, `routes/questioning.ts`; on the web `pages/QuestionMe.tsx`,
  `pages/Questioning.tsx`, `components/questioning/`, `pages/settings/QuestionMe.tsx`.
- Left for later: the list in section 9.

## 12. Tried on a real model

Both prompts were run once on a real model (Claude Sonnet 4.5, through OpenRouter) before the PR,
on an invented world of six entries with three contradictions planted in it. None of Elad's lore was
sent. Five calls, about seven cents.

- **Preparing.** 15 questions came back, 13 held up after screening. All three planted
  contradictions were found, one of them as a scene: "Fog has settled over Corrow in deep winter,
  and the grain boats are three days overdue: what happens?" Every quoted line was word for word.
- **What it showed, and what changed:**
  1. The pair inside one entry was dropped. Now it is asked (above).
  2. One question recited a sentence of the entry while resting on another line. Now a question
     that repeats seven words in a row of any entry is dropped, and a name ("the Lantern College in
     Varn") no longer counts as a lifted phrase.
  3. Reading an answer, the model used "If so" to point at a contradiction between two entries
     that had nothing to do with the answer. Now a push must name the answer's own words it sits
     uneasily with, and is dropped when those words are not in the answer. Run again, the model
     left the push empty there, and kept it where the answer really did go against another entry.
  4. The reading spoke of another entry in place of the line asked. The prompt now keeps the
     reading to the answer and its line.
- **Still unknown:** how it does on a library of hundreds of entries, with other models, and in a
  language other than English. One weak question in fifteen got through ("What became of the last
  Harbour Prince?", against a line that does not say). **Bad question** is there for those.
