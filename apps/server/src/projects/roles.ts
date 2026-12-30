import type { ProjectRole } from "@frontier/schema";

/**
 * THE role table (stage 31b): the least role each route of a project needs. A key is the method and
 * the path after `/api` (so `GET /entries` is `GET /api/p/<project>/entries`, and the unprefixed
 * `GET /api/entries` that devices on the previous web build still use). The guard (`guard.ts`)
 * checks it before a route runs; a route registered without an entry here stops the server from
 * starting, and `test/projectRoles.test.ts` walks every route as each role.
 *
 *   reader   reads the library, relations and Trees; asks and talks to characters (with their own
 *            key); their own pins, conversations and talks; exports
 *   writer   anything that changes the library or the unsaved changes: drafts, saving versions,
 *            uploads, imports, pictures made by AI, relations, maps, chronicles, folders, inbox,
 *            quarantine, AI writing help (also a character's line added to its entry);
 *            comments for the AI
 *   owner    the project's settings, and deleting it; its members and invitation links (stage 31c).
 *            Backups are automatic and have no route yet.
 *
 * A reader's requests run in the saved view (`view.ts`): the draft store answers nothing, so a
 * reader gets the last saved version of everything and never anyone's unsaved changes. Writing
 * help that drafts into the library (an addition to an entry) and what AI has proposed but nobody
 * has kept (a map's discoveries) are writers', for the same reason.
 *
 * Unsaved changes are each person's own (stage 31d, `state/drafts.ts`): the draft routes act on the
 * caller's drafts only, and answer `not_found` for anyone else's. A reader announces the entry they
 * have open (`PUT /presence`) so writers can see who is reading, and is told nothing of other people's
 * work in progress or of who is reading.
 *
 * Comments (stage 31e) are between people: every role reads the comments on saved entries and adds
 * comments and replies. Changing or deleting is the author's (an owner may delete anyone's), and
 * resolving is the author's, a writer's or an owner's: those rules are in `comments/rules.ts`,
 * checked in the route, as a route's role is only the least any caller needs. A comment for the AI
 * is its writer's alone.
 *
 * Private notes (stage 43) are each writer's own: nobody else reads them, an owner included.
 */
export const ROUTE_ROLES: Record<string, ProjectRole> = {
  // The project itself
  "GET /project": "reader",
  "PUT /project": "owner",
  "DELETE /project": "owner",

  // People (stage 31c). Everyone in the project reads the list (emails only for owners, decided
  // in the route); any member may leave; the rest is the owners'.
  "GET /members": "reader",
  "PUT /members/:id": "owner",
  "DELETE /members/:id": "owner",
  "POST /members/leave": "reader",
  "GET /invites": "owner",
  "POST /invites": "owner",
  "POST /invites/:id/resend": "owner",
  "DELETE /invites/:id": "owner",

  // Reading
  "GET /schema": "reader",
  // Stage 38: what "Fill from the text" would read for a type, and what it costs.
  "GET /types/:name/unread": "writer",
  "GET /tree": "reader",
  "GET /entries": "reader",
  // Names in other languages (stage 89): a language's names, and the languages in use.
  "GET /entries/names-in": "reader",
  "GET /languages": "reader",
  "GET /images/find": "reader",
  "GET /graph": "reader",
  // Relations and Trees (stage 30): read from the saved entries; a writer sees their own unsaved ones too.
  "GET /relations": "reader",
  "GET /search": "reader",
  "GET /preview": "reader",
  "GET /switcher": "reader",
  // A type's entries as a table (stage 36): read like the entries themselves.
  "GET /types/:name/entries": "reader",
  "GET /gallery": "reader",
  // The Media library (stage 73): what it holds, and a film or sound in parts.
  "GET /media/list": "reader",
  "GET /media/file": "reader",
  // A 3D model's still picture (stage 78), taken by a writer's browser.
  "GET /media/still": "reader",
  // The address an interactive page opens at: a reader's shows the saved page only.
  "POST /media/web-link": "reader",
  // Reader for the library's images; with `?branch=` (an inbox branch, not yet published) the route
  // asks for writer itself, inside the handler.
  "GET /images": "reader",
  "GET /history": "reader",
  "GET /history/version": "reader",
  "GET /status": "reader",
  "GET /status/events": "reader",
  // Announce the entry this device has open (stage 31d); a reader reads, so a reader announces too.
  "PUT /presence": "reader",
  "POST /presence/leave": "reader",
  "GET /attention": "reader",
  "GET /library-files/:name": "reader",
  "GET /maps": "reader",
  "GET /maps/:id": "reader",
  // The tags entries use, offered by a map's Tags panel (stage 39): only writers tag maps.
  "GET /maps/tags": "writer",
  "GET /marker-sets": "reader",
  "GET /maps/:id/discoveries": "writer",
  "GET /maps/:id/discoveries/:d/art": "writer",
  "GET /maps/:id/read-names": "writer",
  "GET /chronicles": "reader",
  "GET /chronicles/:id": "reader",

  // Export
  "GET /export/folders": "reader",
  "POST /export/preview": "reader",
  "POST /export/site": "reader",
  "POST /export/docx": "reader",
  "POST /export/pdf": "reader",
  "POST /export/markdown": "reader",
  "POST /export/json": "reader",
  "POST /export/slides": "reader",
  "GET /export/library.zip": "reader",

  // Asking, and talking to characters: a reader does these with their own AI key
  "GET /lore": "reader",
  "GET /lore/:id": "reader",
  "POST /lore": "reader",
  "POST /lore/stream": "reader",
  "POST /lore/runs/:run/stop": "reader",
  "DELETE /lore/:id": "reader",
  "POST /lore/:id/turns/:n/addition": "writer",
  "POST /lore/:id/turns/:n/addition/preview": "writer",
  // Stage 77: a person's own checks of texts against the lore, with their own key. Putting wording
  // into an entry asks for writer itself, inside the handler.
  "GET /lore/checks": "reader",
  "POST /lore/checks": "reader",
  "GET /lore/checks/:id": "reader",
  "POST /lore/checks/:id/run": "reader",
  "PATCH /lore/checks/:id/findings/:finding": "reader",
  "DELETE /lore/checks/:id": "reader",
  // Stage 80: a person's own sessions of Question me, with their own key. Changing an entry, and
  // keeping a private note, ask for writer themselves, inside the handlers.
  "GET /lore/questions": "reader",
  "GET /lore/questions/marks": "reader",
  "POST /lore/questions": "reader",
  "GET /lore/questions/:id": "reader",
  "POST /lore/questions/:id/prepare": "reader",
  "POST /lore/questions/:id/answer": "reader",
  "POST /lore/questions/:id/reading": "reader",
  "POST /lore/questions/:id/tap": "reader",
  "POST /lore/questions/:id/next": "reader",
  "POST /lore/questions/:id/finish": "reader",
  "POST /lore/questions/:id/added": "reader",
  "POST /lore/questions/:id/act": "reader",
  "POST /lore/questions/:id/write": "reader",
  "POST /lore/questions/:id/undo": "reader",
  "DELETE /lore/questions/:id": "reader",
  "GET /characters/profile": "reader",
  "GET /characters/moment": "reader",
  // A person's own conversations with a character (stage 27, kept per person like lore's): `say`
  // saves the person's words and the character's answer; nobody reads another person's.
  "GET /characters/talks": "reader",
  "GET /characters/talks/:id": "reader",
  "DELETE /characters/talks/:id": "reader",
  "POST /characters/say": "reader",
  "POST /characters/ideas": "reader",
  "PUT /characters/talks/:id": "reader",
  "POST /characters/say/stream": "reader",
  "POST /characters/runs/:run/stop": "reader",
  "POST /characters/runs/:run/seen": "reader",
  "GET /characters/runs/:run": "reader",
  // Stage 66: talking out loud, with the person's own key; the call goes straight to the provider.
  "POST /characters/voice/session": "reader",
  "GET /characters/voices": "reader",
  "POST /characters/voice/look-up": "reader",
  "POST /characters/voice/turn": "reader",
  "POST /characters/voice/end": "reader",

  // Keep going: a person's own pins and question, and what is read from the library
  "GET /keep-going/queue": "reader",
  "GET /keep-going/week": "reader",
  "GET /keep-going/from-here": "reader",
  "GET /keep-going/random": "reader",
  "GET /keep-going/question": "reader",
  "POST /keep-going/question": "reader",
  // Stage 75: the spark is the person's own, as the question of the day is.
  "POST /keep-going/spark": "reader",
  "POST /keep-going/spark/voice": "reader",
  "GET /pins": "reader",
  "POST /pins": "reader",
  "DELETE /pins": "reader",
  "PUT /pins": "reader",

  // Writing
  "PUT /drafts": "writer",
  "DELETE /drafts/:id": "writer",
  "GET /drafts/:id/versions": "writer",
  "DELETE /drafts/:id/versions/server": "writer",
  "POST /drafts/:id/merge-versions": "writer",
  "POST /drafts/:id/resolve": "writer",
  "GET /drafts/:id/compare": "writer",
  "GET /unpublished": "writer",
  "POST /publish/plan": "writer",
  "POST /publish/confirm": "writer",
  "POST /renames": "writer",
  "DELETE /renames/:id": "writer",
  "PUT /library-files/:name": "writer",
  "POST /library-files/:name/resolve": "writer",
  "POST /folders/delete": "writer",
  "POST /folders/apply-type": "writer",
  // Types and dates belong to the project (stage 35): owners change them.
  "POST /types/rename": "owner",
  "POST /images": "writer",
  "POST /media": "writer",
  "POST /media/still": "writer",
  "POST /media/restore": "writer",
  "POST /images/from-url": "writer",
  "PUT /images": "writer",
  "DELETE /images": "writer",
  "POST /images/rename": "writer",
  "POST /import": "writer",
  "POST /import/vault": "writer",
  "POST /maps": "writer",
  "PUT /maps/:id": "writer",
  "POST /maps/:id/resolve": "writer",
  "DELETE /maps/:id": "writer",
  // Stage 39: a copy of a map, and several deleted at once.
  "POST /maps/:id/duplicate": "writer",
  "POST /maps/delete": "writer",
  "POST /chronicles": "writer",
  "PUT /chronicles/:id": "writer",
  "POST /chronicles/:id/main": "writer",
  "POST /chronicles/:id/resolve": "writer",
  "DELETE /chronicles/:id": "writer",

  // AI writing help
  "POST /write/rewrite": "writer",
  "POST /write/review": "writer",
  "GET /write/reviews": "writer",
  "PATCH /write/reviews/:id/findings/:finding": "writer",
  "DELETE /write/reviews/:id": "writer",
  "DELETE /write/reviews": "writer",
  "POST /write/review/ask": "writer",
  "POST /lore/draft": "writer",
  "POST /lore/draft/stream": "writer",
  "POST /lore/draft/check": "writer",
  "POST /lore/draft/keep": "writer",
  "POST /lore/:id/turns/:n/addition/keep": "writer",
  "POST /characters/propose": "writer",
  "POST /characters/approve": "writer",
  "POST /characters/line": "writer",
  // Stage 66: the character's voice is part of their profile.
  "PUT /characters/voice": "writer",
  // Relations change an entry (stage 30), pictures make an image to keep in the library (stage 29):
  // both are writers'. The pictures list and the tries are the writer's own.
  // Stage 63: taking the old relations lists out of entries.
  "POST /relations/clear": "writer",
  "GET /pictures": "writer",
  "POST /pictures": "writer",
  "GET /pictures/:id": "writer",
  "POST /pictures/:id/insert": "writer",
  "POST /keep-going/link-it": "writer",
  "POST /keep-going/link-it/undo": "writer",
  "POST /keep-going/after-publish": "writer",
  "POST /keep-going/whats-missing": "writer",
  "POST /keep-going/whats-missing/stream": "writer",
  "POST /maps/:id/discover": "writer",
  "POST /maps/:id/discover/estimate": "writer",
  "POST /maps/:id/generate": "writer",
  "POST /maps/:id/read-names": "writer",
  "POST /maps/:id/discoveries/:d/art": "writer",
  "POST /maps/:id/discoveries/:d/keep": "writer",
  "DELETE /maps/:id/discoveries/:d": "writer",
  "POST /proposals/fields": "writer",
  "POST /proposals/job": "writer",
  "POST /proposals/:id/operations/:op": "writer",
  // Stage 33: relations the AI read, accepted together, and the last Accept taken back.
  "POST /proposals/:id/relations": "writer",
  "POST /proposals/undo": "writer",
  // Stage 38: proposed property values of one entry, accepted together.
  "POST /proposals/:id/props": "writer",

  // What waits for the writers' attention
  "GET /inbox": "writer",
  "GET /inbox/branch-file": "writer",
  "POST /inbox/branch-file": "writer",
  "POST /inbox/branch": "writer",
  "POST /quarantine": "writer",
  "DELETE /quarantine/:id": "writer",

  // Comments between people (stage 31e): every role reads, comments and replies. Whose to change,
  // delete or resolve is decided in the route from `comments/rules.ts`; a reader's call that needs
  // more answers `role_too_low` there.
  "GET /comments": "reader",
  "GET /comments/count": "reader",
  "POST /comments": "reader",
  "PATCH /comments/:id": "reader",
  "DELETE /comments/:id": "reader",
  "POST /comments/:id/restore": "reader",
  "POST /comments/:id/resolve": "reader",
  "POST /comments/:id/reopen": "reader",
  "POST /comments/:id/replies": "reader",
  "PATCH /comments/:id/replies/:rid": "reader",
  "DELETE /comments/:id/replies/:rid": "reader",
  // Sharing an old, writers-only comment: only writers and owners ever see one.
  "POST /comments/:id/share": "writer",
  // The writing help works on a comment for the AI, which only a writer has.
  "POST /comments/:id/work": "writer",
  // Private notes (stage 43): each writer's own; the route acts on the caller's notes only.
  "GET /notes": "writer",
  "GET /notes/search": "writer",
  "POST /notes": "writer",
  "PATCH /notes/:id": "writer",
  "POST /notes/:id/move": "writer",
  "DELETE /notes/:id": "writer",
  "POST /notes/:id/restore": "writer",
  // Studio (stage 81): works are the writers'. A reader has none; "appears" answers a reader with nothing.
  "GET /studio/works": "writer",
  "POST /studio/works": "writer",
  "POST /studio/bring-in": "writer",
  "GET /studio/works/:id": "writer",
  "PATCH /studio/works/:id": "writer",
  "DELETE /studio/works/:id": "writer",
  "POST /studio/works/:id/parts": "writer",
  "GET /studio/works/:id/parts/:part": "writer",
  "PATCH /studio/works/:id/parts/:part": "writer",
  "DELETE /studio/works/:id/parts/:part": "writer",
  "POST /studio/works/:id/parts/:part/fine": "writer",
  "POST /studio/works/:id/parts/:part/read": "writer",
  "POST /studio/works/:id/ledger": "writer",
  "PATCH /studio/works/:id/ledger/:row": "writer",
  "DELETE /studio/works/:id/ledger/:row": "writer",
  "GET /studio/appears": "reader",
  // Workshop (stage 90): brainstorm boards are the writers', as works are.
  "GET /boards": "writer",
  "POST /boards": "writer",
  "GET /boards/:id": "writer",
  "PATCH /boards/:id": "writer",
  "DELETE /boards/:id": "writer",
  "POST /boards/:id/cards": "writer",
  "PATCH /boards/:id/cards": "writer",
  "DELETE /boards/:id/cards/:card": "writer",
  "POST /boards/:id/cards/:card/entry": "writer",
  "POST /boards/:id/tasks": "writer",
  "PATCH /boards/:id/tasks": "writer",
  "DELETE /boards/:id/tasks/:task": "writer",
  "POST /boards/:id/groups": "writer",
  "PATCH /boards/:id/groups/:group": "writer",
  "DELETE /boards/:id/groups/:group": "writer",
  "POST /boards/:id/sessions": "writer",
  "PATCH /boards/:id/sessions/:session": "writer",
  // Look sheets and picture prompts (stage 81b): the writers', as works are.
  "GET /studio/looks": "writer",
  "GET /studio/looks/sheet": "writer",
  "PUT /studio/looks/sheet": "writer",
  "DELETE /studio/looks/sheet": "writer",
  "POST /studio/looks/draft": "writer",
  "POST /studio/looks/scene": "writer",
};

/** The role a route needs, by method and the path after `/api`; HEAD needs what GET needs. */
export function roleFor(method: string, pattern: string): ProjectRole | undefined {
  return ROUTE_ROLES[`${method === "HEAD" ? "GET" : method} ${pattern}`];
}
