import { describe, expect, it, vi } from "vitest";
import type { PublishConfirmResponse, PublishPlan, UnpublishedResponse } from "@frontier/schema";
import { ApiFailure } from "../api.ts";
import {
  draftsToPublish,
  embeddedNames,
  entryVersionLine,
  publishEntry,
  publishOne,
  versionLine,
} from "./publishEntry.ts";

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
  renames: UnpublishedResponse["renames"] = [],
) {
  return {
    unpublished: vi.fn(async () => ({ drafts, renames, decisions: [] })),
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
    expect(out).toMatchObject({ kind: "published", commit: "c1", published: [PATH], renames: [] });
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

  describe("from the entry page (stage 74)", () => {
    const move = { id: "r1", from: PATH, to: "Lore/Void.md", affected: [] };

    it("names a move, a rename, an edit with either, and a deletion", () => {
      expect(entryVersionLine(PATH, null, "Lore/Void.md")).toBe("Move Void to Lore");
      expect(entryVersionLine(PATH, null, "Void.md")).toBe("Move Void to the top of the library");
      expect(entryVersionLine(PATH, null, "Cosmos/The Void.md")).toBe("Rename Void to The Void");
      expect(entryVersionLine(PATH, "edit", "Lore/Void.md")).toBe("Edit and move Void to Lore");
      expect(entryVersionLine(PATH, "delete", null)).toBe("Delete Void");
      expect(entryVersionLine(PATH, "edit", null)).toBe("Edit Void");
    });

    it("publishes a waiting move on its own", async () => {
      const api = fakeApi([], [plan({ renames: [move] })], undefined, [move]);
      const out = await publishEntry(api, { path: PATH, moves: true });
      expect(out).toMatchObject({ kind: "published", renames: [move] });
      expect(api.plan).toHaveBeenCalledWith([], ["r1"], []);
      expect(api.confirm).toHaveBeenCalledWith("plan1", [], "Move Void to Lore");
    });

    it("publishes the text and the move together, with the draft's own text", async () => {
      const api = fakeApi(
        [
          draft("d1", PATH, { text: "![[map.png]]" }),
          draft("d2", "Images/map.png", { binary: true, kind: "create" }),
        ],
        [plan({ ready: ["d1", "d2"], renames: [move], groups: [["d1", "r1"]] })],
        undefined,
        [move],
      );
      const out = await publishEntry(api, { path: PATH, moves: true });
      expect(out.kind).toBe("published");
      expect(api.plan).toHaveBeenCalledWith(["d1", "d2"], ["r1"], []);
      expect(api.confirm).toHaveBeenCalledWith("plan1", [], "Edit and move Void to Lore");
    });

    it("leaves the move out unless asked", async () => {
      const api = fakeApi([], [], undefined, [move]);
      expect(await publishEntry(api, { path: PATH, text: "x" })).toEqual({ kind: "nothing" });
    });
  });
});

describe("Approve on the list of changes", () => {
  it("publishes the one change and leaves the others", async () => {
    const mine = draft("d1", PATH, { text: "new", mainText: "old" });
    const api = fakeApi([mine, draft("d2", "People/Ada.md")], [plan({ ready: ["d1"] })]);
    const outcome = await publishOne(api, { draft: mine });
    expect(outcome.kind).toBe("published");
    expect(api.plan).toHaveBeenCalledWith(["d1"], [], []);
    expect(api.confirm).toHaveBeenCalledWith("plan1", [], "Edit Void");
  });

  it("does not publish a text that changed since it was shown", async () => {
    const api = fakeApi([draft("d1", PATH, { text: "newer" })], []);
    const outcome = await publishOne(api, { draft: draft("d1", PATH, { text: "shown" }) });
    expect(outcome).toMatchObject({ kind: "review", stale: true });
    expect(api.plan).not.toHaveBeenCalled();
  });

  it("says a deletion and names a map by its title", async () => {
    const gone = draft("d1", PATH, { kind: "delete", mainText: "old" });
    const map = draft("d2", ".frontier/maps/abcd1234.json", { text: '{"title":"North"}' });
    const api = fakeApi([gone, map], [plan({ ready: ["d1"] }), plan({ ready: ["d2"] })]);
    await publishOne(api, { draft: gone });
    await publishOne(api, { draft: map });
    expect(api.confirm).toHaveBeenNthCalledWith(1, "plan1", [], "Delete Void");
    expect(api.confirm).toHaveBeenNthCalledWith(2, "plan1", [], "Edit North");
  });

  it("publishes a rename by itself", async () => {
    const move = { id: "r1", from: PATH, to: "Cosmos/The Void.md", affected: [] };
    const api = fakeApi([], [plan({ renames: [move] })], undefined, [move]);
    expect((await publishOne(api, { move })).kind).toBe("published");
    expect(api.plan).toHaveBeenCalledWith([], ["r1"], []);
    expect(api.confirm).toHaveBeenCalledWith("plan1", [], "Rename Void to The Void");
  });
});
