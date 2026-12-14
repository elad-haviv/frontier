/**
 * The address an interactive page is shown at (stage 73): `/api/web/<token>/<file>`. The token
 * says which project, which page (one HTML file, or a bundle's folder), whose unsaved changes it
 * may show and until when; it is signed with a key made from the session key, so it cannot be
 * made or changed in the browser. The page itself runs sandboxed in its own opaque origin and so
 * never has the person's cookie: the token is the only thing that lets its files load.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const Payload = z.object({
  /** The project's id. */
  p: z.string(),
  /** The page's file, or for a bundle its folder (ending `.site`). */
  s: z.string(),
  /** Whether `s` is a bundle's folder. */
  f: z.boolean(),
  /** The person, whose unsaved upload may be shown; null: the saved library only. */
  u: z.string().nullable(),
  /** When it stops working, in seconds since 1970. */
  e: z.number(),
});
export type WebPageToken = z.infer<typeof Payload>;

/** How long an address works: long enough for a long session with the page open. */
export const WEB_TOKEN_SECONDS = 12 * 60 * 60;

const keyOf = (sessionKey: Buffer) =>
  createHmac("sha256", sessionKey).update("frontier interactive pages").digest();

const sign = (key: Buffer, body: string) =>
  createHmac("sha256", key).update(body).digest("base64url");

export function makeWebToken(
  sessionKey: Buffer,
  payload: Omit<WebPageToken, "e">,
  now = Date.now(),
): string {
  const body = Buffer.from(
    JSON.stringify({ ...payload, e: Math.floor(now / 1000) + WEB_TOKEN_SECONDS }),
  ).toString("base64url");
  return `${body}.${sign(keyOf(sessionKey), body)}`;
}

/** The token's payload, or null when it is not one this server signed or it has run out. */
export function readWebToken(
  sessionKey: Buffer,
  token: string,
  now = Date.now(),
): WebPageToken | null {
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) return null;
  const want = Buffer.from(sign(keyOf(sessionKey), body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const parsed = Payload.safeParse(JSON.parse(Buffer.from(body, "base64url").toString("utf8")));
    if (!parsed.success) return null;
    if (parsed.data.e * 1000 < now) return null;
    return parsed.data;
  } catch {
    return null;
  }
}
