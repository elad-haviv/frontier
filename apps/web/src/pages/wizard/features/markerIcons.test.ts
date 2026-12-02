import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The pictures' addresses name the open project, as the real `imageUrl` does.
let project = "one";
vi.mock("../../../api.ts", () => ({
  imageUrl: (path: string) => `/api/p/${project}/images?path=${encodeURIComponent(path)}`,
}));

/** A stand-in for the browser's Image: it remembers every picture asked for, and answers when told. */
class FakeImage {
  static made: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  src = "";
  constructor() {
    FakeImage.made.push(this);
  }
  arrive() {
    this.naturalWidth = 32;
    this.naturalHeight = 47;
    this.onload?.();
  }
  fail() {
    this.onerror?.();
  }
}

const PATH = "99 Appendices/07 Icons/Skyrim/Town.png";

beforeEach(() => {
  FakeImage.made = [];
  project = "one";
  vi.stubGlobal("Image", FakeImage);
  vi.useFakeTimers();
  vi.resetModules();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the pictures of a marker set", () => {
  it("are fetched once, however often they are asked for", async () => {
    const { iconReady } = await import("./markerIcons.ts");
    expect(iconReady(PATH)).toBe(false);
    expect(iconReady(PATH)).toBe(false);
    expect(FakeImage.made).toHaveLength(1);
    FakeImage.made[0]!.arrive();
    expect(iconReady(PATH)).toBe(true);
    expect(FakeImage.made).toHaveLength(1);
  });

  it("are kept by project: the same path in another project is fetched from that project", async () => {
    const { iconReady } = await import("./markerIcons.ts");
    iconReady(PATH);
    FakeImage.made[0]!.arrive();
    expect(iconReady(PATH)).toBe(true);
    project = "two";
    // Not the first project's picture: this one has not arrived yet.
    expect(iconReady(PATH)).toBe(false);
    expect(FakeImage.made).toHaveLength(2);
    expect(FakeImage.made[0]!.src).toContain("/api/p/one/");
    expect(FakeImage.made[1]!.src).toContain("/api/p/two/");
    project = "one";
    expect(iconReady(PATH)).toBe(true);
    expect(FakeImage.made).toHaveLength(2);
  });

  it("a picture that failed is not there, and is asked for again after half a minute", async () => {
    const { RETRY_FAILED_MS, iconReady } = await import("./markerIcons.ts");
    iconReady(PATH);
    FakeImage.made[0]!.fail();
    expect(iconReady(PATH)).toBe(false);
    vi.advanceTimersByTime(RETRY_FAILED_MS - 1000);
    expect(iconReady(PATH)).toBe(false);
    expect(FakeImage.made).toHaveLength(1);
    vi.advanceTimersByTime(2000);
    expect(iconReady(PATH)).toBe(false);
    expect(FakeImage.made).toHaveLength(2);
    FakeImage.made[1]!.arrive();
    expect(iconReady(PATH)).toBe(true);
  });
});
