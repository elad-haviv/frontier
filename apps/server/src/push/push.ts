/**
 * Notifications (stage 69): the devices each person asked to be told on, and sending to them.
 *
 * One file in the server's state folder holds the devices and the server's own VAPID keys, made
 * the first time they are needed so no setting is required (`VAPID_PUBLIC_KEY` and
 * `VAPID_PRIVATE_KEY` take their place when both are set). A device is a browser's push
 * subscription: the push service's address and the keys a message to it is sealed with.
 */
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import webpush from "web-push";
import { z } from "zod";
import type { StateFiles } from "../state/files.js";

const Device = z.object({
  id: z.string(),
  personId: z.string(),
  endpoint: z.string(),
  keys: z.object({ p256dh: z.string(), auth: z.string() }),
  /** What the person sees it as: "iPhone · Home Screen app", "Chrome on Mac". */
  label: z.string(),
  addedAt: z.string(),
  /** Told when a character answers (stage 69). */
  replies: z.boolean().default(true),
  /** The notification says what was said; without, only who answered. */
  showText: z.boolean().default(true),
});
export type PushDevice = z.infer<typeof Device>;

const Vapid = z.object({ publicKey: z.string(), privateKey: z.string() });
type Vapid = z.infer<typeof Vapid>;

const PushFile = z.object({
  version: z.literal(1).default(1),
  vapid: Vapid.nullable().default(null),
  devices: z.array(Device).default([]),
});
type PushFile = z.infer<typeof PushFile>;

/** At most this many devices a person; the oldest goes when another is added. */
const MOST_DEVICES = 20;

/** What a notification says and where tapping it goes. */
export interface PushMessage {
  title: string;
  body: string;
  /** The page to open, an address on this server: `/p/<slug>/talk/...`. */
  url: string;
  /** A newer notification with the same tag takes the place of the older. */
  tag: string;
}

export interface PushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/** Sends one sealed message; answers the push service's status code. Tests put a fake here. */
export type PushSender = (
  to: PushSubscription,
  payload: string,
  vapid: Vapid & { subject: string },
) => Promise<number>;

const webPushSender: PushSender = async (to, payload, vapid) => {
  try {
    const res = await webpush.sendNotification(to, payload, {
      vapidDetails: vapid,
      TTL: 60 * 60,
      urgency: "high",
      timeout: 10_000,
    });
    return res.statusCode;
  } catch (err) {
    if (err instanceof webpush.WebPushError) return err.statusCode;
    throw err;
  }
};

/** A push service address must be https; the browsers' own services are all on the public web. */
export const isPushEndpoint = (s: string): boolean => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && u.username === "" && u.password === "";
  } catch {
    return false;
  }
};

export class Push {
  private readonly path: string;
  private held: PushFile | null = null;
  private turn: Promise<unknown> = Promise.resolve();
  /** Replaced in tests. */
  sender: PushSender = webPushSender;

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
    private readonly options: {
      publicUrl: string;
      /** Keys from the environment, used in place of the server's own. */
      vapid?: Vapid | null;
      now?: () => Date;
      log?: (message: string, err?: unknown) => void;
    },
  ) {
    this.path = join(stateDir, "push.json");
  }

  private async read(): Promise<PushFile> {
    if (!this.held) {
      this.held = (await this.files.readJson(this.path, PushFile)) ?? PushFile.parse({});
    }
    return this.held;
  }

  private change<T>(work: (file: PushFile) => T): Promise<T> {
    const next = this.turn.then(async () => {
      const file = await this.read();
      const result = work(file);
      await this.files.writeJson(this.path, file);
      return result;
    });
    this.turn = next.catch(() => undefined);
    return next;
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }

  /** The keys messages are signed with: the environment's, or the server's own, made once. */
  async vapid(): Promise<Vapid> {
    if (this.options.vapid) return this.options.vapid;
    const held = (await this.read()).vapid;
    if (held) return held;
    return this.change((file) => {
      file.vapid ??= webpush.generateVAPIDKeys();
      return file.vapid;
    });
  }

  /** Who the push services may contact about this server: its own https address. */
  private subject(): string {
    const url = this.options.publicUrl;
    return url.startsWith("https://") ? url : "mailto:frontier@example.invalid";
  }

  async devices(personId: string): Promise<PushDevice[]> {
    return (await this.read()).devices
      .filter((d) => d.personId === personId)
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  }

  /**
   * Adds this browser for the person, or finds it again by its push address (its keys may have
   * changed). A browser someone else signed in on before is now this person's.
   */
  add(personId: string, sub: PushSubscription, label: string): Promise<PushDevice> {
    return this.change((file) => {
      const known = file.devices.find((d) => d.endpoint === sub.endpoint);
      if (known) {
        if (known.personId !== personId) {
          known.personId = personId;
          known.addedAt = this.now().toISOString();
          known.replies = true;
          known.showText = true;
        }
        known.keys = sub.keys;
        known.label = label;
        return { ...known };
      }
      const device: PushDevice = {
        id: randomBytes(9).toString("base64url"),
        personId,
        endpoint: sub.endpoint,
        keys: sub.keys,
        label,
        addedAt: this.now().toISOString(),
        replies: true,
        showText: true,
      };
      file.devices.push(device);
      const mine = file.devices
        .filter((d) => d.personId === personId)
        .sort((a, b) => a.addedAt.localeCompare(b.addedAt));
      const drop = new Set(mine.slice(0, Math.max(0, mine.length - MOST_DEVICES)).map((d) => d.id));
      file.devices = file.devices.filter((d) => !drop.has(d.id));
      return { ...device };
    });
  }

  update(
    personId: string,
    id: string,
    patch: { replies?: boolean | undefined; showText?: boolean | undefined },
  ): Promise<PushDevice | null> {
    return this.change((file) => {
      const d = file.devices.find((x) => x.id === id && x.personId === personId);
      if (!d) return null;
      if (patch.replies !== undefined) d.replies = patch.replies;
      if (patch.showText !== undefined) d.showText = patch.showText;
      return { ...d };
    });
  }

  remove(personId: string, id: string): Promise<boolean> {
    return this.change((file) => {
      const before = file.devices.length;
      file.devices = file.devices.filter((d) => !(d.id === id && d.personId === personId));
      return file.devices.length < before;
    });
  }

  /**
   * Sends a message to the person's devices that want this kind. A device the push service says is
   * gone (404, 410) is forgotten. Never throws: a notification that does not go is not an error of
   * what it tells about. Answers how many were accepted.
   */
  async send(
    personId: string,
    message: PushMessage,
    o: { kind: "replies" | "test"; only?: string; hidden?: string } = { kind: "replies" },
  ): Promise<number> {
    try {
      const to = (await this.devices(personId)).filter(
        (d) => (o.only === undefined || d.id === o.only) && (o.kind === "test" || d.replies),
      );
      if (to.length === 0) return 0;
      const vapid = { ...(await this.vapid()), subject: this.subject() };
      let sent = 0;
      await Promise.all(
        to.map(async (d) => {
          const body = d.showText || o.hidden === undefined ? message.body : o.hidden;
          try {
            const status = await this.sender(
              { endpoint: d.endpoint, keys: d.keys },
              JSON.stringify({ ...message, body }),
              vapid,
            );
            if (status === 404 || status === 410) await this.remove(personId, d.id);
            else if (status >= 200 && status < 300) sent++;
            else this.options.log?.(`A notification was refused (${status}).`);
          } catch (err) {
            this.options.log?.("A notification could not be sent.", err);
          }
        }),
      );
      return sent;
    } catch (err) {
      this.options.log?.("Notifications could not be sent.", err);
      return 0;
    }
  }
}

/** The text a notification shows of what was said: the first lines, cut at a word. */
export function preview(lines: string[], most = 180): string {
  const all = lines.join(" ").replace(/\s+/g, " ").trim();
  if (all.length <= most) return all;
  const cut = all.slice(0, most);
  const at = cut.lastIndexOf(" ");
  return `${(at > most * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, "")}…`;
}
