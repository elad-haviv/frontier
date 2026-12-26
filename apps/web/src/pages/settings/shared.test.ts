import { describe, expect, it } from "vitest";
import { movedSection, SECTIONS, sectionsFor } from "./shared.tsx";

describe("the settings sections", () => {
  it("put everything about AI under AI, the offline copy under This device, and you under You", () => {
    const at = (path: string) => SECTIONS.find((s) => s.path === path);
    // Stage 67: the AI sections in the order they are set up.
    expect(SECTIONS.filter((s) => s.group === "AI").map((s) => [s.path, s.title])).toEqual([
      ["ai/keys", "AI keys"],
      ["ai/models", "Models"],
      ["ai/art-styles", "Art styles"],
      ["ai/proposing", "Proposing fields"],
      ["ai/question-me", "Question me"],
      ["ai/apps", "AI apps"],
      ["ai/spending", "Spending"],
    ]);
    expect(at("ai/keys")?.offline).toBe(true);
    expect(at("device/offline")).toMatchObject({ title: "Offline copy", group: "This device" });
    expect(SECTIONS.filter((s) => s.group === "You").map((s) => s.title)).toEqual([
      "Profile",
      "Signing in",
      "Keep going",
    ]);
    // The groups come in this order on the rail and the phone's list.
    expect([...new Set(SECTIONS.map((s) => s.group))]).toEqual([
      "This project",
      "You",
      "AI",
      "This device",
    ]);
    // The project's own sections: Members (31c), General, Types and dates, Backups and export.
    expect(SECTIONS.filter((s) => s.group === "This project").map((s) => s.title)).toEqual([
      "Members",
      "General",
      "Types and dates",
      "Travel",
      "Backups and export",
    ]);
    // Only the sections that read the device work with no connection.
    expect(SECTIONS.filter((s) => s.offline).map((s) => s.path)).toEqual([
      "ai/keys",
      "device/offline",
    ]);
    // No address is the start of another, so each opens the one section it names.
    for (const a of SECTIONS) {
      for (const b of SECTIONS) {
        if (a !== b) expect(b.path.startsWith(`${a.path}/`)).toBe(false);
      }
    }
  });

  it("send the old addresses to where the sections are now", () => {
    // Stage 67: the AI sections, from where they were.
    expect(movedSection("device/ai-keys")).toBe("ai/keys");
    expect(movedSection("ai/providers")).toBe("ai/keys");
    expect(movedSection("you/ai-models")).toBe("ai/models");
    expect(movedSection("you/ai-models/extraction")).toBe("ai/models/extraction");
    expect(movedSection("you/ai-models/characters")).toBe("ai/models/characters");
    expect(movedSection("you/ai-models/art")).toBe("ai/models/art");
    expect(movedSection("you/ai-spending")).toBe("ai/spending");
    expect(movedSection("you/folder-run")).toBe("ai/proposing");
    expect(movedSection("ai/folder-run")).toBe("ai/proposing");
    expect(movedSection("you/ai-apps")).toBe("ai/apps");
    expect(movedSection("device")).toBe("device/offline");
    expect(movedSection("library/types")).toBe("types");
    expect(movedSection("library/backups")).toBe("backups");
    expect(movedSection("library/keep-going")).toBe("you/keep-going");
    // The server's own address for Signing in, where its Google trips come back (stage 31c).
    expect(movedSection("you/signing-in")).toBe("account");
    expect(movedSection("ai/keys")).toBeNull();
    expect(movedSection("ai/models")).toBeNull();
    expect(movedSection("you/ai-models/nothing")).toBeNull();
    expect(movedSection("account")).toBeNull();
    expect(movedSection("")).toBeNull();
  });

  it("keeps Proposing fields from a reader, and nothing else of theirs", () => {
    const paths = (canWrite: boolean) => sectionsFor(true, canWrite).map((s) => s.path);
    expect(paths(true)).toContain("ai/proposing");
    expect(paths(false)).not.toContain("ai/proposing");
    // A reader keeps the project's read-only pages, Members first, and what is theirs.
    expect(paths(false).slice(0, 5)).toEqual(["members", "general", "types", "travel", "backups"]);
    expect(paths(false)).toEqual(expect.arrayContaining(["profile", "account", "ai/keys"]));
  });

  it("show the project's sections only inside a project", () => {
    expect(sectionsFor(false).some((s) => s.group === "This project")).toBe(false);
    expect(sectionsFor(true)).toEqual(SECTIONS);
    // What is yours and the device's is reachable with no project open.
    expect(sectionsFor(false).map((s) => s.path)).toContain("profile");
    expect(sectionsFor(false).map((s) => s.path)).toContain("device/offline");
    expect(sectionsFor(false).map((s) => s.path)).toContain("ai/models");
  });
});
