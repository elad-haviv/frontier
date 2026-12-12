import { describe, expect, it } from "vitest";
import { shownOf, windowFor } from "./notify.ts";

describe("notifications in the worker (stage 69)", () => {
  it("reads a push, and shows something plain when it cannot", () => {
    expect(
      shownOf(
        JSON.stringify({ title: "Yagon answered", body: "Hi", url: "/p/a/talk/x", tag: "t" }),
      ),
    ).toEqual({ title: "Yagon answered", body: "Hi", url: "/p/a/talk/x", tag: "t" });
    expect(shownOf(null)).toMatchObject({ title: "Frontier", url: "/" });
    expect(shownOf("not json")).toMatchObject({ title: "Frontier" });
    // Never another site.
    expect(shownOf(JSON.stringify({ url: "https://evil.example/" })).url).toBe("/");
    expect(shownOf(JSON.stringify({ url: "//evil.example/" })).url).toBe("/");
  });

  it("opens the page in a Frontier window already there, the focused one first", () => {
    const o = "https://f.example";
    const a = { url: `${o}/maps`, focused: false };
    const b = { url: `${o}/talk/x`, focused: true };
    expect(windowFor([a, b], o)).toBe(b);
    expect(windowFor([a], o)).toBe(a);
    expect(windowFor([{ url: "https://other.example/", focused: true }], o)).toBeNull();
  });
});
