/**
 * Stage 43: private notes on entries. Each person reads and changes only their own; the person is
 * the session's, never the request's. Writers and owners keep notes; a reader has none.
 */
import type { FastifyRequest } from "fastify";
import {
  NewPrivateNote,
  PrivateNoteChange,
  PrivateNoteId,
  PrivateNoteMove,
  roleAtLeast,
  VaultPath,
} from "@frontier/schema";
import { isNote } from "@frontier/vault";
import { z } from "zod";
import { LoginLimiter } from "../auth/limit.js";
import { ApiError } from "../errors.js";
import { snippet } from "../index/search.js";
import type { RouteApp } from "../projects/facade.js";
import type { Services } from "../app.js";

const Id = z.object({ id: PrivateNoteId });
const PathQuery = z.object({ path: VaultPath });
const SearchQuery = z.object({ q: z.string().max(200).default("") });

/** Note changes per minute by one person. */
const WRITES_PER_MINUTE = 120;

export function noteRoutes(app: RouteApp, s: Services): void {
  const limit = new LoginLimiter(
    WRITES_PER_MINUTE,
    60_000,
    undefined,
    undefined,
    "Too many changes to notes just now. Wait a minute and try again.",
  );

  /** The person whose notes these are; a reader (or nobody) is refused. */
  const me = (request: FastifyRequest): string => {
    if (!request.person || !request.project) throw new ApiError("unauthenticated", "Log in first.");
    if (!roleAtLeast(request.project.role, "writer")) {
      throw new ApiError("role_too_low", "Private notes are for the project's writers.");
    }
    return request.person.id;
  };

  app.get("/api/notes", async (request) => {
    const person = me(request);
    const { path } = PathQuery.parse(request.query);
    return { notes: await s.notes.forPath(person, path) };
  });

  /** The entries whose notes (those search may read) hold the words. */
  app.get("/api/notes/search", async (request) => {
    const person = me(request);
    const { q } = SearchQuery.parse(request.query);
    const found = await s.notes.search(person, q);
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return {
      results: found.map((f) => ({
        path: f.path,
        title: s.index.note(f.path)?.title ?? f.path.split("/").pop()!.replace(/\.md$/i, ""),
        snippet: snippet(f.text, terms),
      })),
    };
  });

  app.post("/api/notes", async (request) => {
    const person = me(request);
    const input = NewPrivateNote.parse(request.body);
    const path = VaultPath.parse(input.path);
    if (!isNote(path)) throw new ApiError("invalid", "Only an entry can have notes.");
    limit.attempt(person);
    return { note: await s.notes.add(person, { ...input, path }) };
  });

  app.patch("/api/notes/:id", async (request) => {
    const person = me(request);
    const { id } = Id.parse(request.params);
    const change = PrivateNoteChange.parse(request.body);
    limit.attempt(person);
    return { note: await s.notes.change(person, id, change) };
  });

  app.post("/api/notes/:id/move", async (request) => {
    const person = me(request);
    const { id } = Id.parse(request.params);
    const to = PrivateNoteMove.parse(request.body);
    limit.attempt(person);
    return { notes: await s.notes.move(person, id, to) };
  });

  app.delete("/api/notes/:id", async (request) => {
    const person = me(request);
    const { id } = Id.parse(request.params);
    limit.attempt(person);
    await s.notes.remove(person, id);
    return { ok: true as const };
  });

  /** Undo of a delete: the note and its follow-ups come back. */
  app.post("/api/notes/:id/restore", async (request) => {
    const person = me(request);
    const { id } = Id.parse(request.params);
    limit.attempt(person);
    return { notes: await s.notes.restore(person, id) };
  });
}
