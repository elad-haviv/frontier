# Stage 75: a spark on Home

Asked by Elad on 2026-12-15: "When I open the app, the first thing I want to see is something that
would stimulate my imagination, not just where I left off." He picked the idea of one rotating
"Spark" card at the top of Home.

Approved by Elad on 2026-12-15 with all four recommendations, and "let me toggle them in the
settings": each decision's other way is a switch in Settings › Keep going › Spark. He also asked
for a random picture from Media on Home that opens full size (section 7).

Mockup: https://claude.ai/artifact/SuLkFjT95vUa34rRd48CPL (desktop and phone, today and proposed,
every kind of spark). Shots in stage-75-shots/.

## 1. What's wrong today

- Home opens on chores. The first card is "Pick up where you left off", then "What to work on
  next" with "Needs love 22": a to-do list of stubs. Useful, but it asks for work and offers no idea.
- The one card that asks a question ("A question to answer", AI) is third in the left column,
  below the fold on most screens, needs a click, and is always about a thin entry.
- The phone shows "Welcome back" and then the work queue. Nothing in the first screen invites you
  to make something up.

## 2. Proposed design

A **Spark** card goes at the top of Home, full width, right under "Welcome back". It shows one
prompt drawn from your own world. A new one is picked each time Frontier opens (not on every
return to Home in the same visit, so it doesn't jump around).

Each spark has: a picture on the left (a map crop, a Media picture, or a small drawing), a kind
label, the prompt in large serif type, one line saying where it came from (with links), a primary
button that starts the work, and **Another spark** (shortcut **S** on Home). A **⋯** menu has
"No more sparks of this kind", "Not this one again" and "Spark settings…".

The kinds:

| Kind | What it shows | Primary button opens |
| --- | --- | --- |
| **What if** | Two entries that share no link and no Tree tie, with a question built from their types: "What does the Tide Covenant owe the Ashen Order?" (faction + faction), "Has Tamsin Reed ever been to Mirefen?" (person + place), "What would Maren Holt do with the Starglass Compass?" (person + thing) | **Start writing**: the editor of the thinner of the two, with the question in a box above the text (not saved into the entry) and a link to the other |
| **Unexplored corner** | A map crop of a land area with no marker, label, zone or path, ringed: "Nothing is named on the south-east coast of the Saltreach. What's there?" | **Explore it**: the map, flown there, in editing with the Marker tool |
| **A word from** (AI) | A short note in a character's voice, from their entry: "The Lower Town is too quiet tonight…" Marked AI and "not canon until you write it in" | **Answer her/him**: Talk with that character, with the note as the first line |
| **Loose thread: a name** | A name linked or mentioned in several entries with no page (the Wanted list) | **Write it**: New entry with the name and likely folder filled in |
| **Loose thread: what came next** | The last event of a chronicle lane, with nothing after it | **Add what came next**: the chronicle with that event picked and a new one placed after it |
| **On this day** | An entry you wrote on this date a month, six months or a year ago, with its picture (or a picture from Media used in it) and its first line | **Continue it**: the editor |

Kinds are mixed so the same kind doesn't come twice in a row, and a spark you skipped with
"Not this one again" never returns. Kinds with nothing to show (no maps, no chronicles, no AI
model) are left out.

**Pick up where you left off** stays, as a slim one-line strip under the spark: "Continue editing
Tamsin Reed" and "Last read: Queen Isolde Varre". "Last here …, in …" under the greeting goes,
since the strip says the same. Everything below (work queue, dice, pins, recents, week, folders)
is unchanged. The old "A question to answer" card stays where it is.

**Settings › Home › Spark**: "Show a spark when Frontier opens" and a switch per kind.

## 3. Phone vs desktop

- **Desktop**: picture left (about a third), text right. The card is about 15rem tall.
- **Phone**: picture on top (about 10rem), then the text, then the two buttons side by side
  ("Another" is short). The ⋯ sits on the picture's corner. The Pick up strip shows short names and
  scrolls sideways. The spark and the strip fill the first screen; the work queue starts below.

## 4. Empty states

- **New world** (fewer than 5 entries): a "first spark" with a starting question ("Every world has
  a place people want to leave. Where is it?") and **Write it**. The existing "Write your first
  entry" card for a world with no entries stays as it is.
- **Offline**: the last spark is kept on the device and shown again; Another spark says it needs a
  connection.
- **Reader** (no write rights): the buttons read instead (Open, Show on map, Read the chronicle);
  "A word from" and the What-if editor box are left out.
- **Spark turned off** in Settings: Home is today's Home with the slim Pick up strip.

## 5. Keyboard

- **S** on Home: another spark (not while typing). Shown on the button on desktop.
- The card is a labelled region; a new spark is announced politely to screen readers.
- Tab order: the links in the source line, the primary button, Another spark, ⋯. Esc closes the
  menu.

## 6. Decisions (recommendation first)

1. **What "Start writing" does for a What if.**
   **Recommended: open the thinner entry in the editor with the question in a box above the
   text** (shown in the mockup under "After"). Nothing new is made, and the box isn't saved.
   Other options: make a new entry from the question, or add it as a private note on the entry.
2. **How What if questions are written.**
   **Recommended: fixed question patterns per pair of types**, about 30 of them, free and instant,
   with no AI key needed. Other option: AI writes each question (livelier, costs a little and
   needs a key; could come later as a switch).
3. **When "A word from" is made.**
   **Recommended: once a day, on opening, when an AI model is set**, using the character-chat
   model, and kept for the day (about a cent or less). Other option: only after a click
   ("Hear from a character"), as "A question to answer" does today, so nothing is paid for
   without asking.
4. **What "On this day" means.**
   Chronicles count in years, with no months or days, so "today's date in the world" doesn't
   exist. **Recommended: your own writing from this date** (a month, six months or a year ago), with
   its picture, as Home's "On this day" list already finds. Other option: drop the date and show a
   random chronicle event with a picture ("From the chronicle").

## 7. Added while building

- **A picture** (Elad, 2026-12-15: "a random image from the gallery … with clicking it to maximize
  in a lightbox, just for inspiration"): a card at the top of Home's right column with one picture
  from the Media library, picked at random once a visit, a ⤨ button for another, and a click opens
  it in the lightbox. Hidden when Media has no pictures.
- **Settings › Keep going › Spark**: "Show a spark when Frontier opens", a switch for each kind, and
  the four decisions as choices (defaults as approved): Start writing (question box / new entry /
  private note), What if questions (patterns / AI), a character's note (daily / when asked), On
  this day (your writing / a chronicle event).
- **Unexplored corner** is found on a 5 × 4 grid of each flat map: a cell with no marker, label,
  path point or zone, with something on three of its four sides, so it lies between known places.
  Capital map labels ("THE GREYSPINE") are written as names in the prompt.
- **What came next** is the chronicle span that ends last, when nothing starts after it. Spans that
  go on ("open") are left out. "Add what came next" opens Add an event in its group, starting
  where it ends.
- **A word from**: a character's note opens Talk with that character, with the note shown above
  the conversation (`?said=`). It isn't written into the conversation.
- The editor's spark box comes from `?spark=<question>&see=<paths>` and is never saved.
- Skipped sparks ("Not this one again") and the last 30 shown are kept on the device and sent as
  `not`; the spark shown is kept in session storage, so coming back to Home in the same visit shows
  the same one.
