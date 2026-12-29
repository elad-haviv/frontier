import { describe, expect, it } from "vitest";
import { stopFor } from "./useSheetPull.ts";

describe("where a pulled sheet goes when let go of", () => {
  const at = (shown: number, speed = 0) => stopFor(shown, 300, 800, speed);

  it("goes to the nearest stop", () => {
    expect(at(100)).toBe("hidden");
    expect(at(200)).toBe("half");
    expect(at(500)).toBe("half");
    expect(at(600)).toBe("full");
  });

  it("goes to the next stop the way it is flicked", () => {
    expect(at(320, 1)).toBe("full");
    expect(at(200, 1)).toBe("half");
    expect(at(780, -1)).toBe("half");
    expect(at(280, -1)).toBe("hidden");
  });
});
