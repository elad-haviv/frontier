/**
 * Stage 81b: look sheets and the parts of a picture prompt. Writers only. The lore is read from
 * here and never changed from here.
 */
import type { FastifyRequest } from "fastify";
import {
  type LookDraft,
  type LookSheet,
  type LooksResponse,
  type LookView,
  roleAtLeast,
  SaveLook,
  type SceneParts,
  SceneRequest,
  VaultPath,
} from "@frontier/schema";
import { isImage, isInAppendix, isNote } from "@frontier/vault";
import { z } from "zod";
import { inEntry } from "../ai/lookSheet.js";
import type { Services } from "../app.js";
import { ApiError } from "../errors.js";
import type { RouteApp } from "../projects/facade.js";

const PathQuery = z.object({ path: VaultPath });

export function lookRoutes(app: RouteApp, s: Services): void {
  const me = (request: FastifyRequest): string => {
    if (!request.person || !request.project) throw new ApiError("unauthenticated", "Log in first.");
    if (!roleAtLeast(request.project.role, "writer")) {
      throw new ApiError("role_too_low", "Studio is for the project's writers.");
    }
    return request.person.id;
  };

  /** The images an entry shows, in the order it shows them. */
  const imagesOf = (path: string): string[] => [
    ...new Set(
      (s.index.note(path)?.links ?? [])
        .map((l) => l.resolution)
        .filter((r): r is { kind: "file"; path: string } => r.kind === "file" && isImage(r.path))
        .map((r) => r.path),
    ),
  ];

  /** The ids of a sheet's lore lines that the entry no longer holds word for word. */
  const staleOf = (sheet: LookSheet): string[] => {
    const text = s.index.note(sheet.path)?.text;
    if (text === undefined) return [];
    return sheet.lines
      .filter((l) => l.source === "lore" && !inEntry(text, l.text))
      .map((l) => l.id);
  };

  const commitOf = async (path: string): Promise<string> =>
    (
      await (
        s.index.commit ? s.git.lastChangeAt(path, s.index.commit) : s.git.lastChange(path)
      ).catch(() => null)
    )?.commit ?? "";

  /** An entry a sheet can be of: a published note of the lore. */
  const entry = (path: string) => {
    const note = s.index.note(path);
    if (!note || !isNote(path) || isInAppendix(path)) {
      throw new ApiError("not_found", "That entry is not in the library.");
    }
    return note;
  };

  app.get("/api/studio/looks", async (request): Promise<LooksResponse> => {
    me(request);
    return {
      looks: (await s.looks.all()).map((sheet) => {
        const note = s.index.note(sheet.path);
        return {
          path: sheet.path,
          title: note?.title ?? sheet.path.split("/").pop()!.replace(/\.md$/, ""),
          exists: note !== undefined,
          lines: sheet.lines.length,
          fromLore: sheet.lines.filter((l) => l.source === "lore").length,
          open: sheet.gaps.filter((g) => !g.left).length,
          version: sheet.version,
          updatedAt: sheet.updatedAt,
          picture: sheet.refs[0] ?? imagesOf(sheet.path)[0] ?? null,
          stale: staleOf(sheet).length,
        };
      }),
    };
  });

  app.get("/api/studio/looks/sheet", async (request): Promise<LookView> => {
    me(request);
    const { path } = PathQuery.parse(request.query);
    const sheet = await s.looks.get(path);
    const note = s.index.note(path);
    if (!sheet) entry(path);
    return {
      path,
      title: note?.title ?? path.split("/").pop()!.replace(/\.md$/, ""),
      exists: note !== undefined,
      sheet,
      images: imagesOf(path),
      stale: sheet ? staleOf(sheet) : [],
    };
  });

  app.put("/api/studio/looks/sheet", async (request): Promise<{ sheet: LookSheet }> => {
    me(request);
    const input = SaveLook.parse(request.body);
    VaultPath.parse(input.path);
    const note = entry(input.path);
    // A line stands as "from the lore" only while the entry holds it word for word.
    const lines = input.lines.map((l) =>
      l.source === "lore" && !inEntry(note.text, l.text) ? { ...l, source: "choice" as const } : l,
    );
    const refs = input.refs.filter((r) => isImage(r) && s.index.hasFile(r));
    return { sheet: await s.looks.save({ ...input, lines, refs }, await commitOf(input.path)) };
  });

  app.delete("/api/studio/looks/sheet", async (request): Promise<{ ok: true }> => {
    me(request);
    await s.looks.remove(PathQuery.parse(request.query).path);
    return { ok: true };
  });

  // A model reads the entry: a few a minute is more than a person asks for.
  const few = {
    config: {
      rateLimit: {
        max: 12,
        timeWindow: "1 minute",
        errorResponseBuilder: () =>
          new ApiError("rate_limited", "Too many at once. Wait a minute and try again."),
      },
    },
  };

  app.post("/api/studio/looks/draft", few, async (request): Promise<LookDraft> => {
    me(request);
    return s.lookWriter.draft(PathQuery.parse(request.body).path);
  });

  app.post("/api/studio/looks/scene", few, async (request): Promise<SceneParts> => {
    me(request);
    return s.lookWriter.scene(SceneRequest.parse(request.body));
  });
}
