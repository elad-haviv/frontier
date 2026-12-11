import { describe, expect, it, vi } from "vitest";
import type { PublishConfirmResponse, PublishPlan, UnpublishedResponse } from "@frontier/schema";
import { ApiFailure } from "../api.ts";
import { draftsToPublish, embeddedNames, publishEntry, versionLine } from "./publishEntry.ts";

type Draft = UnpublishedResponse["drafts"][number];
const draft = (id: string, path: string, more: Partial<Draft> = {}): Draft => ({
  id,
  path,
  kind: "edit",
  binary: false,
  text: "",
  mainText: "",
  origins: [],
  ...more,
});
const plan = (more: Partial<PublishPlan> = {}): PublishPlan => ({
  planId: "plan1",
  mainCommit: "c0",
  ready: [],
  merges: [],
  conflicts: [],
  renames: [],
  groups: [],
  decisions: [],
  ...more,
});

function fakeApi(
  drafts: Draft[],
  plans: PublishPlan[],
  confirm?: () => Promise<PublishConfirmResponse>,
) {
  return {
    unpublished: vi.fn(async () => ({ drafts, renames: [], decisions: [] })),
    plan: vi.fn(async () => plans.shift()!),
    confirm: vi.fn(
      confirm ??
        (async (): Promise<PublishConfirmResponse> => ({
          commit: "c1",
          published: ["Cosmos/Void.md"],
          conflicts: [],
        })),
    ),
  };
}

const PATH = "Cosmos/Void.md";

describe("Save & publish from the editor", () => {
  it("reads the pictures a text embeds", () => {
    expect([...embeddedNames("a ![[Map.PNG]] b ![[x.jpg|200]] [[Not a picture]]")]).toEqual([
      "map.png",
      "x.jpg",
    ]);
  });

  it("takes the entry and the unsaved pictures it embeds, not other changes", () => {
    const drafts = [
      draft("d1", PATH),
      draft("d2", "Images/map.png", { binary: true, kind: "create" }),
      draft("d3", "Images/other.png", { binary: true, kind: "create" }),
      draft("d4", "People/Ada.md"),
    ];
    expect(draftsToPublish(PATH, "See ![[Map.png]]", drafts)).toEqual(["d1", "d2"]);
  });

  it("names the version after the entry", () => {
    expect(versionLine(PATH, false)).toBe("Edit Void");
    expect(versionLine(PATH, true)).toBe("Add Void");
  });

  it("publishes a ready change with a line of its own", async () => {
    const api = fakeApi([draft("d1", PATH)], [plan({ ready: ["d1"] })]);
    const out = await publishEntry(api, { path: PATH, text: "x" });
    expect(out).toEqual({ kind: "published", commit: "c1", published: [PATH] });
    expect(api.plan).toHaveBeenCalledWith(["d1"], [], []);
    expect(api.confirm).toHaveBeenCalledWith("plan1", [], "Edit Void");
  });

  it("has nothing to do without an unsaved change", async () => {
    const api = fakeApi([], []);
    expect(await publishEntry(api, { path: PATH, text: "x" })).toEqual({ kind: "nothing" });
    expect(api.plan).not.toHaveBeenCalled();
  });

  it("never merges unseen: a merge or a conflict goes to the review page", async () => {
    const merge = {
      id: "m1",
      draftId: "d1",
      path: PATH,
      mergedText: "",
      mainText: "",
      baseText: "",
    };
    const api = fakeApi([draft("d1", PATH)], [plan({ merges: [merge] })]);
    const out = await publishEntry(api, { path: PATH, text: "x" });
    expect(out.kind).toBe("review");
    expect(api.confirm).not.toHaveBeenCalled();
  });

  it("sends a change that goes out with others to the review page", async () => {
    const api = fakeApi([draft("d1", PATH)], [plan({ ready: ["d1"], groups: [["d1", "r9"]] })]);
    expect((await publishEntry(api, { path: PATH, text: "x" })).kind).toBe("review");
    expect(api.confirm).not.toHaveBeenCalled();
  });

  it("plans again once when another save landed in between", async () => {
    let calls = 0;
    const api = fakeApi(
      [draft("d1", PATH)],
      [plan({ ready: ["d1"] }), plan({ planId: "plan2", ready: ["d1"] })],
      async () => {
        calls++;
        if (calls === 1) throw new ApiFailure(409, "main_moved", "The library moved.");
        return { commit: "c2", published: [PATH], conflicts: [] };
      },
    );
    const out = await publishEntry(api, { path: PATH, text: "x" });
    expect(out).toMatchObject({ kind: "published", commit: "c2" });
    expect(api.confirm).toHaveBeenLastCalledWith("plan2", [], "Edit Void");
  });
});
