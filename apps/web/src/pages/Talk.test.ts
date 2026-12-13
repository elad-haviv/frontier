// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { createElement } from "react";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCurrentProject } from "../project.ts";
import { ALPHA } from "../testing/switchProject.ts";
import { answer, type Mounted, mount, projectInfo, stubServer } from "../testing/mount.ts";
import { showVersion, TalkPage, withoutReply } from "./Talk.tsx";

vi.mock("../components/Shell.tsx", () => ({ useRefresh: () => () => undefined }));

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  setCurrentProject(null);
  vi.unstubAllGlobals();
});

const PROFILE = {
  entry: "abcd1234",
  name: "Shade",
  traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
  moment: { words: "Before the fire", year: null },
  approvedAt: "2026-11-27T10:00:00Z",
};
const LINE = {
  who: "character",
  text: "We count by the currents.",
  sources: [],
  quotes: [],
  improvised: true,
  kept: false,
};
const TALK = {
  id: "talk00000001",
  entry: "abcd1234",
  at: "2026-11-27T10:00:00Z",
  updatedAt: "2026-11-27T10:00:00Z",
  moment: PROFILE.moment,
  lines: [{ who: "author", text: "How do you count days?" }, LINE],
};

/** When set, the ideas wait for it (stage 72). */
let ideasGate: Promise<void> | null = null;

async function open(role: "owner" | "writer" | "reader", profile: unknown) {
  const calls = stubServer((url) => {
    if (url.includes("/characters/profile")) return answer({ profile });
    if (url.endsWith("/settings")) return answer({ ai: { voiceModel: null } });
    if (url.includes("/characters/ideas")) {
      const ideas = answer({ ideas: ["Who taught you to count?"] });
      return ideasGate ? ideasGate.then(() => ideas) : ideas;
    }
    if (url.includes("/characters/talks/")) return answer({ talk: TALK });
    if (url.includes("/characters/talks")) {
      return answer({
        talks: [
          {
            id: TALK.id,
            at: TALK.at,
            updatedAt: TALK.updatedAt,
            moment: TALK.moment,
            title: "How do you count days?",
            lines: 2,
            kept: 0,
          },
        ],
      });
    }
    return answer({});
  });
  setCurrentProject(ALPHA);
  mounted = await mount(
    createElement(
      Routes,
      null,
      createElement(Route, { path: "/talk/*", element: createElement(TalkPage) }),
    ),
    projectInfo({ role }),
    "/talk/People/Shade.md",
  );
  await mounted.settle();
  await mounted.settle();
  return { m: mounted, calls };
}

describe("talking with a character, by role", () => {
  it("lets a reader talk to a character that has a profile, and nothing that writes", async () => {
    const { m } = await open("reader", PROFILE);
    expect(m.host.textContent).toContain("How do you count days?");
    expect(m.host.querySelector('textarea[aria-label="Say something to Shade"]')).not.toBeNull();
    // No adding a line to the entry, no editing the profile.
    expect(m.withText("button", "Add to Shade")).toBeNull();
    expect(m.withText("button", "Edit")).toBeNull();
    // Something to say next, after the last answer.
    expect(m.host.querySelector(".talk-starters")?.textContent).toContain("You could say");
    expect(m.withText("button", "Who taught you to count?")).not.toBeNull();
  });

  it("shows chip-shaped placeholders while the ideas are on their way (stage 72)", async () => {
    let release = () => {};
    ideasGate = new Promise((r) => (release = r));
    try {
      const { m } = await open("reader", PROFILE);
      expect(m.host.querySelector(".talk-starters")?.textContent).toContain("You could say");
      expect(m.host.querySelectorAll(".talk-idea-sk")).toHaveLength(3);
      expect(m.withText("button", "Who taught you to count?")).toBeNull();
      release();
      await m.settle();
      expect(m.host.querySelectorAll(".talk-idea-sk")).toHaveLength(0);
      expect(m.withText("button", "Who taught you to count?")).not.toBeNull();
    } finally {
      ideasGate = null;
    }
  });

  it("asks for other suggestions, saying which were shown", async () => {
    const { m, calls } = await open("reader", PROFILE);
    const more = m.host.querySelector<HTMLButtonElement>(
      'button[aria-label="Suggest other things to say"]',
    )!;
    await m.click(more);
    await m.settle();
    const asked = calls.filter((c) => c.url.includes("/characters/ideas"));
    expect(asked.at(-1)!.body).toMatchObject({ avoid: ["Who taught you to count?"] });
  });

  it("offers a writer to add a line to the entry and to edit the profile", async () => {
    const { m } = await open("writer", PROFILE);
    expect(m.withText("button", "Add to Shade")).not.toBeNull();
    expect(m.withText("button", "Edit")).not.toBeNull();
  });

  it("tells a reader there is no one to talk with when there is no profile, and drafts nothing", async () => {
    const { m, calls } = await open("reader", null);
    expect(m.host.textContent).toContain("Shade has no profile yet");
    expect(m.withText("button", "Draft a profile")).toBeNull();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("offers a writer to draft the profile", async () => {
    const { m } = await open("writer", null);
    expect(m.withText("button", "Draft a profile")).not.toBeNull();
  });
});

describe("the answers to a message, and deleting one (stage 68)", () => {
  const me = (text: string, more: object = {}) => ({ who: "author" as const, text, ...more });
  const them = (text: string) => ({
    who: "character" as const,
    text,
    sources: [],
    quotes: [],
    improvised: true,
    kept: false,
  });
  it("shows another answer in place of the one shown, and back", () => {
    const lines = [me("Hi", { others: [[them("One")], [them("Two")]], shown: 2 }), them("Three")];
    const first = showVersion(lines, 0, 0);
    expect(first.map((l) => l.text)).toEqual(["Hi", "One"]);
    expect(first[0]).toMatchObject({ shown: 0 });
    const back = showVersion(first, 0, 2);
    expect(back.map((l) => l.text)).toEqual(["Hi", "Three"]);
    expect((back[0] as { others: { text: string }[][] }).others.map((o) => o[0]!.text)).toEqual([
      "One",
      "Two",
    ]);
  });
  it("deletes a reply, showing another answer in its place when there is one", () => {
    expect(withoutReply([me("Hi"), them("A"), them("B"), me("So?")], 1).map((l) => l.text)).toEqual(
      ["Hi", "So?"],
    );
    const kept = withoutReply([me("Hi", { others: [[them("One")]], shown: 1 }), them("Two")], 1);
    expect(kept.map((l) => l.text)).toEqual(["Hi", "One"]);
    expect(kept[0]).toMatchObject({ others: [], shown: 0 });
  });
});
