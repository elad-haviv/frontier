/**
 * A map is saved whole, and a detailed one is many megabytes of numbers (stage 59). Its save may
 * be sent compressed with gzip, and may be up to `MAP_BODY_LIMIT` bytes once unpacked: Fastify
 * counts the limit on what it reads after this hook, so a small packed body cannot unpack into an
 * endless one.
 */
import { createGunzip } from "node:zlib";
import type { FastifyReply, FastifyRequest } from "fastify";
import { ApiError } from "../errors.js";

/** The most a map's save may hold, unpacked: 32 MB. */
export const MAP_BODY_LIMIT = 32 * 1024 * 1024;

export async function unpackGzip(
  request: FastifyRequest,
  _reply: FastifyReply,
  payload: NodeJS.ReadableStream,
): Promise<NodeJS.ReadableStream> {
  const encoding = request.headers["content-encoding"];
  if (encoding === undefined || encoding === "identity") return payload;
  if (encoding !== "gzip") throw new ApiError("invalid", `Can't read a body sent as ${encoding}.`);
  const gunzip = Object.assign(createGunzip(), { receivedEncodedLength: 0 });
  // Fastify checks the length sent against what came, which is the packed bytes: counted here.
  payload.on("data", (chunk: Buffer) => {
    gunzip.receivedEncodedLength += chunk.length;
  });
  // Fastify reads this stream, and answers a broken one as a bad request.
  payload.pipe(gunzip);
  return gunzip;
}

/** The route options of a map save: the larger limit, and packed bodies read. */
export const mapSaveOptions = { bodyLimit: MAP_BODY_LIMIT, preParsing: unpackGzip };
