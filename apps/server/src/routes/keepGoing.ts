import type { FastifyRequest } from "fastify";
import type { RouteApp } from "../projects/facade.js";
import {
  AfterPublishRequest,
  type AfterPublishResponse,
  type FromHereResponse,
  LinkItRequest,
  type LinkItResponse,
  LinkItUndoRequest,
  MakeQuestionRequest,
  mapPath,
  PinOrderRequest,
  PinRequest,
  type PinsResponse,
  type QueueResponse,
  type QuestionResponse,
  RandomQuery,
  type RandomResponse,
  SparkRequest,
  type SparkResponse,
  SparkVoiceRequest,
  VaultPath,
  WhatsMissingRequest,
  type WhatsMissingResponse,
  type WeekResponse,
} from "@frontier/schema";
import { z } from "zod";
import type { Services } from "../app.js";
import { personOf } from "../auth/session.js";
import { answerWithWork } from "./sse.js";
import { whileAsked } from "./writing.js";

/** Minutes east of UTC, which decides what "today" is for the reader. */
const Tz = z.object({
  tz: z.coerce.number().int().min(-840).max(840).default(0),
});
const PathQuery = z.object({ path: VaultPath });

export function keepGoingRoutes(app: RouteApp, s: Services): void {
  const changed = () => s.status.drafts(s.drafts.count(), 0);

  /** Every list of Home's work queue, from the published index. */
  app.get("/api/keep-going/queue", async (): Promise<QueueResponse> => s.keepGoing.queue());

  /** This week's numbers and "on this day", from the library's saved versions. */
  app.get("/api/keep-going/week", async (request): Promise<WeekResponse> => {
    const { tz } = Tz.parse(request.query);
    return s.keepGoingHistory.weekAndOnThisDay(tz);
  });

  app.get("/api/keep-going/from-here", async (request): Promise<FromHereResponse> => {
    const { path } = PathQuery.parse(request.query);
    return s.keepGoing.fromHere(path);
  });

  app.post("/api/keep-going/link-it", async (request): Promise<LinkItResponse> => {
    const input = LinkItRequest.parse(request.body);
    const made = await s.keepGoing.linkIt(input);
    changed();
    return made;
  });

  app.post("/api/keep-going/link-it/undo", async (request) => {
    await s.keepGoing.undoLinkIt(LinkItUndoRequest.parse(request.body));
    return { ok: true as const };
  });

  app.get("/api/keep-going/random", async (request): Promise<RandomResponse> => {
    return s.keepGoing.randomEntry(RandomQuery.parse(request.query));
  });

  app.post("/api/keep-going/after-publish", async (request): Promise<AfterPublishResponse> => {
    const { paths } = AfterPublishRequest.parse(request.body);
    return s.keepGoing.afterPublish(paths);
  });

  // ---- AI --------------------------------------------------------------------------------

  /** The entries an entry implies and the questions it leaves open. Nothing is saved. */
  app.post(
    "/api/keep-going/whats-missing",
    async (request, reply): Promise<WhatsMissingResponse> => {
      const { path } = WhatsMissingRequest.parse(request.body);
      return s.keepGoingAi.whatsMissing(path, { signal: whileAsked(reply) });
    },
  );

  /** The same, telling the work as it happens (stage 85): `work` events, then `done` or `error`. */
  app.post("/api/keep-going/whats-missing/stream", async (request, reply) => {
    const { path } = WhatsMissingRequest.parse(request.body);
    // Refused as a plain error while it still can be.
    await s.drafter.model();
    await answerWithWork(app.log, reply, (o) => s.keepGoingAi.whatsMissing(path, o));
  });

  /** Today's question, if one was made. Never makes one. */
  app.get("/api/keep-going/question", async (request): Promise<QuestionResponse> => {
    const { tz } = Tz.parse(request.query);
    return { question: await s.keepGoingAi.today(personOf(request).id, tz) };
  });

  /** Makes today's question, or another one in its place. */
  app.post("/api/keep-going/question", async (request, reply): Promise<QuestionResponse> => {
    const { another, tz } = MakeQuestionRequest.parse(request.body ?? {});
    const question = await s.keepGoingAi.ask(personOf(request).id, tz ?? 0, another === true, {
      signal: whileAsked(reply),
    });
    return { question };
  });

  // ---- The spark (stage 75) ---------------------------------------------------------------

  /** One spark for the top of Home, from the kinds the person has on. */
  app.post("/api/keep-going/spark", async (request): Promise<SparkResponse> => {
    const { tz, not, after } = SparkRequest.parse(request.body ?? {});
    const person = personOf(request).id;
    const { spark: settings } = (await s.settings.ofPerson(person)).keepGoing;
    const spark = await s.sparks.pick({ person, settings, tz, not, after });
    return { spark, startWriting: settings.startWriting };
  });

  /** Writes today's note from a character, for a spark that waits to be asked. */
  app.post("/api/keep-going/spark/voice", async (request): Promise<SparkResponse> => {
    const { path, tz } = SparkVoiceRequest.parse(request.body ?? {});
    const person = personOf(request).id;
    const kept = await s.sparks.write(person, tz, path);
    return { spark: s.sparks.voiceSpark(kept) };
  });

  // ---- Pins ------------------------------------------------------------------------------

  const pins = (request: FastifyRequest): Promise<PinsResponse> =>
    s.pins.list(
      personOf(request).id,
      (path) => s.keepGoing.titleOf(path),
      (path) => s.keepGoing.wordsOf(path),
      async (id) => (await s.maps.get(id))?.map.title ?? id,
    );
  /** What a pin request names, as the list keeps it: an entry's path, or a map's file (stage 39). */
  const keyOf = (body: unknown): string => {
    const pin = PinRequest.parse(body);
    return "map" in pin ? mapPath(pin.map) : pin.path;
  };

  app.get("/api/pins", async (request): Promise<PinsResponse> => pins(request));

  app.post("/api/pins", async (request): Promise<PinsResponse> => {
    await s.pins.add(personOf(request).id, keyOf(request.body));
    return pins(request);
  });

  app.delete("/api/pins", async (request): Promise<PinsResponse> => {
    await s.pins.remove(personOf(request).id, keyOf(request.query));
    return pins(request);
  });

  app.put("/api/pins", async (request): Promise<PinsResponse> => {
    await s.pins.reorder(personOf(request).id, PinOrderRequest.parse(request.body).paths);
    return pins(request);
  });
}
