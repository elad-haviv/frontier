# Stage 88: Review changes one by one

Asked by Elad on 2026-12-29. He approved "Build it as shown" with every recommended decision the same day.

## What is wrong today

- The page of unsaved changes compares line by line. A paragraph is one line, so one changed word
  shows the whole paragraph twice.
- A single change can only be edited or discarded. Publishing goes through "Review N changes" at the
  bottom, for everything ticked.
- On a phone the file's full path is the heading, and it breaks in the middle of words.

## Design

- **A switch at the top**, "Only the changes | Whole lines", for every change on the page.
- **Only the changes:** the text as prose, removed words struck through on red, added words on
  green, the rest plain. Unchanged paragraphs are left out; the section's heading says where you are.
  When only a word or two is unchanged between two changes, they are shown as one change.
- **Whole lines:** today's view, unchanged.
- **Links on each change: Review, Approve, Discard.** Review is the new name of Keep editing and still
  opens the editor. Maps and chronicles keep "Open the map" and "Open the chronicle". Approve is on
  every draft and rename; Discard stays as it is.
- **Approve** publishes that change alone, with an automatic history line ("Edit Beauty of Winter").
  New pictures in the entry go with it. The other changes stay. If someone else changed the entry too,
  or it has to go out with another change, nothing is published and the page says why.
- **Heading:** the entry's name, with its folder small below.

Phone: the switch takes the full width and links are 44px tall. Desktop: the same list, wider.
Empty: the switch goes away with the last change. Keyboard: arrows move the switch, Tab reaches the
links.

## Decisions

1. Which view opens first? Recommended: Only the changes. The device remembers the last choice.
2. Does Approve ask first? Recommended: no, except when the change deletes an entry.
3. Words on this page: "unpublished" and "Publish", as in the editor since today? Recommended: yes.
4. Entry name as the heading, folder below? Recommended: yes.

## As built

- A change that was written on after the list was read (by an AI app, or on another device) is not
  approved unseen: the list is read again and the person is asked to read it once more.
- A passage with little left of the old text is shown whole, old then new.
- Maps and chronicles are headed by their title. Their history line uses it too.
- The page keeps what was unticked when one change is approved or discarded.
- The page's new name is used in the side bar and in the links to it.
