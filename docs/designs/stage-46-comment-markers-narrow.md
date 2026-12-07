# Stage 46: comment markers when the margin is narrow

- **For:** Elad Haviv. **Status:** approved by Elad on 2026-12-07 with the recommended decisions; built.
- **Board card:** F-31
- **Mockup:** stage-46-comment-markers-narrow.html (in the project's next-up folder).

## What's wrong today
Comments on a passage show as bubbles in the blank margin right of the text, only when the side bar
is closed and there are at least 150 px to spare. With the library pane docked on a normal laptop
window there isn't, so the comments vanish from the margin; only the Comments button's count
says they exist.

## The design
When the margin is too narrow for a bubble but has room for a small round marker (about 40 px), show
a **marker** per open comment, level with its passage, in the same place a bubble would be. Hover or
keyboard focus shows the comment in a small card beside it (over the text, never moving it); click
or Enter opens it in the Comments panel, as a bubble does. The marker's label reads "Comment: <text>".
With 150 px or more, the full bubbles show as today. With less than 40 px, nothing, as today.
Phone: unchanged (no margin; the count is under the title).

## Decisions
1. **Compact markers, or close the library pane by itself while a comment is open?**
   *Recommended: markers.* Closing a pane the writer opened is surprising.
2. **Does hover show the text?** *Recommended: yes*, so a marker isn't a mystery dot.

## As built

A marker shows when there are at least 36 px beside the text; with 150 px or more the bubbles show as before.
