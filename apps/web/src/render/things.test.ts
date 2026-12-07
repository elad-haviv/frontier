import { describe, expect, it } from "vitest";
import { findThing, type Thing, thingText } from "./things.ts";

const map: Thing = { kind: "map", id: "m1", title: "Ezob" };
const chronicle: Thing = { kind: "chronicle", id: "c1", title: "Main history" };
const tree: Thing = { kind: "tree", id: "t1", title: "Ezob" };
const all = [map, chronicle, tree];

describe("findThing", () => {
  it("matches a title ignoring case and spacing", () => {
    expect(findThing(all, "  main   HISTORY ")).toBe(chronicle);
  });
  it("takes a map before a tree when two share a name", () => {
    expect(findThing(all, "Ezob")).toBe(map);
  });
  it("lets a prefix choose the kind", () => {
    expect(findThing(all, "tree:Ezob")).toBe(tree);
    expect(findThing(all, "chronicle: Ezob")).toBeNull();
  });
  it("finds nothing for an empty or unknown name", () => {
    expect(findThing(all, "")).toBeNull();
    expect(findThing(all, "Old Harbour")).toBeNull();
  });
});

describe("thingText", () => {
  it("writes the bare title when it is unique", () => {
    expect(thingText(chronicle, all)).toBe("Main history");
  });
  it("adds the kind when another thing or a note has the name", () => {
    expect(thingText(tree, all)).toBe("tree:Ezob");
    expect(thingText(chronicle, all, ["Main History"])).toBe("chronicle:Main history");
  });
});
