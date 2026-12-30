# Stage 90: Workshop, brainstorm boards filled from AI chats

Asked for on 30 December 2026 and approved the same day, "as in the mockup".

## 1. What was asked

The owner brainstorms about the world in Claude or ChatGPT through the connector (stage 62). The
talk stays in the chat. Frontier should remember what came of it on a creative board that can be
looked at, reopened with a chat and worked on. Some things chosen there go into entries; the rest
is only kept on the board.

One limit shapes the design: Frontier never sees the conversation, only what the chat's tools
write. So cards are saved while the talk goes on, not at its end.

## 2. The design

- **Workshop** is a place of its own in the side bar, above Studio, for writers only.
- A **board** has a name, a question, the entries "on the table", named groups, cards and a log of
  sessions.
- A **card** is one thought: an idea, a question, a decision or a picture. It says whose it is (You,
  or the app that suggested it) and where it stands: on the board, Chosen, Waiting to publish, In the
  world, or Set aside with a reason.
- **Views.** Board (a free canvas: cards and groups are dragged), List, and Sessions (a summary of
  each chat, where it stopped, its cards, and a link to the chat if the person adds one). A phone
  has Cards, by group, and Sessions; a card opens as a bottom sheet.
- **Continue in chat** offers four ways to go on (pick up where we stopped, ask me questions, what
  if, argue against it), a first message that can be changed, and opens Claude or ChatGPT with it.
  The message holds only the board's name and the start of the selected cards.
- **Put in the world** adds a card's words to an entry, or makes a new one, as an unpublished change.
  "Let the chat write it" opens a chat to do it in the entry's own voice.
- **Keys:** N new card, Enter open, Shift+Enter or Shift+click select, C choose, X set aside.

## 3. Decisions

1. A free canvas with groups, not fixed columns.
2. Cards and a short summary are kept, not the whole conversation.
3. An item of its own in the side bar, apart from Studio.
4. Old session logs in the appendices become boards by a chat, after the build.

## 4. Rules

- A board is not lore. It is not in the library, its history, search, the Graph, Ask, character
  chats or exports, and readers never see it.
- An app may add cards, change them and set them aside. It cannot delete a card, a group or a board,
  or move what the person arranged; the server refuses. That it marks a card chosen, or changes an
  entry, only when told to is asked of it in the guide and cannot be enforced.
- The person's words stay in their own words and language. What enters an entry is written in the
  entry's.

## 5. As built (90a)

- `packages/schema/src/boards.ts`; server `workshop/store.ts` (one file per board in
  `state/boards/`), `routes/boards.ts`; connector `mcp/boardTools.ts` and `boardArgs.ts`; web
  `pages/Workshop.tsx`, `pages/BoardPage.tsx`, `components/workshop/`.
- Tools: `list_boards`, `open_board`, `create_board`, `edit_board`, `add_cards`, `edit_cards`,
  `end_session`, and `from_card` on `create_entry` and `edit_entry`. The connection needs read and
  write access.
- **Where a card stands is worked out**, not stored. Put in an entry, it keeps the entry's last
  version. While that person has an unpublished change to the entry it waits; when the entry has a
  newer version it is in the world, for good; when the change was discarded it is only chosen. It
  follows the entry's version, not the words: if the text is taken out of the change before
  publishing, the card still says In the world.
- **A session** is one app with one person until three hours pass without a change, or until
  `end_session`. Two chats with the same app on one board at once share a session.
  `end_session` takes a `date` for recording an old chat.
- The status stream carries a count that rises when any board changes; open boards read again.
- When a group grows over what lies under it, the server moves that down.
- "+ Card" is in the board's top line and "Hide set aside" in its ⋯ menu, not over the canvas as in
  the mockup, where messages covered them.

## 6. Later

- 90b: lines between cards, "On boards" on an entry, a board into a Studio work.
- 90c: the board inside the chat itself, if apps show it for custom connectors. To be tried first.
