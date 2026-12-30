# Stage 91: tasks on Workshop boards, and cards by kind

Asked for on 30 December 2026. The owner asked for the mockup and this document to be made, and the
build to go on without waiting for a review of them; the merge waits for a yes.

## 1. What was asked

A list of tasks the owner can say in a chat, that the chat always remembers and marks on the board:
what is done, what is not done yet, what was talked about, and what is being worked on now. "Let's
go through these one by one" should work, and so should going on in another chat.

Added in the same breath: filtering and sorting a board's cards by their kind.

## 2. What is wrong today

A board (stage 90) keeps thoughts, not things to do. The only thread between chats is one line,
"where you stopped". When there are six things to go over, the chat holds the list, and it is gone
with the chat.

A board with eighty cards also has no way to see only its questions, or only what is chosen.

## 3. The design

- A **task** belongs to a board. It is one line in the person's words, a state, and a note: where
  it stands, or what came of it.
- **States:** To do, Working on now, Talked about (still open), Done, and Dropped. One task on a
  board is worked on at a time: starting another turns the first into Talked about.
- **On a board, desktop:** a pane beside the canvas and the list, opened and closed with the Tasks
  button (T), which shows how many are open. An open card takes its place. A check box marks a task
  done, "Work on it" starts it, and a ⋯ menu has the rest.
- **On a board, phone:** a Tasks tab.
- **On the shelf:** Open tasks, from every board, above the boards.
- **Go one by one** opens a chat that goes through the open tasks.
- **Empty:** the pane says that what is said in a chat is kept there.

**Cards by kind.** A row above the cards has a button for each kind there is, with its count.
Pressing one leaves only that kind, pressing more adds them. Beside them, a choice of state. In the
list, an order: as on the board, by kind, by state, or newest first. The canvas is arranged by hand,
so it is filtered and never sorted.

## 4. In the chat

- `list_tasks` gives the open tasks of every board, or of one. The connector's short instructions
  tell a new chat to call it when the person speaks of tasks, of what is left, or of going on.
- `add_tasks` and `update_tasks` write them. Each answers with what is being worked on and what is
  next, so the chat can go on without reading the board again.
- `open_board`, `list_boards` and `end_session` tell of open tasks too.

Frontier never sees the conversation and cannot make a chat look. A chat that has the connector
knows the tasks once it reads them, which it is told to do; the "Go one by one" and "Continue in
chat" messages ask for it outright.

## 5. Decisions

1. Tasks stand in a pane of their own, not among the cards: a card is a thought to choose or set
   aside, a task is finished.
2. Every task is on a board. The shelf gathers them, so there is no second place for loose ones.
3. The chat marks a task done by itself when it is finished, and says so. It never deletes one: a
   task the person gives up is Dropped, and only the person deletes, in Frontier.
4. One task is worked on at a time.

## 6. As built

- `packages/schema/src/boards.ts` (`BoardTask`; a board kept before has none), server
  `workshop/store.ts` and `routes/boards.ts` (`/boards/:id/tasks`), connector `mcp/boardTools.ts`
  (`list_tasks`, `add_tasks`, `update_tasks`), web `components/workshop/TasksPane.tsx`,
  `FilterRow.tsx` and `sorting.ts`.
- An app may add and mark tasks and change their words. It cannot delete one or change their order.
- "Work on it now" is in a task's ⋯ menu, not a button on each row as in the mockup: with Hebrew
  words and the pane's width there was no room for both.
- Until this device has chosen, the pane is open on a board that has tasks and closed on one with
  none.
- While the canvas is filtered, groups with nothing to show are hidden, and if every match lies out
  of sight the first is scrolled to. A new card the filter would hide ends the filter.
- The filter lasts for the visit to the board; it is not kept.
