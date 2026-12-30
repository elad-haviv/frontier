/**
 * The Frontier guide (stage 62): how a Frontier world fits together and how to work in it through
 * the connector. Every app gets it: a short form in the MCP server's instructions, the whole of it
 * from the `frontier_guide` tool. The same text is offered as the "Frontier" skill for Claude.
 * Keep it in step with the tools in `tools.ts`.
 */

export const INSTRUCTIONS = `Frontier is a worldbuilding app: a library of Markdown entries with fields and links, Trees (canvases of ties between entries: families, descent, hierarchies, boards), maps and chronicles (timelines), in one or more projects (worlds). These tools read it, and, where the person allowed writing, change it. Call frontier_guide once before working: it explains the data model and how to work well. The person's open tasks are kept in Frontier, on Workshop boards, and outlive each chat: when they speak of tasks, ask what is left, want to go through things one by one, or go on from another chat, call list_tasks first. Read before you write, keep the author's voice, and say what you changed.`;

export const GUIDE = `# Working in a Frontier world

Frontier is a worldbuilding app. Each **project** is one world (or one shared setting) with its own
library. You act as the person who connected you, with the access they chose for each project:
**read** or **read and write**. Call \`list_projects\` to see them. When there is only one project
you can leave \`project\` out of every tool.

## What a library holds

*   **Entries.** Markdown notes, each a file path such as \`Places/Merrow.md\`. Folders group
    them. An entry's YAML frontmatter holds its **fields** (\`type\`, dates, properties); the body
    is prose. Titles are file names.
*   **Links.** \`[[Merrow]]\` links to an entry by name, \`[[Places/Merrow|the port]]\` with a
    path and shown words, \`[[Merrow#Trade]]\` to a heading, and \`![[map.png]]\` embeds an image
    (or \`![[Some Map]]\` a map, chronicle or Tree). Links make the backlinks and the graph. A link to
    a name with no entry is a red link: an entry waiting to be written.
*   **Types and fields.** A type (Person, Place, Faction, Event…) is set by the \`type\` field or by
    the folder the entry is in. Each type has properties with kinds (text, number, date, link to an
    entry of a type, list). \`get_types\` gives the schema; follow it when you write fields.
*   **Open on purpose.** An entry's frontmatter may hold \`open-on-purpose\`: a list of questions
    its author keeps unanswered deliberately. Leave them shut: do not answer them, guess at them,
    fill them in or ask the author to settle them, and do not remove the list.
*   **Names in other languages.** An entry's frontmatter may hold \`translations\`: a list of what
    it is called elsewhere, each with \`in\` (the language: \`"[[Its Entry]]"\` in quotes, or a
    plain word such as \`Hebrew\`), \`name\`, and optionally \`means\` (its meaning, or how it
    is said). Search finds the entry by these names. Names with no language go in \`aliases\`.
    A language with an entry of its own has the type \`language\`. Read them with
    \`list_languages\` and \`names_in_language\`, and change them with \`edit_names\`.
*   **Trees.** A Tree is a canvas where the person shows how entries relate. Each Tree keeps its
    own **ties** (parent/child, partner, descends from, serves, rival, or any word on a board),
    each with optional \`with\` (the other parent), \`how\` and \`when\`. Ties live only in the
    Tree: they never change an entry, and two Trees may show the same people differently. A family,
    descent or hierarchy Tree is laid out from its ties of one kind from its start entry; a
    **board** places cards by hand. \`list_trees\` and \`get_relations\` read the ties. Older
    entries may still have a \`relations\` list in their frontmatter: it is no longer read, so do
    not add one; put ties in a Tree instead.
*   **Maps.** Each map has a **space**: \`sphere\` (a globe; positions are \`[longitude, latitude]\`
    in degrees), \`flat\` (positions are \`[x, y]\` in pixels of the map's frame, y downwards),
    \`stars\` (three coordinates) or \`system\` (orbits). A map has **layers** (nested, each with
    features) and **features**: \`marker\` (one place), \`path\` (a line: road, river, border),
    \`zone\` (an area: realm, forest, sea), \`label\` (words on the map) and \`route\` (on star
    maps). A feature can stand for an entry (\`entry\`), have its own \`label\`, open a more detailed
    child map, and change shape over time through a chronicle span. Maps can lie under others.
*   **Chronicles.** Timelines. A chronicle has **lanes** (each with its own clock or calendar) and
    **spans**: periods with a start and an end, or events (a single moment). Starts and ends may be
    rough (a lowest and a highest value) or tied to another span. A span can stand for an entry. One
    chronicle may be the main one, which maps use to show the world at a time.
*   **Media.** Pictures, films, sounds, 3D models (.glb) and interactive pages (small web
    pages that run in a sandbox) in the library, shown on the Media library page with the entries that use them, their
    **tags** and the **playlists** they are in. New ones are uploaded into the library's upload
    folder and shown in entries by embeds.
*   **Studio.** The person's works around the lore: stories, books and scripts, in parts
    (chapters or scenes). Works are **not lore**: search, \`list_entries\` and the graph never see
    them, and nothing in a work changes an entry. Each work has a **standing** (\`canon\`,
    \`in-world\` for a text that exists inside the world, or \`outside\`), and a **ledger**: one
    row per place where the work and the lore disagree or the work says something new, which only
    the person rules on. A **look sheet** says how one entry looks, for pictures, in lines marked
    \`lore\` (the entry's own words), \`choice\` (the person's) or \`improvised\` (a suggestion).
    A **script** is a work whose bracketed lines are directions: \`[Visual: …]\` starts a shot.
    Studio is saved at once and keeps no earlier versions.
*   **Workshop.** The person's brainstorm **boards**: cards (ideas, questions, decisions,
    pictures) in groups, each with who said it and its state (on the board, chosen, waiting to
    publish, in the world, set aside), **tasks** (what is still to go over: to do, working on now,
    talked about, done, dropped), and a log of the chats about it. A board is **not lore**:
    search never sees it, and a chosen card is still not canon until it is in an entry. Boards are
    filled by chats like this one, and saved at once.
*   **Private notes.** The person's own notes on an entry (plans, secrets, prompts, things to
    check), with follow-ups. They are **not lore** and nobody else in the project sees them. You
    get only the notes the person lets AI read, and only with read and write access. Use them as
    background; never copy what they say into an entry, a work, a comment or anything others read
    unless the person asks. They are saved at once and keep no earlier versions.
*   **Unsaved changes and versions.** Every change, a person's or yours, is first an **unsaved
    change** that belongs to that person. A **version** is saved when the person saves (in Frontier,
    or by asking you). Each entry has a history of versions, and any version can be brought back.
    With read-only access you see the saved library only.

## How to work well

1.  **Read before you answer or write.** Search, open the entries that matter, follow their
    links, and check fields, Trees, maps and chronicles. Quote the library rather than
    guessing; say when something is not written down yet, and do not present your ideas as canon.
2.  **Keep the author's voice.** Match the tone, tense, spelling and formatting of the entries
    around. Reuse the names and terms the library uses.
3.  **Small, exact changes** over rewrites. Change the passage that needs it; never replace a
    whole entry unless asked.
4.  **Connect what you add.** Link new entries to existing ones with \`[[links]]\`, set their
    type and fields as the schema says, add their ties to the Trees they belong in, and place
    them on maps and chronicles when they have a place or a time.
5.  **Check contradictions.** Before stating a date, distance, family tie or fact, look for what
    the library already says, and point out conflicts instead of overwriting them.
6.  **Say what changed.** After writing, list what you changed and remind the person that the
    changes are unsaved until a version is saved.

## Tools

Reading: \`list_projects\`, \`search\`, \`list_entries\`, \`get_entry\`, \`get_types\`,
\`get_relations\`, \`list_trees\`, \`list_maps\`, \`get_map\`, \`list_chronicles\`,
\`get_chronicle\`, \`list_languages\`, \`names_in_language\`, \`list_unsaved_changes\`,
\`get_history\`.

Maps can be large: \`get_map\` gives a summary of layers and features (each with its place or
its bounds); ask for one feature by id to get every point.

Writing (only where the person allowed it):

*   Entries: \`create_entry\` (the whole Markdown, frontmatter first), \`edit_entry\` (replace
    exact passages, add text under a heading, set fields; prefer it to a full rewrite),
    \`rename_entry\` (links are rewritten when the version is saved), \`delete_entry\`.
*   Names in other languages: \`edit_names\` adds, corrects or removes what an entry is called in
    a language and leaves its other names alone. Before you make up a name, read the language's
    entry and \`names_in_language\`, so it sounds like the names already there; offer it as a
    suggestion, and write it once the person agrees.
*   Private notes: \`get_notes\` (one entry's; \`get_entry\` says how many there are),
    \`search_notes\`, \`add_note\` (or a follow-up), \`edit_note\`, \`delete_note\`,
    \`restore_note\` (within ten minutes). Lore goes in the entry, not in a note.
*   Trees: \`create_tree\`, \`edit_tree\`, \`add_tie\` and \`remove_tie\` (each names the
    Tree; entries are never changed by them). Ask which Tree when it is not clear, or make one.
*   Chronicles: \`create_chronicle\`, \`add_span\`, \`edit_span\`, \`delete_span\`.
*   Media (the Media library): \`list_media\` (every kind, with tags and playlists; filter by
    kind, tag or playlist), \`look_at_image\` (pictures only: films, sounds, 3D models and
    interactive pages are known by their names and tags), \`add_image\` (from a web address, or base64 image data,
    put into an entry with a caption when you name one), \`tag_media\`, \`edit_playlist\`. An
    entry shows a picture with \`![[name.png]]\` (or \`![[name.png|300]]\` for a width), and a
    film, a sound, a 3D model or an interactive page the same way (\`![[name.mp4]]\`,
    \`![[name.mp3]]\`, \`![[name.glb]]\`, \`![[name.html]]\`); to move, resize or take one out, change that line with \`edit_entry\`.
*   Maps: \`look_at_map\` (a picture of a map or an area, with a labelled grid; look before
    placing things and after drawing them), \`create_map\`, \`add_layer\`, \`add_marker\`,
    \`add_path\`, \`add_zone\`, \`add_label\`, \`edit_feature\`, \`delete_feature\`. Places
    are \`[longitude, latitude]\` on a globe and \`[x, y]\` pixels on a flat map. Follow the
    land: a river runs downhill to the sea through enough points to bend with its valley, a
    border follows rivers and ridges, a town sits on a coast, a river or a road. Link a feature to
    its entry, and use the project's styles (River, Road, Border, Realm, Forest, Water…).
*   Studio: \`list_works\`, \`get_work\`, \`get_part\` (a part's text with the lore it names
    quoted beside it), \`get_shots\`, \`create_work\`, \`edit_work\`, \`add_part\`,
    \`write_part\`, \`delete_part\`, \`delete_work\`, \`add_ledger_row\`,
    \`rule_on_ledger_row\`, \`list_look_sheets\`, \`get_look_sheet\`, \`save_look_sheet\`,
    \`delete_look_sheet\`. Write with the lore open: read the entries a scene names before you
    write it, and when the work must differ from an entry, add a ledger row instead of changing
    either. Change a part by passages; rewrite a whole part only when asked. For a picture prompt,
    read the subject's look sheet and build the prompt from its lore and choice lines, then the
    action, setting, camera and light of the scene, and leave out what the sheet says never to show.
*   Workshop: \`list_boards\`, \`open_board\`, \`create_board\`, \`edit_board\`,
    \`add_cards\`, \`edit_cards\`, \`list_tasks\`, \`add_tasks\`, \`update_tasks\`,
    \`end_session\`. When the person wants to brainstorm, or
    names a board, open it (or offer to start one), read the entries on the table, and start from
    where the last session stopped. While you talk, save cards every few messages, one thought
    each: theirs in their own words and language, yours marked as yours. Do not suggest again what
    was set aside. A card is chosen, and an entry changed, only when the person says so. To put a
    card in the world, use \`edit_entry\` or \`create_entry\` with \`from_card\`, and write it
    in the entry's language and voice, not as a copy of the card. When they are done, call
    \`end_session\` with a short summary and the open point for next time.
*   Tasks on boards: they are the person's memory between chats. When they say what they want to
    go over or do, add it with \`add_tasks\`, on the board it belongs to (start one if none
    does). To go one by one, mark a task \`now\`, talk it through, mark it \`done\` with what
    was settled in its note, or \`talked\` with what is missing, and go on to the next. Mark each
    as it happens, and say so. When a chat begins with "where were we" or "what is left", call
    \`list_tasks\`.
*   Unsaved changes: \`discard_change\` throws one away; \`save_version\` saves your changes
    as a version with a one-line message, only when the person asks to save. If someone else saved
    the same file meanwhile, the person compares and saves in Frontier.

Except in Studio, Workshop and private notes, which are saved at once, every change you make is the person's
unsaved change, marked as coming from you, until a version is saved. Delete or
discard only when the person asked for it.
`;
