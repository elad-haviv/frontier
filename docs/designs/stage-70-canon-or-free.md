# Stage 70: Let a character improvise beyond canon

## What's wrong today
A character answers from its entries. When you ask about something the entries don't cover (Yagon's childhood, say), it stays vague or says it doesn't know. There's no way to tell it "make something up, I'm exploring".

## The design
- A switch under the message box, on the left where the keyboard hint sits, reads **Stay in canon** (off) or **Free to improvise** (on).
- **Stay in canon** is today's behaviour: the character answers from the entries and marks anything else **Improvised**, with the red dashed chip.
- **Free to improvise** tells the character to invent freely: memories, people, places and details the entries never mention, as long as they fit its voice and world. Invented lines get an amber **Invented** chip instead of the red one, so canon and invention stay easy to tell apart. Lines the entries do back still show their source.
- When the switch is on, a thin amber note at the top of the conversation says so. Each reply remembers which mode it was written in, so its chips stay right after you flip the switch.
- The switch belongs to the conversation: it's remembered when you come back, and a new conversation starts in canon. Free to improvise happens only when the author turns it on.
- "Add to Yagon's entry" works the same in both modes, so an invention you like can become canon.
- Voice calls follow the same switch.

## Phone vs desktop
The same switch sits under the message box on both. On a phone the "Saved as you talk" hint moves to its right.

## Keyboard
The switch is a real checkbox, so Tab reaches it and Space flips it.

## Decisions (recommended first)
1. **May invention contradict the entries?** No: it may add but never contradict what the entries say *(recommended)*. Or yes, anything goes.
2. **Where the switch lives:** under the message box *(recommended, at hand while you talk)*, or in the Profile panel.
3. **How long it lasts:** per conversation, remembered *(recommended)*, or one setting for all conversations with this character.
4. **Invented lines:** marked with an amber "Invented" chip *(recommended)*, or not marked at all in free mode.

## Approved
Elad approved this on 2026-12-12 with all four recommended decisions: invention may add but never contradict the entries; the switch sits under the message box; it is kept per conversation; invented lines get an amber "Invented" chip. He confirmed that every conversation starts in **Stay in canon**, and the character improvises only by explicit request.

## As built
- Talk `free` (absent = canon) and character line `free` (written while free; an improvised line with it shows **Invented**). Say, voice session and voice turn take `free` (default false). PUT /api/characters/talks/:id takes `free` alone to remember the switch.
- The prompt adds FREE_RULE or CANON_RULE (apps/server/src/ai/characters.ts) to the chat and voice instructions.
- e2e: apps/web/e2e/talkfree.spec.ts.

## Follow-up: improvising stays true to the lore (2026-12-12)
Elad found Yagon, free to improvise, saying he was never mortal, when the lore says all demons (Archdemons too) were once mortal. Two causes: the entries a character is given were its own and the entries around it, capped at 12, so the lore about its kind was crowded out; and nothing checked an invented line.
- A character is now given what it is first: the kind named by its folder ("Archdemons" → Archdemon) or by an entry that lists it and that its opening names, then the entries that speak of that kind most (search for the kind's name). They are marked as true of the character too, in chat, voice, profile drafting and checks.
- Every improvised line, in canon or free, is checked against the entries (Proposing fields model, else the chat model). A line that goes against them is asked for again once with the reason; one that still does is left out.
