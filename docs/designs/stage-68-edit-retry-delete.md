# Stage 68: Edit, try again and delete in character chat

Approved by Elad on 2026-12-12, with versions kept on Try again (decision 3, the second option). The other decisions went with the recommendation.

## What's wrong today
Once something is said in a character chat, it stays. A typo in your question, a reply you don't like, or a reply that went off track can only be fixed by starting a new conversation, which loses everything before it.

## The design (revised 2026-12-12: icons on hover, long-press menu)
Nothing shows on a message until you reach for it.
- **Desktop:** hovering one of your messages (or tabbing to it) shows a small icon bar beside it with **Copy** and **Edit**. Hovering one of Yagon's replies shows a small column of icons beside the card with **Copy**, **↻ Try again** (only on the last reply) and **Delete**. Each icon has a tooltip. The per-line "Add to Yagon's entry" stays as it is today, shown on hover over a line.
- **Phone:** press and hold a message to open a menu beside it. The message lifts slightly and the rest of the screen dims. On your message the menu has Copy and Edit. On a reply it has Copy, Try again (on the last reply), "Add a line to Yagon's entry…", and Delete reply in red below a divider. Tapping outside closes it.
- **Edit:** the bubble turns into a box in place, with Cancel and Save and ask again. Enter saves and Esc cancels. While you edit, what comes after is dimmed, with a note that it will be replaced. Saving marks your message "edited", drops what came after, and has the character answer again with the usual dots, clock and streaming.
- **Try again:** asks again from the same history. The answer shown before is kept: a ‹ n / m › row under the card flips between the answers, and the one shown is the one the character remembers. Deleting a reply that has other answers shows the nearest one in its place.
- **Delete:** takes that reply out of the conversation and out of what the character remembers.
- **Undo:** Edit, Try again and Delete each show a dark note above the message box for about 8 seconds, with Undo.
- Lines already added to an entry stay in the entry. Deleting or replacing a reply never touches entries.

## Empty states and edge cases
- If a retry or an edited ask fails, you get the existing error card with Try again and Edit what you said. The old reply comes back through Undo.
- Deleting every reply leaves your messages in place, so the conversation stays and you can carry on.
- A reader (not a writer) can do all of this in their own conversations. Conversations belong to each person.

## Keyboard
Tab reaches Edit, Try again and Delete. In the edit box, Enter saves, Shift+Enter starts a new line, and Esc cancels.

## Decisions (recommended first)
1. **Editing a message:** replace what came after it and ask again *(recommended, so the conversation stays consistent)*, or only change the words and keep the later replies.
2. **Try again:** only on the last reply *(recommended, because retrying an earlier one would leave later replies answering something that's gone)*, or on any reply.
3. **The old reply after Try again:** replaced, with Undo *(recommended, simple)*, or kept as versions you can flip between with ‹ 1/2 ›.
4. **Delete:** whole replies *(recommended)*, or single lines inside a reply as well.

## As built
- Server: `POST /api/characters/say` (and `/say/stream`) take `from`, the index of an author's line, to say something in its place (an edit). With `again: true` they ask the same words again and keep the answer shown before in that line's `others`, with `shown` giving where the shown one sits. `PUT /api/characters/talks/:id` saves a conversation's lines as left, which covers delete, flipping versions and Undo.
- Web: `showVersion()` and `withoutReply()` in Talk.tsx. The hover icons sit in `.talk-hover-tools`, shown under `@media (hover: hover)` or on focus. On touch screens a 450 ms press opens `.talk-menu`. "Add to entry" still works by tapping a line, as before.
