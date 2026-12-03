# FW-10: Constellations from the world's peoples

Status: **approved and built** (first release). The owner asked: "'Whose constellations' needs
peoples added by hand. Fill it from the peoples of the world's history." Round 1 was a proposal;
the owner answered "Consider concerns and implement". This page describes what was built and what
is left for later.

## What was wrong

The sky stage's "Whose constellations" list held only "The people of this world" and the peoples the
author typed in. The History (Civilisations) already makes the world's peoples, so the author had to
add them again by hand. "Make again" also did not say whose figures it made, and the "Make a first
set from the seed" the empty message promised did not exist for any people but the first.

## The design

- **The list fills itself** from the peoples of the world's History, under the group "From this
  world's history", each with its count: "Oskavi (4)", "Tharen (none yet)". It is a plain native
  `select` with `optgroup`s.
- **Added by you**: peoples the author added by hand stay in their own group.
- **Shared by all peoples** (was "The people of this world"): the first entry, with a line saying
  what it is: the set every people knows. The top "Make again" remakes this set only.
- **A people with no constellations** has "Make a first set for Tharen". A people with some has
  "Make again for Tharen". Each button changes only that people's figures.
- **The sky seen from the world** lists only peoples that have constellations.
- **No peoples known**: if the world is not built yet, or a saved world was just opened (the
  History is not saved, so its peoples are absent until the world is built again), a note says
  "Build the world to list its peoples." While the full-size History is still being worked out the
  note says the peoples are listed when it is done. Sets already made are listed under the names
  they were given, and are never called kept while the peoples are unknown.
- **Kept from an earlier history**: if the History is run again and a people is no longer in it,
  its constellations stay under this group, marked "kept", with a line saying nothing is deleted.
  A kept people with no constellations left is not listed.
- Not built: "Give them to another people", a custom list, calendars, holidays, AI suggestions.

## Decisions as approved

1. Peoples, not cultures.
2. The list follows the History live: nothing to press, nothing stale.
3. "Make a first set" is in this round.
4. Later, in this order: calendars, holidays and constellations in calendars, AI suggestions,
   other worlds' skies.

## Concerns and how they were handled

- **Peoples are not saved.** A set that belongs to a people of the History is stored as a sky
  culture with that people's feature id and a copy of its name (`people: { id, name }`), never its
  place in the list. It is matched to the History again each time the screen reads it.
- **A moved homeland made a new people.** A people's feature id comes from where its homeland lies,
  so a change earlier in the pipeline (a sea level, say) gives the same people a new id. Checked on
  a real world: the ids of most peoples changed while the names stayed. So the match goes from the
  strongest sign to the weakest, and each people is taken at most once:
  1. the same id and the same name: unchanged;
  2. the same name (ignoring case and spacing), when only one set and one people carry it: the
     homeland moved;
  3. the same id: the people was renamed but did not move.
  A set that matches none of these is "kept". Names win over ids because the id is the thing that
  moves. A name carried twice is not guessed at. The stored id and name are brought up to date when
  the author makes or adds something for that people. Not covered: a people that both moved and was
  renamed, or a later-arising people that the History no longer makes; their sets are kept, not
  matched.
- **"Make a first set" must not wipe others.** The generator now makes one people's set at a time:
  it replaces only that people's own seed-made figures, keeps its hand-drawn and locked ones and
  every other people's constellations. Each people has its own rng from the seed and its name (and
  its own roll for "Make again"), so the same people gets the same figures every time and two
  peoples differ. The shared set's rng is as it was.
- **The sky must never make the History out of date.** No stage reads the space level, so a change
  to the sky cannot mark Civilisations or any stage out of date. A test asserts it for every
  registered stage.

## What is later

Calendars of each culture, holidays and constellations in calendars, an AI suggestion from each
people's myths, and the sky as seen from other worlds of the neighbourhood.
