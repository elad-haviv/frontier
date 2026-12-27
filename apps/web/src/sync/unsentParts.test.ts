import { describe, expect, it } from "vitest";
import { UnsentParts } from "./unsentParts.ts";

describe("UnsentParts", () => {
  it("keeps a part whose save failed while another part is typed and sent", async () => {
    const seen: boolean[] = [];
    const unsent = new UnsentParts((any) => seen.push(any));
    unsent.keep("w", "one", "first");
    await unsent.send("w", () => Promise.reject(new Error("offline")));
    unsent.keep("w", "two", "second");
    expect(unsent.text("w", "one")).toBe("first");

    const sent: string[] = [];
    await unsent.send("w", async (part, text) => void sent.push(`${part}: ${text}`));
    expect(sent).toEqual(["one: first", "two: second"]);
    expect(unsent.has("w")).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it("sends one text at a time, and keeps what was typed during a send", async () => {
    const unsent = new UnsentParts();
    const sent: string[] = [];
    let done = () => {};
    unsent.keep("w", "one", "a");
    const first = unsent.send("w", async (_, text) => {
      sent.push(text);
      await new Promise<void>((resolve) => (done = resolve));
    });
    await Promise.resolve();
    unsent.keep("w", "one", "ab");
    const second = unsent.send("w", async (_, text) => void sent.push(text));
    await Promise.resolve();
    expect(sent).toEqual(["a"]);
    done();
    await first;
    await second;
    expect(sent).toEqual(["a", "ab"]);
    expect(unsent.has("w")).toBe(false);
  });

  it("forgets a deleted part, and a deleted work", () => {
    const unsent = new UnsentParts();
    unsent.keep("w", "one", "a");
    unsent.keep("w", "two", "b");
    unsent.forget("w", "one");
    expect(unsent.text("w", "one")).toBeUndefined();
    expect(unsent.has("w")).toBe(true);
    unsent.forget("w");
    expect(unsent.has("w")).toBe(false);
  });
});
