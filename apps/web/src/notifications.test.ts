import { describe, expect, it } from "vitest";
import { labelOf, supportOf } from "./notifications.ts";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15";
const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const WIN_EDGE =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0";

describe("notifications on this device (stage 69)", () => {
  it("needs the Home Screen on an iPhone or iPad in a Safari tab", () => {
    expect(supportOf({ ua: IPHONE, touchPoints: 5, standalone: false, hasPush: false })).toBe(
      "home-screen",
    );
    expect(supportOf({ ua: IPHONE, touchPoints: 5, standalone: true, hasPush: true })).toBe("ok");
    // An iPad asking for desktop sites says it is a Mac, with touch.
    expect(supportOf({ ua: IPAD_DESKTOP, touchPoints: 5, standalone: false, hasPush: true })).toBe(
      "home-screen",
    );
    expect(supportOf({ ua: MAC_CHROME, touchPoints: 0, standalone: false, hasPush: true })).toBe(
      "ok",
    );
    expect(supportOf({ ua: MAC_CHROME, touchPoints: 0, standalone: false, hasPush: false })).toBe(
      "none",
    );
  });

  it("names the device as its owner knows it", () => {
    expect(labelOf({ ua: IPHONE, touchPoints: 5, standalone: true })).toBe(
      "iPhone · Home Screen app",
    );
    expect(labelOf({ ua: IPAD_DESKTOP, touchPoints: 5, standalone: true })).toBe(
      "iPad · Home Screen app",
    );
    expect(labelOf({ ua: MAC_CHROME, touchPoints: 0, standalone: false })).toBe("Chrome on Mac");
    expect(labelOf({ ua: WIN_EDGE, touchPoints: 0, standalone: false })).toBe("Edge on Windows");
  });
});
