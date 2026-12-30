import { describe, expect, it } from "vitest";
import { claudeLink, firstMessage } from "./talk.ts";

describe("the first message of a chat about a board", () => {
  const board = { title: "The mist" };
  it("names the board, the way and only the start of the cards", () => {
    const long = "A spider that ".repeat(20);
    const said = firstMessage(board, "against", [{ text: long }, { text: "אגרה" }]);
    expect(said).toContain("Open the board “The mist” in Frontier. Argue against");
    expect(said).toContain("Stay with these cards:");
    expect(said).toContain("“אגרה”");
    expect(said.length).toBeLessThan(260);
  });
  it("asks for a board when there is none, and for wording before writing", () => {
    expect(firstMessage(null, "pick-up")).toMatch(/start a board/);
    expect(firstMessage(board, "write", [{ text: "A toll" }])).toMatch(/show me the wording first/);
  });
  it("goes through the tasks of one board, or of all, or works on one", () => {
    expect(firstMessage(board, "tasks")).toMatch(
      /“The mist” in Frontier\. Go through my open tasks/,
    );
    expect(firstMessage(null, "tasks")).toMatch(/^List my open tasks on the Workshop boards/);
    expect(firstMessage(board, "task", [{ text: "A name" }])).toMatch(
      /this task with me: “A name”\./,
    );
  });
  it("is safe in an address", () => {
    expect(claudeLink("a & b #1?")).toBe("https://claude.ai/new?q=a%20%26%20b%20%231%3F");
  });
});
