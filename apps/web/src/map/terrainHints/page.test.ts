import { inflateSync } from "node:zlib";
import type { MapFeature, MapStyle, MapTerrainHint } from "@frontier/schema";
import { describe, expect, it } from "vitest";
import { hintsChanged, legacyHintsHash, restamped } from "./hash.ts";
import {
  forStore,
  foundHints,
  type Hint,
  heightWords,
  hintName,
  hintsHash,
  inUse,
  mergeFound,
  namedWithoutMarker,
  namesFromLettering,
  namesNote,
  nameSource,
  peakMarkers,
  tiedHints,
} from "./page.ts";
import { greyPng } from "./png.ts";
import { staleReason } from "./stale.ts";
import type { HintsFound } from "./protocol.ts";

const space = { kind: "flat", width: 1200, height: 800, scale: 1, unit: "km" } as const;
const GENERATED = {
  from: "hints",
  seed: 1,
  rough: 0.5,
  sharp: 0.55,
  erosion: 0.45,
  detail: 2,
  carve: true,
  lakes: true,
  solve: "thin-plate",
} as const;
const extent = [0, 0, 1200, 800];

const found: HintsFound = {
  w: 600,
  h: 400,
  ms: 120,
  notUsed: [],
  hints: [
    { kind: "sea", conf: 0.97, why: "sea" },
    { kind: "peak", at: [100, 50], h: 0.9, conf: 0.88, why: "peak" },
    {
      kind: "road",
      points: [
        [10, 10],
        [10, 300],
      ],
      conf: 0.35,
      why: "road",
    },
  ],
};

describe("hints on the page", () => {
  it("turns what was found into hints of the map: likely ones in use, the rest waiting", () => {
    const hints = foundHints(found, extent);
    expect(hints.map((h) => h.state)).toEqual(["accepted", "accepted", "waiting"]);
    // Twice the size: the working copy is half the map's.
    expect(hints[1]!.at).toEqual([201, 101]);
    expect(hints.every((h) => h.by === "found" && h.id.length === 8)).toBe(true);
    // And back to the worker's pixels, only those in use.
    const px = inUse(hints, extent, 600, 400);
    expect(px.map((h) => h.kind)).toEqual(["sea", "peak"]);
    expect(px[1]!.at).toEqual([100, 50]);
  });

  it("Find again keeps his own, his changes and what he rejected, and adds what is new", () => {
    const [sea, peak, road] = foundHints(found, extent);
    const mine: Hint = {
      id: "mine0001",
      kind: "ridge",
      points: [
        [1, 1],
        [2, 2],
      ],
      state: "accepted",
      by: "you",
    };
    const now: Hint[] = [
      sea!,
      { ...peak!, at: [300, 300], touched: true },
      { ...road!, state: "rejected" },
      mine,
    ];
    const again = foundHints(found, extent);
    const merged = mergeFound(now, again, 40);
    // The sea found again stays one; the moved peak and the rejected road stay as they are.
    expect(merged.filter((h) => h.kind === "sea")).toHaveLength(1);
    expect(merged.find((h) => h.kind === "peak")!.at).toEqual([300, 300]);
    expect(merged.filter((h) => h.kind === "peak")).toHaveLength(2);
    expect(merged.find((h) => h.kind === "road")!.state).toBe("rejected");
    expect(merged.filter((h) => h.kind === "road")).toHaveLength(1);
    expect(merged).toContainEqual(mine);
  });

  it("ties hints to the features whose styles count as terrain, and to mountains by name", () => {
    const styles = [
      { id: "stywater", name: "Lake", for: "zone", color: "#2f6f9f", counts: "water" },
      { id: "stymount", name: "Mountains", for: "zone", color: "#7a4a22", counts: "mountains" },
      { id: "stywood1", name: "Wood", for: "zone", color: "#5f8a4a", counts: "forest" },
      { id: "styriver", name: "River", for: "path", color: "#2f6f9f", counts: "river" },
    ] as unknown as MapStyle[];
    const ring = [
      [10, 10],
      [50, 10],
      [50, 40],
    ];
    const f = (id: string, kind: string, extra: object) =>
      ({ id, kind, layer: "l1", entry: null, label: null, child: null, ...extra }) as MapFeature;
    const drawn = [
      f("lake0001", "zone", { points: ring, style: "stywater" }),
      f("mount001", "zone", { points: ring, style: "stymount", label: "Grey Peaks" }),
      f("wood0001", "zone", { points: ring, style: "stywood1" }),
      f("river001", "path", {
        points: [
          [1, 1],
          [9, 9],
        ],
        style: "styriver",
      }),
      f("mark0001", "marker", { at: [5, 5], icon: null, label: "Mt. Corran" }),
      f("mark0002", "marker", { at: [6, 6], icon: null, label: "Harbor" }),
    ];
    const kept: MapTerrainHint[] = [
      { id: "keptlake", kind: "lake", state: "rejected", by: "feature:lake0001" },
    ];
    const tied = tiedHints(space, drawn, styles, kept);
    expect(tied.map((h) => [h.kind, h.by, h.state])).toEqual([
      ["lake", "feature:lake0001", "rejected"],
      ["highland", "feature:mount001", "accepted"],
      ["river", "feature:river001", "accepted"],
      ["peak", "feature:mark0001", "waiting"],
    ]);
    expect(tied[0]!.id).toBe("keptlake");
    expect(tied[1]!.why).toContain("“Grey Peaks”");
    expect(tied[3]!.at).toEqual([5, 5]);
    expect(tied[3]!.conf).toBe(0.6);
    // Kept without a shape: it comes from the feature each time.
    const store = forStore(tied);
    expect(store[1]).toEqual({
      id: tied[1]!.id,
      kind: "highland",
      state: "accepted",
      by: "feature:mount001",
    });
    expect(store.some((h) => "why" in h)).toBe(false);
  });

  it("hashes the hints in use only, whatever their order", () => {
    const [sea, peak, road] = foundHints(found, extent) as [Hint, Hint, Hint];
    const a = hintsHash([sea, peak, road]);
    expect(hintsHash([road, peak, sea])).toBe(a);
    expect(hintsHash([sea, peak, { ...road, state: "rejected" }])).toBe(a);
    expect(hintsHash([sea, { ...peak, at: [1, 2] }, road])).not.toBe(a);
    // A peak's name is part of it (stage 40).
    expect(hintsHash([sea, { ...peak, name: "Mt. Corran" }, road])).not.toBe(a);
    const map = {
      space,
      terrain: { image: "h.png", generated: { ...GENERATED, hints: a } },
      terrainHints: forStore([sea, peak, road]),
    };
    expect(hintsChanged(map, [], [])).toBe(false);
    expect(hintsChanged({ ...map, terrainHints: forStore([sea]) }, [], [])).toBe(true);
    expect(hintsChanged({ space, terrainHints: [] }, [], [])).toBe(false);
  });

  it("says heights in words until the highest point is given", () => {
    expect(heightWords(0.9, null)).toBe("high peaks");
    expect(heightWords(0.25, null)).toBe("hills");
    expect(heightWords(0.5, { value: 2600, unit: "m" })).toBe("1,300 m");
    const river: MapTerrainHint = {
      id: "r",
      kind: "river",
      points: [
        [0, 0],
        [100, 0],
      ],
      state: "accepted",
      by: "found",
    };
    expect(hintName(river, null, 1)).toBe("River, flowing east");
    expect(hintName({ ...river, flip: true }, null, 1)).toBe("River, flowing west");
    expect(hintName({ ...river, kind: "ridge", h: 0.9 }, null, 2)).toBe(
      "Ridge · high peaks, 200 km",
    );
  });
});

describe("peak names and tied features (stage 40)", () => {
  const styles = [
    { id: "stymount", name: "Mountains", for: "zone", color: "#7a4a22", counts: "mountains" },
    { id: "styhill1", name: "Hill", for: "zone", color: "#7a4a22", counts: "forest" },
  ] as unknown as MapStyle[];
  const f = (id: string, kind: string, extra: object) =>
    ({ id, kind, layer: "l1", entry: null, label: null, child: null, ...extra }) as MapFeature;
  const ring = [
    [10, 10],
    [50, 10],
    [50, 40],
  ];
  const corran = f("mark0001", "marker", { at: [500, 100], icon: null, label: "Mt. Corran" });
  const range = f("mount001", "zone", { points: ring, style: "stymount" });
  const kept: MapTerrainHint[] = [
    { id: "peak0001", kind: "peak", state: "accepted", by: "feature:mark0001", h: 0.9 },
    { id: "high0001", kind: "highland", state: "accepted", by: "feature:mount001" },
    { id: "sea00001", kind: "sea", state: "accepted", by: "found" },
  ];
  const drawn = [corran, range];
  const built = (hints: MapTerrainHint[], features: MapFeature[]) => {
    const map = { space, terrainHints: hints };
    const now = tiedHints(space, features, styles, hints);
    const hash = hintsHash([...hints.filter((h) => !h.by.startsWith("feature:")), ...now]);
    return { ...map, terrain: { image: "h.png", generated: { ...GENERATED, hints: hash } } };
  };

  it("takes a tied peak's name and place from its marker", () => {
    const tied = tiedHints(space, drawn, styles, kept);
    const peak = tied.find((h) => h.kind === "peak")!;
    expect(peak.name).toBe("Mt. Corran");
    expect(peak.at).toEqual([500, 100]);
    expect(nameSource(peak, false)).toBe("From the marker Mt. Corran.");
    // Not kept: it comes from the marker each time.
    expect(forStore([peak])[0]).not.toHaveProperty("name");
  });

  it("is out of date when a tied feature is moved, reshaped, renamed, restyled or removed", () => {
    const map = built(kept, drawn);
    expect(hintsChanged(map, drawn, styles)).toBe(false);
    const moved = { ...corran, at: [520, 140] } as MapFeature;
    expect(hintsChanged(map, [moved, range], styles)).toBe(true);
    const reshaped = { ...range, points: [...ring, [5, 40]] } as MapFeature;
    expect(hintsChanged(map, [corran, reshaped], styles)).toBe(true);
    const renamed = { ...corran, label: "Mt. Arn" } as MapFeature;
    expect(hintsChanged(map, [renamed, range], styles)).toBe(true);
    const restyled = { ...range, style: "styhill1" } as MapFeature;
    expect(hintsChanged(map, [corran, restyled], styles)).toBe(true);
    expect(hintsChanged(map, [range], styles)).toBe(true);
    // A feature that counts for nothing changes nothing.
    const other = f("mark0002", "marker", { at: [1, 1], icon: null, label: "Harbor" });
    expect(hintsChanged(map, [...drawn, other], styles)).toBe(false);
  });

  it("says why it is out of date, as what was done to the feature", () => {
    const before = tiedHints(space, drawn, styles, kept);
    const moved = { ...corran, at: [520, 140] } as MapFeature;
    const after = tiedHints(space, [moved, range], styles, kept);
    expect(staleReason(before, after, drawn, [moved, range])).toEqual({
      text: "you moved the marker “Mt. Corran”, which holds a peak",
      short: "“Mt. Corran” holds a peak",
    });
    const restyled = { ...range, style: "styhill1" } as MapFeature;
    expect(
      staleReason(before, tiedHints(space, [corran, restyled], styles, kept), drawn, [
        corran,
        restyled,
      ])?.text,
    ).toBe("you restyled a zone, which was a highland");
    expect(staleReason(before, tiedHints(space, [range], styles, kept), drawn, [range])?.text).toBe(
      "you removed the marker “Mt. Corran”, which held a peak",
    );
    // The hints themselves changed: no feature to name.
    expect(staleReason(before, before, drawn, drawn)).toBeNull();
  });

  it("keeps a peak made into a marker at Use, whatever the marker is called", () => {
    const anvil = f("mark0003", "marker", { at: [300, 80], icon: null, label: "The Anvil" });
    const hints: MapTerrainHint[] = [
      { id: "peak0003", kind: "peak", state: "accepted", by: "feature:mark0003", conf: 0.81 },
    ];
    const tied = tiedHints(space, [anvil], styles, hints);
    expect(tied.map((h) => [h.kind, h.name, h.state, h.conf])).toEqual([
      ["peak", "The Anvil", "accepted", 0.81],
    ]);
    // Without a peak tied to it, a marker so named is no peak.
    expect(tiedHints(space, [anvil], styles, [])).toEqual([]);
  });

  it("stamps a map built before stage 40 quietly, when it was up to date", () => {
    const legacy = {
      space,
      terrainHints: kept,
      terrain: {
        image: "h.png",
        generated: (({ solve, ...g }) => (void solve, { ...g, hints: legacyHintsHash(kept) }))(
          GENERATED,
        ),
      },
    };
    // Up to date by the older hash, whatever the features.
    expect(hintsChanged(legacy, drawn, styles)).toBe(false);
    const stamped = restamped(legacy, drawn, styles)!;
    expect(stamped.generated?.solve).toBe("laplace");
    const after = { ...legacy, terrain: stamped };
    expect(hintsChanged(after, drawn, styles)).toBe(false);
    // From then on, moving the marker is seen.
    const moved = { ...corran, at: [520, 140] } as MapFeature;
    expect(hintsChanged(after, [moved, range], styles)).toBe(true);
    // Out of date already, or built since: nothing to stamp.
    const stale = { ...legacy, terrainHints: [kept[2]!] };
    expect(restamped(stale, drawn, styles)).toBeNull();
    expect(hintsChanged(stale, drawn, styles)).toBe(true);
    expect(restamped(after, drawn, styles)).toBeNull();
  });

  it("names the peaks beside the picture's lettering, and adds a peak for a mountain's name", () => {
    const hints: Hint[] = [
      { id: "p1", kind: "peak", at: [904, 224], state: "accepted", by: "found", conf: 0.88 },
      { id: "p2", kind: "peak", at: [824, 192], state: "accepted", by: "found", conf: 0.81 },
      { id: "p3", kind: "peak", at: [1000, 316], state: "accepted", by: "found", conf: 0.77 },
      {
        id: "p4",
        kind: "peak",
        at: [700, 600],
        name: "Old Grey",
        named: "you",
        state: "accepted",
        by: "you",
      },
    ];
    const read = namesFromLettering(
      hints,
      [
        { text: "Mt. Corran", x: 0.79, y: 0.3 },
        { text: "The Anvil", x: 0.7, y: 0.22 },
        { text: "THE GREY DOWNS", x: 0.45, y: 0.29 },
        { text: "Lough Ama", x: 0.25, y: 0.48 },
        { text: "Mt. Doom", x: 0.1, y: 0.1 },
        { text: "Rune Hold", x: 0.585, y: 0.75 },
      ],
      extent,
    );
    const by = (id: string) => read.hints.find((h) => h.id === id)!;
    expect([by("p1").name, by("p1").named]).toEqual(["Mt. Corran", "lettering"]);
    expect(by("p2").name).toBe("The Anvil");
    expect(by("p3").name).toBeUndefined();
    // His own name stays; the lettering beside it names nothing.
    expect(by("p4").name).toBe("Old Grey");
    const doom = read.hints.find((h) => h.name === "Mt. Doom")!;
    expect([doom.state, doom.by, doom.at]).toEqual(["waiting", "found", [120, 80]]);
    expect(read.unused).toEqual(["THE GREY DOWNS", "Lough Ama", "Rune Hold"]);
    expect(namesNote(read)).toBe(
      "Read 6 names. 2 are beside a peak and name it: Mt. Corran, The Anvil. Mt. Doom: a peak with no symbol beside it, waiting for you. Not used, as they name no peak: THE GREY DOWNS, Lough Ama, Rune Hold.",
    );
    expect(namesNote({ read: 0, named: [], added: [], unused: [] })).toBe(
      "No lettering found in the picture.",
    );
    expect(namesNote({ read: 2, named: [], added: [], unused: ["A", "B"] })).toBe(
      "Read 2 names. None is beside a peak. Name a peak by selecting it. Not used, as they name no peak: A, B.",
    );
  });

  it("puts the ticked named peaks on the map as markers that hold them", () => {
    const hints: Hint[] = [
      {
        id: "p1",
        kind: "peak",
        at: [904, 224],
        name: "Mt. Corran",
        state: "accepted",
        by: "found",
      },
      { id: "p2", kind: "peak", at: [824, 192], name: "The Anvil", state: "accepted", by: "found" },
      { id: "p3", kind: "peak", at: [1000, 316], state: "accepted", by: "found" },
    ];
    expect(namedWithoutMarker(hints).map((h) => h.id)).toEqual(["p1", "p2"]);
    const { hints: after, markers } = peakMarkers(hints, new Set(["p1"]), "l1");
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      kind: "marker",
      layer: "l1",
      at: [904, 224],
      label: "Mt. Corran",
    });
    expect(after[0]!.by).toBe(`feature:${markers[0]!.id}`);
    expect(after[1]!.by).toBe("found");
    expect(namedWithoutMarker(after).map((h) => h.id)).toEqual(["p2"]);
  });
});

describe("the saved image", () => {
  it("is a 16-bit grey PNG that reads back", async () => {
    const w = 5;
    const h = 3;
    const grey = new Uint16Array(w * h).map((_, i) => i * 4000 + 7);
    const png = await greyPng(grey, w, h);
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect(view.getUint32(16)).toBe(w);
    expect(view.getUint32(20)).toBe(h);
    expect(png[24]).toBe(16);
    // Undo the "up" filter and compare.
    const idat = view.getUint32(33);
    const raw = inflateSync(png.subarray(41, 41 + idat));
    const out = new Uint16Array(w * h);
    const prev = new Uint8Array(w * 2);
    for (let y = 0; y < h; y++) {
      const row = raw.subarray(y * (1 + w * 2) + 1, (y + 1) * (1 + w * 2));
      const up = raw[y * (1 + w * 2)] === 2;
      const bytes = row.map((b, i) => (up ? (b + prev[i]!) & 255 : b));
      prev.set(bytes);
      for (let x = 0; x < w; x++) out[y * w + x] = (bytes[x * 2]! << 8) | bytes[x * 2 + 1]!;
    }
    expect([...out]).toEqual([...grey]);
  });
});
