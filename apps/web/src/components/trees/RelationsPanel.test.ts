// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_KINDS, type RelationsResponse } from "@frontier/schema";
import { type Mounted, mount, projectInfo } from "../../testing/mount.ts";

const P = "People/Wren.md";
const response: RelationsResponse = {
  kinds: BUILT_IN_KINDS,
  people: [{ key: P, title: "Wren", path: P, type: "person", born: null, died: null, dates: null }],
  written: [],
  unknown: [],
};

const TREE = {
  id: "vane0001",
  name: "House Vane",
  kind: "parent",
  look: "family" as const,
  start: "People/Corin.md",
  dir: "down" as const,
  ties: [{ id: "tie00001", kind: "parent", a: "People/Corin.md", b: P }],
};
vi.mock("../../trees/data.ts", async (original) => ({
  ...(await original<typeof import("../../trees/data.ts")>()),
  useTrees: () => ({ state: "ready", value: { version: 1, trees: [TREE] }, client: {} }),
  useTargetTree: () => [TREE.id, () => undefined, [TREE]],
  useRelations: () => ({
    state: "ready",
    response,
    error: null,
    reload: async () => undefined,
  }),
}));
vi.mock("../Shell.tsx", () => ({ usePhone: () => false, useRefresh: () => () => undefined }));

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

const TEXT = '---\nrelations:\n  - what: parent\n    who: "[[Corin]]"\n---\n# Wren\n';

async function tab(role: "owner" | "writer" | "reader" | null, editable = true) {
  const { RelationsPanel } = await import("./RelationsPanel.tsx");
  mounted = await mount(
    createElement(RelationsPanel, { path: P, text: TEXT, editable, onChanged: () => undefined }),
    projectInfo({ role }),
  );
  await mounted.settle();
  return mounted;
}

describe("an entry's In trees tab", () => {
  it("lets a writer and an owner add to a tree and take a tie out", async () => {
    for (const role of ["writer", "owner"] as const) {
      const m = await tab(role);
      expect(m.host.textContent).toContain("House Vane");
      expect(m.host.textContent).toContain("child of");
      expect(m.host.querySelector(".tr-add-row")).not.toBeNull();
      expect(m.host.querySelector('button[aria-label^="Take"]')).not.toBeNull();
      await m.unmount();
      mounted = null;
    }
  });

  it("shows a reader the trees and nothing that changes them", async () => {
    for (const role of ["reader", null] as const) {
      const m = await tab(role);
      expect(m.host.textContent).toContain("House Vane");
      expect(m.host.querySelector(".tr-add-row")).toBeNull();
      expect(m.host.querySelector('button[aria-label^="Take"]')).toBeNull();
      expect(m.host.textContent).not.toContain("Make a tree");
      await m.unmount();
      mounted = null;
    }
  });

  it("says an old relations list in the text is no longer read", async () => {
    const m = await tab("writer");
    expect(m.host.textContent).toContain("still has a relations list");
  });
});
