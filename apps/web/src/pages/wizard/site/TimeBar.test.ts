import { describe, expect, it } from "vitest";
import type { ResolvedKeyframe } from "../../../wizard/site/index.ts";
import { groupMarks, yearShort, yearWords } from "./TimeBar.tsx";

const kf = (id: string, year: number): ResolvedKeyframe =>
  ({ id, year, kind: "fire", label: id, source: "author" }) as unknown as ResolvedKeyframe;

describe("the marks on the time bar", () => {
  it("groups events that are too close to tell apart, and only those", () => {
    const from = -2000;
    // 600 px for 2000 years: 22 px is about 73 years.
    const g = groupMarks(
      [kf("a", -1358), kf("b", -1358), kf("c", -1320), kf("d", -400)],
      from,
      600,
    );
    expect(g.map((x) => x.map((k) => k.id))).toEqual([["a", "b", "c"], ["d"]]);
    // Wider track: the same events are apart.
    const wide = groupMarks([kf("a", -1358), kf("c", -1320)], from, 6000);
    expect(wide).toHaveLength(2);
  });

  it("writes years one way", () => {
    expect(yearWords(-1358)).toBe("1,358 years ago");
    expect(yearShort(-1358)).toBe("1,358 ya");
    expect(yearWords(0)).toBe("Now");
  });
});
