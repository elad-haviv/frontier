/**
 * Access tokens for AI apps (stage 62): short-lived signed tokens that name a connection and the
 * epoch of its access. Nothing is stored for them: a token whose connection is gone, or whose
 * access changed since (a new epoch), is refused when it is used.
 */
import { createHmac } from "node:crypto";
import { jwtVerify, SignJWT } from "jose";

/** How long an access token lasts. */
export const ACCESS_SECONDS = 60 * 60;

export interface AccessClaims {
  connection: string;
  epoch: number;
}

export class AccessTokens {
  private readonly key: Uint8Array;

  constructor(
    sessionKey: Buffer,
    private readonly issuer: string,
    private readonly audience: string,
  ) {
    // A key of its own, made from the session key, so a token can never pass for a session.
    this.key = createHmac("sha256", sessionKey).update("frontier ai-apps access").digest();
  }

  async make(claims: AccessClaims): Promise<string> {
    return new SignJWT({ ep: claims.epoch })
      .setProtectedHeader({ alg: "HS256", typ: "at+jwt" })
      .setSubject(claims.connection)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_SECONDS}s`)
      .sign(this.key);
  }

  /** The claims of a valid token, or null. */
  async read(token: string): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: this.issuer,
        audience: this.audience,
        algorithms: ["HS256"],
        typ: "at+jwt",
      });
      if (typeof payload.sub !== "string" || typeof payload.ep !== "number") return null;
      return { connection: payload.sub, epoch: payload.ep };
    } catch {
      return null;
    }
  }
}
