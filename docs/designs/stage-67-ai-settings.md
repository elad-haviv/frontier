# Stage 67: AI settings in one place

Asked by Elad, 2026-12-12: "in settings group AI feature settings together".

## What's wrong today

AI settings are spread over three groups and two of them are tucked inside other sections:

| Setting | Where it lives today |
| --- | --- |
| AI keys (OpenRouter, OpenAI, Google, xAI, Anthropic) | This device › AI keys |
| Model per task (Proposing fields, Lore conversations, Character chats, Concept art) | You › AI models |
| Propose fields on each publish (on/off) | A checkbox under the Proposing fields row of AI models |
| Art styles (library, usual style) | Under the Concept art row of AI models, below the fold |
| Propose for a folder | You › Propose for a folder |
| AI apps (Claude/ChatGPT/Gemini connector) | You › AI apps |
| Spending and call log | You › Your AI spending |
| Fill from text (per type) | Types and dates, on each type |
| Coming: Voice conversations model (stage 66) | You › AI models, under Character chats |

"You" mixes account things (profile, signing in) with five AI rows, and the key that everything
depends on sits in a different group at the bottom. A new person has to find the key first and
the models second, in two places.

## Proposed design

A new rail group **AI**, between "You" and "This device", with six sections in the order you set
them up:

1. **AI keys** (tagged "this device"): the same page as today. Still opens with no connection.
2. **Models**: the task rows only. Voice conversations (stage 66) lands under Character chats.
   The Proposing fields row says "On each publish: on/off · Proposing fields settings"; the
   Concept art row says "Usual style: … · Art styles".
3. **Art styles**: today's art style cards, as their own section.
4. **Proposing fields**: the "On each publish" switch plus today's Propose for a folder run, with
   a pointer to Fill from text in Types and dates. Hidden for readers, as Propose for a folder is now.
5. **AI apps**: unchanged.
6. **Spending**: today's "Your AI spending", renamed since the group says AI.

"You" keeps Profile, Signing in and Keep going. "This device" keeps Offline copy. The group shows
inside and outside a project, like "You".

Addresses become `/settings/ai/keys`, `/settings/ai/models(/:task)`, `/settings/ai/art-styles`,
`/settings/ai/proposing`, `/settings/ai/apps`, `/settings/ai/spending`. Every old address
(`device/ai-keys`, `you/ai-models/...`, `you/folder-run`, `you/ai-apps`, `you/ai-spending`, and
the older `ai/providers` etc.) redirects, so links in errors, emails and bookmarks keep working.
The server's own links (error `where` fields) move to the new addresses too.

## Phone vs desktop

Desktop: the rail gains the AI group; the rail still shows a state line only for a problem ("No
key on this device"). Phone: the Settings list gains an AI card of six rows, each with its state
line (keys count, "All set", "On each publish", "$1.84 this month"), the same as today's rows.

## Empty states

With no key: AI keys shows "No key on this device" in red in the rail and list, as today; Models
rows say "Add an AI key to this device first."; Proposing fields keeps its switch and folder run
disabled with the same link. With no connection: only AI keys (and Offline copy) open, as today.

## Keyboard

Nothing new: the rail is links in tab order; the group heading is a heading for screen readers.

## Decisions

1. **How to group.** (a) An "AI" group in the Settings rail with six sections. (b) One "AI" page
   with tabs. (c) One long AI page. **Recommend (a)**: it matches how the rest of Settings works,
   keeps every address, and the phone list stays one tap per section.
2. **AI keys.** (a) First in the AI group, tagged "this device". (b) Stay under This device.
   **Recommend (a)**: the key is step one of every AI feature; the tag keeps it honest that keys
   stay in the browser.
3. **Art styles and the publish switch.** (a) Art styles gets its own section; the publish switch
   joins Propose for a folder in a "Proposing fields" section. (b) Leave them nested in Models.
   **Recommend (a)**: both are hard to find today, and Models becomes a plain list of tasks
   that the voice row slots into.
4. **Fill from text.** (a) Stays on each type in Types and dates, with a pointer from Proposing
   fields. (b) Move it to the AI group. **Recommend (a)**: it's about a type's fields and needs the
   type open.

## Other threads

Built on PR 63 (Character chats row). The voice thread's "Voice conversations" row goes into AI ›
Models under Character chats; its per-character voice stays on the character's profile.

## Approved

Elad approved the design with all four recommended decisions on 2026-12-12.
