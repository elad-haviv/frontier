/**
 * Stage 66: talking out loud with a character. The browser holds the call with the provider; these
 * routes start it (a token and the character's instructions), answer the character's look-ups,
 * save each exchange into the conversation with its lines checked, and log the call's cost.
 */
import {
  VaultPath,
  VoiceChoiceRequest,
  VoiceEndRequest,
  VoiceLookUpRequest,
  VoiceProvider,
  VoiceSessionRequest,
  VoiceTurnRequest,
  voiceModel,
} from "@frontier/schema";
import { z } from "zod";
import type { Services } from "../app.js";
import { personOf } from "../auth/session.js";
import { ApiError } from "../errors.js";
import type { RouteApp } from "../projects/facade.js";

const WithPath = <T extends z.ZodRawShape>(schema: z.ZodObject<T>) =>
  schema.extend({ path: VaultPath });

export function voiceRoutes(app: RouteApp, s: Services): void {
  app.post("/api/characters/voice/session", async (request) => {
    const { path, sample, free } = WithPath(VoiceSessionRequest).parse(request.body);
    return s.voice.session(path, sample?.voice, free ?? false);
  });

  app.get("/api/characters/voices", async (request) => {
    const { provider } = z.object({ provider: VoiceProvider }).parse(request.query);
    return s.voice.voices(provider);
  });

  /** What the character remembers about something that came up in the call. */
  app.post("/api/characters/voice/look-up", async (request) => {
    const { path, topic } = WithPath(VoiceLookUpRequest).parse(request.body);
    return s.characters.remember(path, topic);
  });

  /**
   * One exchange of a call, saved into the conversation as a typed one is: what the person said,
   * then the character's lines, each checked against the entries.
   */
  app.post("/api/characters/voice/turn", async (request) => {
    const {
      path,
      talk: id,
      said,
      answer,
      cut,
      at,
      free = false,
    } = WithPath(VoiceTurnRequest).parse(request.body);
    const me = personOf(request).id;
    const profile = await s.characters.profile(path);
    if (!profile) throw new ApiError("invalid", "Approve a profile for this character first.");
    const before = id ? await s.talks.get(me, id) : null;
    if (id && (!before || before.entry !== profile.entry)) {
      throw new ApiError("not_found", "That conversation is not there any more.");
    }
    const heard = said.trim();
    const spoken = answer.trim();
    if (heard === "" && spoken === "") throw new ApiError("invalid", "Nothing was said.");
    const lines = spoken === "" ? [] : await s.characters.checkSpoken(path, heard, spoken);
    const when = at ?? new Date().toISOString();
    const answered = new Date().toISOString();
    const talk = await s.talks.change(
      me,
      id ?? null,
      { entry: profile.entry, moment: profile.moment },
      (t) => ({
        ...t,
        updatedAt: answered,
        moment: profile.moment,
        free,
        lines: [
          ...t.lines,
          ...(heard === ""
            ? []
            : [{ who: "author" as const, text: heard, at: when, voice: true as const }]),
          ...lines.map((l, i) => ({
            who: "character" as const,
            ...l,
            at: answered,
            kept: false,
            voice: true as const,
            ...(free ? { free: true as const } : {}),
            ...(cut && i === lines.length - 1 ? { cut: true as const } : {}),
          })),
        ],
      }),
    );
    return { talk, lines };
  });

  /** The call is over: its length goes to the cost log, priced by the model's rate a minute. */
  app.post("/api/characters/voice/end", async (request) => {
    const { path, model, seconds } = WithPath(VoiceEndRequest).parse(request.body);
    const info = voiceModel(model);
    if (!info) throw new ApiError("invalid", "That is not a voice model Frontier knows.");
    if (seconds > 0) {
      await s.ai.logVoiceCall({
        model: info.id,
        provider: info.provider,
        usd: (seconds / 60) * info.usdPerMinute,
        seconds,
        entry: path,
      });
    }
    return { ok: true as const, usd: (seconds / 60) * info.usdPerMinute };
  });

  /** The voice the character speaks in with a provider; it is part of their profile (writers). */
  app.put("/api/characters/voice", async (request) => {
    const { path, provider, voice } = WithPath(VoiceChoiceRequest).parse(request.body);
    const result = await s.characters.chooseVoice(path, provider, voice);
    s.status.drafts(s.drafts.count(), 0);
    return result;
  });
}
