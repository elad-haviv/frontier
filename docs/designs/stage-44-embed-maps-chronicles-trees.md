# Stage 44: embed maps, chronicles and relationships in entries with normal links

- **For:** Elad Haviv. **Status:** approved by Elad on 2026-12-07 with the recommended decisions; built.
- **Board card:** F-40
- **Mockup:** stage-44-embed-maps-chronicles-trees.html (in the project's next-up folder).

## What's wrong today

1. **An entry can't show a map, a timeline or a family tree.** Maps, chronicles and relationship
   sets live in Frontier's own files, not in the vault. The only thing an entry can do is say their
   name in words, so Mira's page can't show where Ezob is, or how she sits in the Vale family.
2. **`![[…]]` only means "picture".** A name that is not a picture or a note shows as a broken link.
3. **The link picker (after `[[`) offers only entries.**

## The design

**Same syntax as pictures and notes.** In the text of an entry:

- `![[Ezob and the Salt Marches]]` shows that map in the page, like a picture does.
- `[[Ezob and the Salt Marches]]` is a normal link that opens the map (with a small map icon, as
  entry links are drawn today). Same for a chronicle and for a relationship set.
- `![[Name|480]]` sets the width, as for pictures.

Nothing new to learn and nothing hidden in the file: Obsidian users see the same `![[…]]` text.

**What each embed draws** (read only, drawn live from the saved file, in the paper look):

| Kind | Draws | Footer |
| --- | --- | --- |
| Map | The map as its page opens: its layers, markers and names, at the map's year | "As of year N" when the map is in time |
| Chronicle | The lanes and spans of the chronicle, the main one when the name is "Main history" | its time range |
| Trees | The tree around the people in view, at most about 12 cards | "4 of 11 people shown", **Show the whole tree** |

Each embed is a card: a small kind label, the title, an **Open ↗** button, and the picture. Clicking
the picture also opens it. Nothing pans, zooms or edits inside the page (the page keeps scrolling
under a finger), so a read can't change a map.

**Phone.** The card is the width of the text. A chronicle is wider than a phone, so it slides
sideways inside its card; tapping opens the full page.

**Writing.** While you write, an embed is a one-line chip with the kind icon and the name; the
`![[…]]` text shows when the cursor is on it. After `[[` or `![[` the picker lists entries, pictures,
**Maps**, **Chronicles** and **Trees** under headings, each row marked with its kind.
Choosing one writes `![[Name]]` after `![[` and `[[Name]]` after `[[`.

**Same name in two places.** A note, picture or map can share a name. A note wins (as today).
`![[map:Ezob]]`, `![[chronicle:Main history]]` and `![[tree:The Vale family]]` name the kind; the
picker writes the prefix only when the name would be ambiguous.

**Missing, hidden, offline.** A name that matches nothing shows a dashed card ("Map "Old Harbour"
not found") with a way to pick another. A reader who may not see that map sees "A map you cannot see
here" and never its title. Offline, a map not yet on this device shows its title and "needs a
connection"; ones already on the device draw as usual.

**Renames.** Renaming a map, chronicle or relationship set rewrites the `[[…]]` and `![[…]]`
that name it, as renaming an entry does.

**Exports and Ask.** Web, Word and PDF exports show the name as words for now (the same as an
unshared entry), with a note in the export; a picture of the map in exports is a follow-up. Ask,
search and the graph treat an embed as a link to a map, chronicle or relationship set; the graph
doesn't draw them.

**Keyboard.** The card's Open button and the picture are in the tab order; Enter opens. The picker
works with the keyboard as the entry picker does. Each card has a label that names its kind and title.

## Decisions to make

1. **Look only, or explorable?** *Recommended: look only.* Click or tap opens the real page. The
   alternative (zoom and pan inside the card) fights the page's own scrolling on a phone.
2. **Same name in two places.** *Recommended: a note wins, with `map:` / `chronicle:` / `tree:`
   prefixes to choose, written by the picker only when needed.* The alternative is to always
   write the prefix, which is noisier in the text.
3. **Which people show in a relationship embed.** *Recommended: the people the entry is about
   (the people who link to it or are linked from it) and their close family, up to about 12, with
   "Show the whole tree".* The alternative is the whole tree always, which for a big family is
   unreadable on a phone.
4. **Exports.** *Recommended: names as words in this stage;* a picture of the map in exports later.

## Not in this stage

Editing inside an embed; embedding one layer or one span; embedding a note's text inside another
note (`![[Entry]]` stays a link); map pictures in exports.

## As built

- The third kind is the **tree** (Trees page), written `![[tree:Name]]`; the app says "Trees".
- Names are matched in the browser against the maps, chronicles and trees lists
  (`render/things.ts`), after the server has failed to find a note or picture of that name.
- A tree embed shows as many generations as fit in 12 people (not the people the entry is about).
- Not built yet: renaming a map, chronicle or tree does not rewrite links that name it; Keep going
  and the "not written yet" lists still count a plain `[[Map name]]` link as a missing entry.
