import type { RouteApp } from "../projects/facade.js";
import {
  AcceptProps,
  Id,
  kindsOf,
  OperationDecision,
  type TreesFile,
  typeNamed,
  type TypeUnreadResponse,
  VaultPath,
} from "@frontier/schema";
import { z } from "zod";
import { ApiError } from "../errors.js";
import type { Services } from "../app.js";

const FieldsRequest = z.object({ path: VaultPath });
const JobRequest = z.object({ folder: z.string() });
const OperationParams = z.object({ id: Id, op: Id });
const IdParams = z.object({ id: Id });
const TypeParams = z.object({ name: z.string().min(1).max(60) });
const RelationEdits = z
  .object({
    what: z.string().min(1).optional(),
    who: z.string().min(1).optional(),
    with: z.string().min(1).nullable().optional(),
    how: z.string().min(1).nullable().optional(),
    when: z.string().min(1).nullable().optional(),
    saveOn: VaultPath.optional(),
  })
  .optional();
const AcceptRelations = z.object({
  accept: z.array(z.object({ op: Id, edits: RelationEdits })).min(1),
  /** The tree the relations are added to, as ties (stage 63). */
  tree: z.string().regex(/^[a-z0-9]{8}$/),
});

export function proposalRoutes(app: RouteApp, s: Services): void {
  app.post("/api/proposals/fields", async (request) => {
    const { path } = FieldsRequest.parse(request.body);
    // `props` (stage 38): how many of them are property values, for "Fill from the text"; said
    // only when there are some.
    const { made, props } = await s.fields.proposeCounted(path);
    return { made, ...(props > 0 ? { props } : {}) };
  });

  /**
   * What "Fill from the text" would read for a type (stage 38): how many entries it has, which
   * were never read for its properties, and the cost. As a folder's run, the browser reads them.
   */
  app.get("/api/types/:name/unread", async (request): Promise<TypeUnreadResponse> => {
    const { name } = TypeParams.parse(request.params);
    const type = typeNamed(s.types.file(), name);
    if (!type) throw new ApiError("not_found", `There is no type “${name}”.`);
    return s.fields.unreadFor(type);
  });

  /** Accepts proposed property values of one entry (stage 38), in one change. */
  app.post("/api/proposals/:id/props", async (request) => {
    const { id } = IdParams.parse(request.params);
    const { accept, written } = AcceptProps.parse(request.body);
    const done = await s.proposals.acceptProps(id, accept, written === true);
    s.status.drafts(s.drafts.count(), 0);
    return done;
  });

  /**
   * The entries of a folder that a run would read, and what it would cost. The server does not run
   * it: the browser asks for each entry in turn, with its key, while its page is open.
   */
  app.post("/api/proposals/job", async (request) => {
    const { folder } = JobRequest.parse(request.body);
    const clean = folder.replace(/^\/+|\/+$/g, "");
    if (clean.split("/").includes(".."))
      throw new ApiError("invalid", "Not a folder of the vault.");
    const paths = s.fields.candidates(clean);
    return { paths, entries: paths.length, estimateUsd: await s.fields.estimate(paths) };
  });

  /** Accepts one or more relations of one entry's proposal (stage 33) into a tree (stage 63). */
  app.post("/api/proposals/:id/relations", async (request) => {
    const { id } = IdParams.parse(request.params);
    const { accept, tree } = AcceptRelations.parse(request.body);
    const kinds = () => kindsOf((s.libraryFiles.current("trees").file as TreesFile).kinds);
    const done = await s.proposals.acceptRelations(
      id,
      accept.map((a) => ({ op: a.op, ...(a.edits ? { edits: a.edits } : {}) })),
      kinds,
      tree,
    );
    s.status.drafts(s.drafts.count(), 0);
    return done;
  });

  /** Takes back the person's last Accept of relations, if nothing has changed the entry since. */
  app.post("/api/proposals/undo", async () => {
    const done = await s.proposals.undoAccept();
    s.status.drafts(s.drafts.count(), 0);
    return done;
  });

  app.post("/api/proposals/:id/operations/:op", async (request) => {
    const { id, op } = OperationParams.parse(request.params);
    const { decision, ...edits } = OperationDecision.parse(request.body);
    return s.proposals.decide(id, op, decision, edits);
  });
}
