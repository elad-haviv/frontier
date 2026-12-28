# Stage 62: work on your world from Claude, ChatGPT and Gemini

Status: approved by Elad on 2026-12-11 with the recommended decisions (1: unsaved changes; 2: access per project; 3: look_at_map, yes; 4: not now). Mockup: /mnt/project-files/next-up/stage-62-ai-apps.html.

## What's missing today

Frontier's AI lives inside Frontier: Ask the lore, writing help, Find areas, discoveries. To think a
world through with Claude in the Claude app, Elad has to copy entries in and paste answers back.
Nothing outside Frontier can read the library, and nothing can change it except by hand.

## The idea

Frontier becomes a **connector**: one address, `https://frontier.haviv.pro/mcp`, that Claude,
ChatGPT and Gemini add like any other app. After signing in once with a Frontier account, the chat
can read the world (entries, fields, links, relations, Trees, maps, chronicles, history) and make
changes in it. A **Frontier skill** teaches the AI how a Frontier world is put together and how to
use the tools well.

It speaks MCP (the Model Context Protocol), the standard all three apps use for connectors, over
streamable HTTP, with OAuth sign-in. Frontier is its own sign-in server: no outside service and no
new account.

## Where it works (checked 2026-12-11)

| App | Works? | How it is added |
| --- | --- | --- |
| Claude (web, desktop, phone, Claude Code) | Yes, on plans with custom connectors | Settings › Connectors › Add custom connector, paste the address. Added once, it is on every device |
| ChatGPT | Yes, with developer mode turned on (web) | Turn on developer mode in Settings › Apps, then create an app with the address. ChatGPT asks before every tool that changes something |
| Gemini app | Only for personal Google accounts **in the US**, in English | Settings › Connected apps › Custom apps. So probably not for Elad today; Gemini CLI works anywhere |

Sources: Claude connector authentication docs (claude.com/docs/connectors/building/authentication),
ChatGPT developer mode guide (developers.openai.com/api/docs/guides/developer-mode), Gemini help
article 17209137.

## Signing in and who may do what

*   Frontier serves the OAuth pieces the apps expect: protected-resource and authorization-server
    metadata, PKCE (S256), Dynamic Client Registration *and* Client ID Metadata Documents (Claude
    and ChatGPT prefer the second), and refresh tokens that rotate. Callback addresses are whatever
    the app registers; the consent screen names the app's site in plain words.
*   **The consent screen** (mockup): "Claude wants to work in your Frontier", the account it signs in
    as, and for each project a choice of *No access*, *Read only* or *Read and write*. A project
    where the person is a reader offers only Read only. Nothing is ticked that the person did not
    choose.
*   The AI acts **as that person, never more**: their role in each project still applies on every
    call, so being made a reader or removed from a project cuts the app off at once.
*   Private notes stay out unless a note's own "AI may read" switch is on (stage 43's switch).
*   Tokens are stored hashed. An access token lasts an hour; a refresh token 30 days from last use.
*   **Settings › You › AI apps** (new section, mockup): the address to copy with short steps for
    each app, then the apps connected, each with when it was connected and last used, its projects
    and access, *Change access* and *Disconnect*.

## Changes made by an AI

*   Every change an AI makes becomes the person's **unsaved change**, exactly like their own typing:
    the entry, map or chronicle draft. Nothing reaches the saved library until a version is saved.
*   Each such change remembers which app made it. **Unsaved changes** shows "from Claude" on it, and
    groups an app's changes so they can be saved or discarded together (mockup).
*   The chat can save a version when asked ("save that"): a `save_version` tool with a line of
    description. The version's history line ends "via Claude". Restoring an earlier version works as
    today, so any AI change can be undone afterwards too.
*   If the same entry is open in Frontier, the existing revision check means neither side overwrites
    the other: the editor is told that the entry changed and offers to load it.

## The tools (about 35)

Read: `frontier_guide` · `list_projects` · `search` · `list_entries` (by folder or type) ·
`get_entry` (text, fields, links in and out, Tree places) · `get_types` · `get_relations` ·
`list_trees` / `get_tree` · `list_maps` / `get_map` (layers, features, what each is linked to) ·
`look_at_map` (a picture of the map or an area of it, with a coordinate grid, so the AI can see
where things are) · `list_chronicles` / `get_chronicle` · `list_unsaved_changes` · `get_history`.

Write: `create_entry` · `edit_entry` (replace a passage, add after a heading, set fields; never a
blind full rewrite unless asked) · `rename_entry` (rewrites links, as in Frontier) ·
`delete_entry` · `add_relation` / `remove_relation` · `create_tree` / `edit_tree` ·
`create_map` · `add_layer` · `add_marker` · `add_path` · `add_zone` · `edit_feature` (move,
reshape, rename, restyle, link to an entry, move to another layer) · `delete_feature` ·
`create_chronicle` · `add_span` / `edit_span` / `delete_span` · `save_version` ·
`discard_change`.

Each tool says whether it only reads or changes something, so ChatGPT and Claude can ask before
changes the way they do for other apps.

## The Frontier skill

One text, kept in the repository, in two places: given to every app through the connector itself
(MCP server instructions and the `frontier_guide` tool, so ChatGPT and Gemini get it too), and
offered to Elad as a Claude skill. It explains entries, types and fields, links, relations and
Trees, maps (spaces, layers, features, coordinates on globes and flat maps), chronicles and
calendars, unsaved changes and versions; and the working habits: read before writing, keep
Elad's voice, small edits over rewrites, link new entries, check the map picture after drawing,
say what changed and offer to save.

## Building it

1.  **62a**: sign-in (OAuth), the `/mcp` endpoint, all read tools, the guide, consent screen,
    Settings › AI apps. After this, Claude can discuss the world.
2.  **62b**: writing entries, fields, relations, Trees and chronicles; "from Claude" on unsaved
    changes; `save_version`.
3.  **62c**: map tools and `look_at_map`.
4.  The skill, offered on a card; connect Claude to production and try a real session.

Each part is a PR, merged and deployed as usual.

## Decisions

1.  **Where an AI's changes land.** *Recommended: as unsaved changes, saved by the person in
    Frontier or by asking the chat.* Alternative: each change saved straight away as its own
    version, undone from History. Unsaved changes keep the library clean and match how proposals
    already work; the alternative is quicker but fills History with many small versions.
2.  **What a connection may reach.** *Recommended: chosen per project on the consent screen (none,
    read only, read and write).* Alternative: every project at the person's own role, no choice.
3.  **`look_at_map`, a picture of the map for the AI.** *Recommended: yes, in 62c.* Without it the
    AI places things from coordinates alone and can't see what it drew. Costs a server-side map
    picture (base image, features, labels, grid), drawn with the image library Frontier already has.
4.  **Frontier's own AI features through the connector** (Ask the lore, Find areas, discoveries).
    *Recommended: not now.* The chat's own AI does the thinking and Frontier gives it the facts;
    exposing them would spend Frontier's AI budget twice. Can be added later one by one.

Later, not in this stage: an interactive map inside the chat (the MCP Apps extension that Claude and
ChatGPT render), and listing Frontier in the public connector directories.

## As built (62a)

*   OAuth lives under `/api/oauth/*` (authorize, token, register, revoke), so the service worker
    never answers the browser's trip with the app shell; discovery is at
    `/.well-known/oauth-protected-resource[/mcp]` and `/.well-known/oauth-authorization-server`.
    The consent page is `/connect` in the web app. Code: `apps/server/src/aiApps/`.
*   Access tokens are signed (HS256, a key derived from the session key), last an hour and name the
    connection and the epoch of its access; changing access or disconnecting ends them at once.
    Refresh tokens are random, stored hashed in `/data/state/ai-apps.json`, rotate on use, and the
    one just replaced still works for two minutes (an app that retries a refresh).
*   A client id that is an https address is read as a Client ID Metadata Document through the same
    guarded fetch as images from web addresses (public addresses only, size and time limits).
*   `/mcp` (`apps/server/src/mcp/`) is the Streamable HTTP transport without sessions: JSON
    answers, no event stream (GET answers 405). Each tool calls the project's own routes with
    `app.inject`, carrying a ticket that lives only for that call; the guard gives the call the
    person's role capped by the connection's access (read: reader, so the saved view; write: at
    most writer). Tickets reach project routes only.
*   A read-only connection sees the saved library only, like a reader.

## As built (62b)

*   Write tools (`apps/server/src/mcp/writeTools.ts`): `create_entry`, `edit_entry` (exact
    passages found once, text added under a heading, fields), `rename_entry`, `delete_entry`,
    `add_relation`, `remove_relation`, `create_tree`, `edit_tree`, `create_chronicle`,
    `add_span`, `edit_span`, `delete_span`, `discard_change`, `save_version`. They refuse in a
    project the connection may only read. Deleting and discarding tools say so
    (`destructiveHint`), so apps ask before running them.
*   A change made through an app is the person's draft with `via: "<app name>"` (set from the
    request's connection, through `asVia` in `projects/view.ts`, by every way a draft is written).
    An app editing a draft the person already had marks that draft as the app's too.
*   `save_version` saves the app's own drafts (or all with `all: true`) plus waiting renames; a
    clash with a newer saved version is left for the person to compare in Frontier. A version whose
    changes came from an app gets ` · via <app>` on its message, from the browser too.
*   Unsaved changes groups an app's drafts under "From Claude" with a count, a tick for the
    group and Discard these; each draft has a "from Claude" chip; the person's own follow under
    "Your own".

## As built (62c)

*   Map tools (`apps/server/src/mcp/mapTools.ts`): `create_map` (a globe or flat map from an image
    already in the library; a star map or system model without one), `add_layer`, `add_marker`,
    `add_path`, `add_zone`, `add_label`, `edit_feature` (place, points, moveBy, name, entry, layer,
    style, biome, smooth), `delete_feature`. Places off the map are refused with the map's
    coordinates. A style is named by id or name; one of the usual styles (River, Road…) the project
    lacks is added to its map styles first. Star maps and system models are read but not drawn on.
*   `look_at_map` draws the map, or an area, server-side with sharp: its visible pictures cut to the
    view, zones, paths, markers and labels in layer order with their names, and a grid labelled in
    degrees or pixels; the answer is an MCP image plus the features in view (up to 300) by id. A
    globe is drawn longitude by latitude. Pictures are not turned, and smooth curves are drawn
    straight. The Docker image gains `fonts-dejavu-core` for the words.

## Added after release: images

*   Elad could not add images to the Gallery through the connector (2026-12-11). Tools
    (`apps/server/src/mcp/imageTools.ts`): `list_images` (the Gallery, icons left out unless
    asked), `look_at_image` (the image as an MCP picture, at most 1600 px), `add_image` (from a
    web address through the guarded image fetch, or from base64 data uploaded like a browser
    upload; with `entry` it adds `![[name]]`, an optional width and a caption line under a heading).
    The upload is the person's draft marked via the app. `/mcp` takes bodies up to 36 MB for the
    data. Moving or removing an image in an entry is an `edit_entry` of its embed line.

## Added after release: private notes

*   Elad asked for the connector to handle private notes on entries (2026-12-28). Tools
    (`apps/server/src/mcp/noteTools.ts`): `get_notes`, `search_notes`, `add_note` (with
    `follow_up_of`), `edit_note` (exact passages, text at the end, title), `delete_note` and
    `restore_note` (the app's ten-minute Undo). `get_entry` says how many there are
    (`privateNotes`), never what they say.
*   Only the connected person's own notes, and only with read and write access. A note whose "Use in
    search and AI help" switch is off is answered as not there; the note routes keep this rule for
    every call that carries an AI ticket. An app cannot turn the switch, and cannot delete a note
    that has a switched-off follow-up.
*   Notes are outside the library, so a change is saved at once rather than as an unsaved change.
