import { describe, expect, it } from "vitest";
import { editorSparkQuery, keepNewest, sparkFromQuery, sparkSwitchOf } from "./sparkModel.ts";

describe("the spark on the device (stage 75)", () => {
  it("carries a question and the entries to see through the editor's address", () => {
    const q = editorSparkQuery("What does A owe B?", ["01 Places/A.md", "02 People/B & C.md"]);
    expect(sparkFromQuery(`?new=1&${q}`)).toEqual({
      question: "What does A owe B?",
      see: ["01 Places/A.md", "02 People/B & C.md"],
    });
    expect(sparkFromQuery("?new=1")).toBeNull();
    expect(sparkFromQuery(`?${editorSparkQuery("Q?", [])}`)).toEqual({ question: "Q?", see: [] });
  });

  it("keeps the newest ids once each", () => {
    expect(keepNewest(["a", "b", "a", "c", "d"], 3)).toEqual(["a", "c", "d"]);
  });

  it("puts each kind under its switch in Settings", () => {
    expect(sparkSwitchOf("name")).toBe("loose");
    expect(sparkSwitchOf("event")).toBe("onThisDay");
    expect(sparkSwitchOf("first")).toBeNull();
  });
});
