# Stage 73 — From Gallery to a media library

Asked by Elad on 2026-12-14: rename Gallery to Library and let it hold videos, audio and interactive
web files as well as images, with tags and playlists.

Approved by Elad on 2026-12-14 with every recommended decision. The page is built as "Media" (title
"Media library"), as Elad chose; Library keeps meaning the folders of entries; see "As built" at the end for where the build
differs from this proposal.

Mockup: https://claude.ai/artifact/TzSuTCcHEJdFaX3QQyDLP5

## 1. What's wrong today

- The Gallery holds images only (`png jpg gif webp svg avif bmp`). A sound, a video or an HTML toy
  can't be added, and an entry can't show one.
- The only way to group images is the folder they sit in. There is no way to say "these are the
  harbour pictures" across folders, or to keep an ordered set such as a soundtrack.
- **Name clash:** the side bar already has **Library** (the folders of entries, the pane beside
  the side bar, its own shortcut), and it sits two rows below Gallery
  (`stage-73-shots/today-desktop-all.png`). The image picker's tab is also called "Library". Renaming
  Gallery to Library as-is would put two "Library" rows in the side bar.
- Uploads stop at 25 MB, which is too small for most videos.

## 2. Proposed design

**One page for every kind of file**, in the place of Gallery (same route, `/gallery` redirects).

- **Top:** title, one line ("The pictures, films, sounds and interactive pages of your world"), and
  an **Add ▾** button: *Upload files…*, *Paste*, *From a web address…*. Dropping files anywhere still
  works.
- **Kind tabs:** All · Images · Videos · Audio · Interactive, each with a count. The old
  In entries / Not used / Icons tabs become a **Show ▾** filter beside the search (Everything, In
  entries, Not used, Icons).
- **Search** finds by name, entry and tag. A **Tags ▾** combobox filters by one or more tags.
- **Left column** has three groups: **Playlists** (with *+ New playlist*), **Tags** (each with a
  count), **Folders** (as today).
- **Tiles by kind:** an image as today; a video shows its first frame with a ▶ and its length; audio
  shows a wave strip, a ▶ and its length; an interactive file shows a card with its title, a `</>`
  badge and *Open*. Each tile shows its tags as small chips under the name.
- **Opening a tile:** images open in the lightbox as now. Video and audio open a viewer with the
  player on the left and a side panel on the right: tags (an editable combobox: type to find or
  make a tag), playlists it's in (tick boxes), entries that use it, Rename / Delete. An interactive
  file opens full-page in a sandboxed frame with a thin bar: name, *Reload*, *Full screen*, *Close*.
- **Playlists:** picking one shows its items as an ordered list, which you drag (or Alt+↑/↓) to
  reorder, with *Play all* and *Shuffle*. Any kind can be in a playlist; audio and video play one
  after another, and an image or interactive item waits for *Next*.
- **The player keeps playing as you move around Frontier.** A slim bar docks at the bottom of the
  page (above the phone's home bar): cover, title, ⏮ ⏯ ⏭, a progress line, the playlist name, ✕.
  So you can read entries with the soundtrack on.
- **In entries:** `![[Harbour at dusk.mp4]]`, `![[Tide song.mp3]]` and `![[Tide clock.html]]` show
  as a player or a sandboxed frame, as images do today. This is how Obsidian writes them too, so the
  files stay readable outside Frontier. A playlist can be embedded as `![[Playlist: Sea shanties]]`
  (shows a compact player list).
- **Uploads** go up to 200 MB a file for video, 50 MB for audio, 25 MB for interactive bundles and
  images (as now). Progress shows on the tile. A video's first frame is taken by the browser as it uploads
  (drawn to a canvas) and kept in the server's picture cache, so tiles don't load whole films and the server needs no ffmpeg.

### Interactive web files, safely

- An interactive item is either one `.html` file or a `.zip` with an `index.html` (unpacked into a
  folder of the library on upload).
- It is served from its own path with the header
  `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock allow-popups-to-escape-sandbox; default-src 'self' data: blob:`
  and shown in `<iframe sandbox="allow-scripts …">` **without** `allow-same-origin`. So its scripts
  run, but in an opaque origin: they can't read Frontier's cookies, storage or pages, can't call
  Frontier's API, can't open forms or top-level navigation. The CSP header holds even when the
  file's address is opened directly in a tab.
- By default it can't reach the internet (only its own files). See decision 3.
- Readers can open interactive items like any other item; only writers can add them.

### Where tags and playlists are kept

In one file of the library, `.frontier/media.json` (tags per file path, playlists as ordered lists of
paths). Changing tags or a playlist is an unsaved change like any other and is published the same
way, so it has history and goes into exports and backups. Renaming or deleting a file updates it.

### AI (the Frontier connector and Frontier's own AI)

- `list_images` becomes `list_media` (kind, tag and playlist filters); the old name keeps working.
- `look_at_image` stays for images and also takes a video (it looks at the first frame).
- `add_image` stays; new `tag_media` and `edit_playlist` write tags and playlists as unsaved
  changes. The guide text and the Frontier skill follow the new name.
- Interactive files are never run by the AI tools; they only see the name, tags and size.

## 3. Phone vs desktop

- **Desktop:** left column of Playlists / Tags / Folders, a 3–5 column grid, the viewer as a
  two-pane dialog, the player bar along the bottom of the main area (it does not cover the side
  bar).
- **Phone:** kind tabs scroll sideways; Playlists / Tags / Folders become one **Browse ▾** sheet;
  the grid has 2 columns; the viewer is a full-screen sheet with tags and playlists under the
  player; the player bar sits above the home bar and opens a full-screen player when tapped.
  Interactive files open full screen with a close button in the top corner.
- Audio keeps playing when the phone locks (Media Session API, with title and cover on the lock
  screen).

## 4. Empty states

- **No media at all:** a large drop area: "Add pictures, films, sounds or interactive pages. Drop
  them here or choose Add." (Readers: "Nothing has been added yet.")
- **A kind tab with none:** "No videos yet." with *Upload videos…*.
- **No playlists:** under the Playlists heading, "Make a playlist to keep music or scenes in order."
- **An empty playlist:** "Add items with the ⋯ menu on any tile, or drag tiles here."
- **A tag filter with no match:** "Nothing is tagged *harbour* and *night* together." with *Clear tags*.

## 5. Keyboard

- `/` focuses search. Arrow keys move between tiles, Enter opens, `T` edits the tile's tags.
- Player: Space play/pause, ←/→ 5 s back/forward, Shift+N / Shift+P next / previous, M mute. These
  only act while the player bar or viewer has focus, so typing in the editor is never affected.
- Playlist rows: Alt+↑/↓ move a row; Delete takes it out of the playlist (not out of the library).
- Tag combobox: type, ↑/↓ to choose, Enter to add, Backspace on empty removes the last chip.

## 6. Decisions (recommendation first)

1. **Name.** The side bar already has Library (your entries).
   **Recommended: call the page "Media"** (title "Media library") and keep Library for entries.
   Other options: rename the entries pane to "Entries" and give Library to media; or keep both as
   Library. (Asked on a card in the thread.)
2. **Where big files live.**
   **Recommended: in the library like images, with the size caps above** (200 MB video, 50 MB audio).
   They are versioned, exported, backed up and Obsidian plays them. The cost is that the library's
   Git history grows with each video. Other option: keep video and audio outside the versions, in the
   server's own storage (backed up, but not in history, exports or Obsidian).
3. **Interactive files and the internet.**
   **Recommended: offline only** (they can use only their own files). Other option: a per-file
   "Allow it to load from the web" switch for the owner, for toys that pull a library from a CDN.
4. **The player across pages.**
   **Recommended: it keeps playing as you move around**, with the slim bar at the bottom. Other
   option: playback stops when you leave the Media page.

## 7. Parts

- **73a** Rename, kinds (video, audio), Add ▾, bigger uploads, first frames, viewer, embeds in entries.
- **73b** Interactive files (html / zip), sandboxed serving and frame, embeds.
- **73c** Tags and playlists (`.frontier/media.json`), filters, playlist page, the player bar.
- **73d** AI tools and guide text; the Frontier skill update offered after deploy.

## As built (differences from the proposal)

- **Two library files, not one.** Tags are kept in `.frontier/media-tags.json` (keyed by path) and
  playlists in `.frontier/playlists.json` (keyed by id), as two library-file kinds. Each merges item
  by item, so a tag change and a playlist change never conflict, and each follows renames on publish.
- **Poster frames come from the browser** (`<video preload="metadata">` at 0.1 s). The server has no
  ffmpeg, so it makes no thumbnails for films.
- **`look_at_image` stays pictures only** for the same reason; it does not look at a film's first frame.
- **A page made from a .zip cannot be renamed yet.** It unpacks to `<Name>.site/` with its front page
  renamed `<Name>.html`, so `![[Name.html]]` finds it; delete removes the whole folder.
- **Renaming an unpublished upload** moves its tags and playlist places in the browser at once; a
  published file's rename moves them when published.
- Interactive pages are served from `/api/web/<token>/…` with a signed token valid for 12 hours, a
  CSP `sandbox allow-scripts allow-pointer-lock` and `default-src` limited to the page's own folder,
  and an iframe sandbox without `allow-same-origin`.
- Films and sounds are streamed with range requests (Safari needs them).
- Embeds: `![[Film.mp4]]` plays in place, `![[Sound.mp3]]` shows a sound row, `![[Page.html]]`
  shows the sandboxed page, `![[Playlist: Name]]` lists a playlist with Play all.
