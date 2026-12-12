# Stage 66: Talk out loud with a character (live voice)

- **Status:** Approved 2026-12-12 and built (see "As built" at the end).
- **Mockup:** `stage-66-voice-chat.html` (desktop and phone, every state is clickable).
- Builds on [stage 65](stage-65-character-chat.md): same page, same conversation, same first-person prompt.

## 1. What's missing today

- You can only type to a character. There is no way to speak to them and hear them answer.
- The text models go through OpenRouter, which has no live (speech in, speech out) models. Live voice
  needs a provider that streams audio both ways, and a key for it.
- A character has no voice of their own, so even a read-aloud answer would sound the same for everyone.

## 2. Which models can do it (checked 2026-12-12)

All three are providers Frontier already takes keys for, so nothing new to set up beyond a key.

| Provider | Model | Rough cost | Notes |
|---|---|---|---|
| Google | Gemini 4 Live (`gemini-4-live`, preview since 2 Dec) or Gemini 3.8 Live | about 2¢ a minute | Cheapest by far. Hundreds of voices. Browser connects by WebSocket with a short-lived token. |
| OpenAI | `gpt-realtime-2.1` (and `-mini`) | about 8–10¢ a minute (mini about 3¢) | Best at acting a voice ("old, tired, wary"). WebRTC from the browser with a short-lived client secret. `gpt-realtime` (v1) retires 20 Jan 2027, so we skip it. |
| xAI | `grok-voice-3.0` | per-minute, listed by xAI | Speaks the same protocol as OpenAI, so it comes almost free once OpenAI works. |

Costs are estimates from published per-token rates; the page shows them as "about".

**How your key stays safe.** Your key still lives only in your browser. When you start a call,
the browser sends it to Frontier the way it does today; the server builds the character's
instructions (profile, moment, entries), asks the provider for a one-use token that is good for one
minute to start and locked to that model and those instructions, and forgets the key. The browser
then talks to the provider directly with that token. **Your voice never passes through Frontier's
server**. With OpenAI the instructions are locked into the token. Google and xAI tokens can't carry
them, so the browser receives the instructions and sends them in the call's first message; they
hold only entries the person on the call can already read (the server builds them with that
person's access).

## 3. The design

**Starting a call.** In the Talk box, a round **microphone** button sits beside "Say it". Pressing it
turns the box into the **voice bar**. Nothing else on the page moves: the conversation stays where it is.

**The voice bar** (replaces the box while the call is on):
- The character's picture with a ring that moves with whoever is speaking: rust when they speak,
  ink when you do.
- A state line: "Connecting…", "Listening", "You're speaking", "Shade is speaking", "Shade is
  remembering…" (looking up an entry).
- The call clock and rough cost: "2:14 · about 5¢".
- Buttons: **Mute** (M), **Hold to talk** toggle, **End** (Esc, rust filled pill).

**The conversation while you talk.** Both sides are written down live, in the same thread as
typed lines:
- Your words appear as your usual rust bubble, with a small microphone mark, filling in as you speak.
- Their words stream into their usual card as they say them.
- When a turn ends, each line is checked against the entries, as in text chat, and gets its source
  chip or **Improvised**.
- If you talk over them, they stop (as in a real conversation) and the cut-off line is marked "cut off".
- You can still type during a call. A typed line is sent into the call and they answer aloud.

**Ending.** "End" closes the call. A small divider says "Voice call · 4 min · about 9¢". The
transcript is already saved in the conversation, so you can scroll, add lines to the entry, or keep
typing. Leaving the page also ends the call.

**The character's voice.** The profile gets a **Voice** row: the voice name, a ▶ to hear a sample in
their own words, and "Change". When a profile is first made, Frontier suggests a voice from how they
speak (age, manner). A voice is for one provider; if you switch providers, the profile picks the
nearest voice and says so.

**Settings.** Under Settings › You › AI models, a new row **Voice conversations** sits right below
"Character chats". Its picker lists only live voice models from providers you have a key for. With
none, the row says "Needs a Google, OpenAI or xAI key. OpenRouter can't do live voice." with
"Add a key".

**Empty and error states.**
- *No voice key:* the microphone still shows; pressing it opens a small popover with the sentence
  above and "Add a key".
- *Microphone blocked:* a card in the bar: "Frontier can't hear you. Allow the microphone for this
  site in your browser, then try again."
- *Call dropped:* "The call dropped. What was said is kept." with **Call again**.
- *No profile yet:* as today, the box asks to approve a profile first; the mic is greyed with the same reason.
- *Long calls:* Gemini sessions reconnect quietly every 10 minutes; you see nothing. A gentle note
  after 30 minutes shows the running cost.

**Phone.** The voice bar sits at the bottom above the safe area, full width, buttons 48 px. The screen
stays awake during the call. Earpiece or speaker follows the phone. Hold to talk is a big button
you press with your thumb.

**Keyboard and screen readers.** The mic button is reachable by Tab; M mutes, Esc ends, Space holds to
talk when that mode is on. The state line is a polite live region ("Shade is speaking", "Listening"),
announced on change only. Reduced motion stops the ring's movement; the state words still change.

**Readers.** Like typed chat, a reader can talk with a character using their own key.

## 3a. Where the voice list comes from

Each provider is handled its own way, behind one Frontier call, `GET /api/ai/voices?provider=…`,
which uses your key the same way every other AI call does.

| Provider | How Frontier gets the list | What it includes |
|---|---|---|
| Google | Asks Google: `GET /v1beta/voices` | The prebuilt voices plus any custom voices on your Google account. It can filter by gender, pitch and persona, which helps with suggestions. |
| xAI | Asks xAI: `GET /v1/tts/voices` | The built-in voices plus your custom ones. |
| OpenAI | No list call exists, so Frontier keeps the list in its code (13 voices today, with marin and cedar the best for realtime) | If OpenAI rejects a voice name, its error lists the voices it accepts. Frontier reads that, uses it as the new list, and logs it so the list in the code gets updated. |

- **Staying current:** a list that came from a provider is kept for a day, so a new voice shows up by the next day. A voice that disappears falls back to the suggested one, with a note on the profile.
- **Descriptions:** the lists give names, not how the voices sound. Frontier keeps a short note per known voice ("low, unhurried"). A voice it doesn't know yet shows with its name only, and its sample.
- **Samples:** no provider gives a sample file in its list. Pressing ▶ asks the same provider to say one short line in that voice, using the character's own words when the profile has them ("I remember the bells."). That costs a small fraction of a cent. The browser keeps the clip (per voice and line, on that device), so each sample is made only once.
- **The suggested voice:** picked from the list using the profile's "How they speak" traits and the provider's filters (Google) or Frontier's notes (OpenAI, xAI). You can change it.

## 4. Under the hood

- `POST /api/characters/voice/session` builds the voice instructions and the entries (the same as
  `say`, before the moment) and returns `{ provider, model, token, voice, expiresAt }`.
  Google: `auth_tokens` with `liveConnectConstraints`. OpenAI and xAI: `realtime/client_secrets`.
- The voice instructions are the stage 65 first-person prompt, adapted for speech: speak as yourself,
  short spoken sentences, no citations or entry names read aloud, no stage directions, stay at the moment.
- The page has one small adapter per protocol (Gemini Live WebSocket; OpenAI-style for OpenAI and xAI),
  both giving the same events: who is speaking, transcript pieces, audio level, turn done.
- After each turn, the browser posts the transcript to `POST /api/characters/voice/turn`, which checks
  the lines (`checked()`, as in text) and saves them to the conversation with `voice: true`.
- Look-ups mid-call: the model gets one tool, `look_up(topic)`; the browser forwards it to the server,
  which answers only from entries the person can read and that fit the moment.
- New task `voice` in the model choices; cost logged as estimated per minute.

## 5. Decisions

1. **Which providers in the first build?** *Recommended: Google and OpenAI, with xAI included since it
   shares OpenAI's protocol.* Alternative: Google only first (cheapest, smallest build).
2. **Hands-free or push-to-talk by default?** *Recommended: hands-free* (they notice when you stop, and
   you can interrupt), with a Hold to talk toggle in the bar for noisy rooms. Alternative: push-to-talk only.
3. **Can they look up entries during the call?** *Recommended: yes*, through one look-up tool (a short
   "remembering…" pause). Alternative: they know only the entries picked when the call starts.
4. **A voice per character?** *Recommended: yes, chosen on the profile*, with a suggested voice and a
   sample. Alternative: one voice for every character, set in Settings.


## As built (2026-12-12)

Approved by Elad on 2026-12-12 with all four recommendations: Google, OpenAI and xAI; hands-free
with a Hold to talk button; look-ups during calls; a voice per character kept on the profile.
Screenshots: [shots/stage-66/](shots/stage-66/).

Differences from the plan above:

- **Instructions in the browser for Google and xAI.** Their tokens can't hold the instructions, so
  the session response carries them. They are built with the caller's own access, so no hidden
  entry leaks. OpenAI's client secret still locks them in.
- **No key.** Pressing the microphone without a Google, OpenAI or xAI key opens the app's existing
  "add a key" dialog. Closing it leaves a problem bar ("Voice needs a live voice key.") with Add a
  key and Close.
- **Checking.** After each exchange the browser posts both sides to `POST
  /api/characters/voice/turn`; the server splits the answer into lines and checks them with the
  extraction model (or the conversation model). If the check fails, the lines are saved and marked
  "Not checked" instead of being lost.
- **Cost.** `POST /api/characters/voice/end` logs the call as task "voice" with an estimated cost
  (length × the model's rate per minute), and the conversation shows "Voice call ended · 3:12 ·
  about 7¢".
- **Samples.** Google and xAI samples are made through a short sample session and cached in the
  browser (IndexedDB). OpenAI samples are made the same way but are not cached yet.
- **Settings.** The "Voice conversations" row sits under Character chats in AI models, with the
  suggested model and "Use the suggestion".
- **Test seam.** `window.__frontierVoiceLink` lets the e2e tests stand in for the provider
  (`apps/web/e2e/voicecall.spec.ts`).
