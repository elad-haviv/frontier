// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Pins = { pins: { path: string; title: string; map?: string }[] };
const pin = (path: string) => ({ path, title: path });

const server = vi.hoisted(() => ({
  list: [] as { path: string; title: string; map?: string }[],
  pins: vi.fn(),
  pin: vi.fn(),
  unpin: vi.fn(),
  pinMap: vi.fn(),
  unpinMap: vi.fn(),
  reorderPins: vi.fn(),
}));
const conn = vi.hoisted(() => ({
  state: "online",
  listeners: new Set<() => void>(),
}));

vi.mock("../api.ts", () => ({ api: server }));
// A change goes to the project it began in; here there is one, and it stays open.
vi.mock("../projectWork.ts", () => ({ projectWork: () => ({ api: server, open: () => true }) }));
vi.mock("../sync/connection.ts", () => ({
  connection: {
    current: () => ({ state: conn.state }),
    subscribe: (fn: () => void) => {
      conn.listeners.add(fn);
      return () => conn.listeners.delete(fn);
    },
  },
}));

const { HIDDEN_RELOAD_MS, loadPins, resetPins, togglePin } = await import("./pins.ts");
const store = await import("./pins.ts");

const answer = (): Pins => ({ pins: [...server.list] });

beforeEach(() => {
  resetPins();
  server.list = [];
  server.pins.mockReset().mockImplementation(async () => answer());
  server.pin.mockReset().mockImplementation(async (path: string) => {
    server.list.push(pin(path));
    return answer();
  });
  server.unpin.mockReset().mockImplementation(async (path: string) => {
    server.list = server.list.filter((p) => p.path !== path);
    return answer();
  });
});
afterEach(() => vi.useRealTimers());

describe("pinned maps (stage 39)", () => {
  const mapPin = (id: string) => ({ path: `.frontier/maps/${id}.json`, title: id, map: id });
  beforeEach(() => {
    server.pinMap.mockReset().mockImplementation(async (id: string) => {
      server.list.push(mapPin(id));
      return answer();
    });
    server.unpinMap.mockReset().mockImplementation(async (id: string) => {
      server.list = server.list.filter((p) => p.map !== id);
      return answer();
    });
  });

  it("pins several maps, skipping those pinned already, and unpins them", async () => {
    server.list = [mapPin("aaaaaaaa")];
    await store.pinMaps(["aaaaaaaa", "bbbbbbbb"], true);
    expect(server.pinMap).toHaveBeenCalledTimes(1);
    expect(store.pinnedMaps(store.getPinsForTest())).toEqual(["aaaaaaaa", "bbbbbbbb"]);
    await store.pinMaps(["aaaaaaaa", "bbbbbbbb"], false);
    expect(store.getPinsForTest()).toEqual([]);
  });

  it("toggles a map's pin by its file, through the map's own calls", async () => {
    expect(await togglePin(".frontier/maps/cccccccc.json")).toBe(true);
    expect(server.pinMap).toHaveBeenCalledWith("cccccccc");
    expect(server.pin).not.toHaveBeenCalled();
    expect(await togglePin(".frontier/maps/cccccccc.json")).toBe(false);
    expect(server.unpinMap).toHaveBeenCalledWith("cccccccc");
  });
});

describe("togglePin", () => {
  it("loads the list first, so an entry pinned elsewhere is unpinned, not pinned twice", async () => {
    server.list = [pin("a.md")];
    expect(await togglePin("a.md")).toBe(false);
    expect(server.pin).not.toHaveBeenCalled();
    expect(server.unpin).toHaveBeenCalledWith("a.md");
  });

  it("ignores a second press while the first is under way", async () => {
    const [first, second] = [togglePin("a.md"), togglePin("a.md")];
    expect(await second).toBeNull();
    expect(await first).toBe(true);
    expect(server.pin).toHaveBeenCalledTimes(1);
    // Done: the next press is a new change.
    expect(await togglePin("a.md")).toBe(false);
  });

  it("lets other entries change at the same time", async () => {
    const both = await Promise.all([togglePin("a.md"), togglePin("b.md")]);
    expect(both).toEqual([true, true]);
  });

  it("is free again after a failure", async () => {
    server.pin.mockRejectedValueOnce(new Error("no"));
    await expect(togglePin("a.md")).rejects.toThrow("no");
    expect(await togglePin("a.md")).toBe(true);
  });
});

describe("reorderPins", () => {
  const paths = () => store.getPinsForTest().map((p) => p.path);
  beforeEach(async () => {
    server.list = [pin("a.md"), pin("b.md"), pin("c.md")];
    server.reorderPins.mockReset().mockImplementation(async (order: string[]) => {
      server.list = order.map(pin);
      return answer();
    });
    await loadPins();
  });

  it("shows the new order at once, before the server answers", async () => {
    const saved = store.reorderPins(["c.md", "a.md", "b.md"]);
    expect(paths()).toEqual(["c.md", "a.md", "b.md"]);
    await saved;
    expect(paths()).toEqual(["c.md", "a.md", "b.md"]);
  });

  it("an earlier move's late answer does not undo a later one", async () => {
    let release: (v: Pins) => void = () => undefined;
    server.reorderPins.mockImplementationOnce(() => new Promise<Pins>((r) => (release = r)));
    const first = store.reorderPins(["b.md", "a.md", "c.md"]);
    await store.reorderPins(["b.md", "c.md", "a.md"]);
    release({ pins: ["b.md", "a.md", "c.md"].map(pin) });
    await first;
    expect(paths()).toEqual(["b.md", "c.md", "a.md"]);
  });

  it("puts the old order back when it cannot be saved", async () => {
    server.reorderPins.mockRejectedValueOnce(new Error("no"));
    await expect(store.reorderPins(["c.md", "b.md", "a.md"])).rejects.toThrow("no");
    expect(paths()).toEqual(["a.md", "b.md", "c.md"]);
  });
});

describe("loadPins", () => {
  it("loads once, and again when forced", async () => {
    await loadPins();
    await loadPins();
    expect(server.pins).toHaveBeenCalledTimes(1);
    await loadPins(true);
    expect(server.pins).toHaveBeenCalledTimes(2);
  });

  it("a forced load asked after a slow one wins", async () => {
    let release: (v: Pins) => void = () => undefined;
    server.pins.mockImplementationOnce(() => new Promise<Pins>((r) => (release = r)));
    const slow = loadPins();
    server.list = [pin("new.md")];
    await loadPins(true);
    release({ pins: [] });
    await slow;
    expect(store.getPinsForTest()).toEqual([pin("new.md")]);
  });
});

describe("keeping in step with the server", () => {
  const listen = () => store.watchPinsForTest();

  it("reloads when the connection comes back, not on every change", async () => {
    conn.state = "online";
    const stop = listen();
    conn.state = "offline";
    for (const l of conn.listeners) l();
    expect(server.pins).not.toHaveBeenCalled();
    conn.state = "online";
    for (const l of conn.listeners) l();
    expect(server.pins).toHaveBeenCalledTimes(1);
    stop();
    expect(conn.listeners.size).toBe(0);
  });

  it("reloads after the page was hidden more than a minute, not after less", () => {
    vi.useFakeTimers();
    const stop = listen();
    const visibility = (v: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    visibility("hidden");
    vi.advanceTimersByTime(HIDDEN_RELOAD_MS - 1000);
    visibility("visible");
    expect(server.pins).not.toHaveBeenCalled();
    visibility("hidden");
    vi.advanceTimersByTime(HIDDEN_RELOAD_MS + 1000);
    visibility("visible");
    expect(server.pins).toHaveBeenCalledTimes(1);
    stop();
  });
});
