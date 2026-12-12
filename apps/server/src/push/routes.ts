/**
 * The person's notification devices (stage 69). Settings › This device › Notifications and the
 * Talk page's offer use these; the person's own devices only.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { personOf } from "../auth/session.js";
import { ApiError } from "../errors.js";
import type { Server } from "../server.js";
import { isPushEndpoint, type PushDevice } from "./push.js";

const Subscription = z.object({
  endpoint: z.string().max(2000).refine(isPushEndpoint, "Not a push service address."),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
  label: z.string().trim().max(80).default("A browser"),
});
const Id = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{6,32}$/) });
const Patch = z
  .object({ replies: z.boolean().optional(), showText: z.boolean().optional() })
  .strict();

/** A device as its owner sees it: never the push address or keys. */
const shown = ({ id, label, addedAt, replies, showText }: PushDevice) => ({
  id,
  label,
  addedAt,
  replies,
  showText,
});

export function pushRoutes(app: FastifyInstance, s: Server): void {
  app.get("/api/push", async (request) => {
    const me = personOf(request).id;
    return {
      key: (await s.push.vapid()).publicKey,
      devices: (await s.push.devices(me)).map(shown),
    };
  });

  /** This browser, added or found again by its push address. */
  app.post("/api/push/devices", async (request) => {
    const { endpoint, keys, label } = Subscription.parse(request.body);
    const device = await s.push.add(personOf(request).id, { endpoint, keys }, label || "A browser");
    return { device: shown(device) };
  });

  app.patch("/api/push/devices/:id", async (request) => {
    const { id } = Id.parse(request.params);
    const device = await s.push.update(personOf(request).id, id, Patch.parse(request.body));
    if (!device) throw new ApiError("not_found", "That device is not there any more.");
    return { device: shown(device) };
  });

  app.delete("/api/push/devices/:id", async (request) => {
    const { id } = Id.parse(request.params);
    await s.push.remove(personOf(request).id, id);
    return { ok: true as const };
  });

  app.post("/api/push/devices/:id/test", async (request) => {
    const { id } = Id.parse(request.params);
    const me = personOf(request).id;
    if (!(await s.push.devices(me)).some((d) => d.id === id)) {
      throw new ApiError("not_found", "That device is not there any more.");
    }
    const sent = await s.push.send(
      me,
      {
        title: "Frontier",
        body: "Notifications work on this device.",
        url: "/settings/device/notifications",
        tag: "test",
      },
      { kind: "test", only: id },
    );
    if (sent === 0) {
      throw new ApiError(
        "notify_failed",
        "The notification could not be sent. Turn notifications off and on again on this device.",
      );
    }
    return { ok: true as const };
  });
}
