# Stage 81c: a script as shots

The third step of Studio (see stage-81-studio.md, take B "production office"). Built from the
script screen of the stage 81 mockup, without a new mockup.

## What it is

A script's text stays the one thing that is kept. The page reads it three ways:

- **Page**: the text, as before.
- **Shots**: one row per shot, with its narration, its visual and sound, when it starts, how long
  it runs and about how many pictures it needs.
- **Narration**: only the words that are spoken, with their length, to read aloud or copy.

The switch shows on a work whose kind is Script, and on any part that has a bracketed line.

## How a script is read

- A line in brackets is a direction: `[Visual: …]` or `[Visual Idea: …]`, `[Audio: …]` (also
  Sound, Music), `[Narrator (tone):]`. Bold around the brackets is allowed.
- Each Visual line starts a shot. Text after it is that shot's narration.
- Sound carries on to the next shots until another sound line ("♪ continues").
- A heading names the part a shot belongs to. The title heading is left out.
- Time is the spoken words divided by the pace (150 words a minute, changeable, kept on the
  device). Pictures needed is the shot's seconds divided by 8, rounded up.

## Each shot

- **Show on the page** opens the text at that shot.
- **Picture prompt** lists the entries the part names. Picking one opens that entry's prompt
  builder (stage 81b) with the shot's visual and narration as the passage.
- A shot with narration but no visual says "No visual line yet."

An empty script shows how a shot is written and an **Add a shot** button.

## Phone and desktop

The shots are a table when the sheet is wide (over 620px) and a card per shot when narrow, with
the narration first. Nothing scrolls sideways.

## Not built yet

- Editing in the table's cells (edit on the page).
- Takes, frames kept per shot, and the storyboard (Board) view.
- "Break into shots" by AI for a script with no bracketed lines.
- Look sheets pinned to a shot, and several subjects in one prompt.
- Clip prompts for video models, and sending narration to a voice.

## Code

`apps/web/src/components/studio/shots.ts` (the reading, with tests), `ScriptViews.tsx`,
`pages/WorkPage.tsx`, `pages/Studio.css` (`sc-*`), `e2e/studio.spec.ts`. No server change.

## Studio in the connector (added 2026-12-27)

The owner asked that all of Studio be reachable from AI apps through the connector (stage 62), to
write together in a conversation. `apps/server/src/mcp/studioTools.ts` adds sixteen tools:
`list_works`, `get_work`, `get_part`, `get_shots`, `create_work`, `edit_work`, `add_part`,
`write_part`, `delete_part`, `delete_work`, `add_ledger_row`, `rule_on_ledger_row`,
`list_look_sheets`, `get_look_sheet`, `save_look_sheet`, `delete_look_sheet`.

- They go through Studio's own routes as the connected person, so roles hold. Studio is the
  writers' own, so a connection that may only read is refused.
- Works keep no earlier versions and have no unsaved changes. So `write_part` changes a part by
  passages or adds at the end, and replaces the whole text only for an empty part or with
  `replace_whole`, which the app is told to set only when the person asked.
- The app may add ledger rows but is told never to rule on one itself: `rule_on_ledger_row`
  records a ruling the person gave in the conversation.
- A look sheet line marked "lore" is still checked word for word against the entry on the server.
- Frontier's own AI features (the continuity read, look sheet drafts, scene parts) are not
  offered as tools, as stage 62 decided: the connected app does that work itself.
- The reading of a script as shots moved to `packages/schema/src/shots.ts` so the server uses the
  same one as the page.
