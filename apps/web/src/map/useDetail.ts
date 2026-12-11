/**
 * The Detail slider's state (stage 61, docs/designs/stage-61-point-detail.md): how many points
 * the picked paths and zones (or, in points, the picked stretch) should have, and how new ones
 * lie (Keep shape, Round off, Rough with How far, Scale and Seed). Moving it shows the result on
 * the map at once, as the steps of a drag do; Apply makes it one step to undo, Cancel puts the
 * map back. The geometry is in detail.ts.
 */
import { type DetailMode, makeView, type Position, type ViewState } from "@frontier/geo";
import type { MapFile } from "@frontier/schema";
import { type RefObject, useEffect, useRef, useState } from "react";
import { countAt, type DetailPlan, detailResult, mostOf, planDetail, posAt } from "./detail.ts";
import { type Drawn, ringsOf } from "./reshape.ts";

/** The seed Rough starts with. */
export const FIRST_SEED = "frontier";
const WORDS = ["reed", "gull", "ember", "tide", "fen", "briar", "moss", "dune", "heron", "flint"];

/** A new seed, a word and a number: what the Again button puts in. */
export function newSeed(): string {
  const word = WORDS[Math.floor(Math.random() * WORDS.length)]!;
  return `${word}-${Math.floor(100 + Math.random() * 900)}`;
}

/** How far a place on the screen is from the segment a–b. */
function segmentDistance(p: number[], a: number[], b: number[]): number {
  const dx = b[0]! - a[0]!;
  const dy = b[1]! - a[1]!;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0]! - a[0]!) * dx + (p[1]! - a[1]!) * dy) / l)) : 0;
  return Math.hypot(p[0]! - a[0]! - t * dx, p[1]! - a[1]! - t * dy);
}

export function useDetail(o: {
  map: MapFile | null;
  mapRef: RefObject<MapFile | null>;
  change: (next: MapFile, remember?: boolean) => void;
  drawn: ReadonlyMap<string, Drawn>;
  /** The whole paths and zones the slider is for, outside points. */
  lined: readonly string[];
  /** In points: the points picked (the slider works on the stretch they span). */
  points: ReadonlySet<string> | null;
  view: ViewState | null;
  size: { width: number; height: number };
  /** In points: picks these points instead (the stretch, as its points change). */
  setPicked?: (keys: Set<string>) => void;
}) {
  const [pos, setPos] = useState(50);
  /** A count typed by hand, used in place of the slider's until it moves again. */
  const [typed, setTyped] = useState<number | null>(null);
  const [mode, setModeState] = useState<DetailMode>("keep");
  const [far, setFar] = useState(0.5);
  const [scale, setScale] = useState(0.4);
  const [seed, setSeed] = useState(FIRST_SEED);
  /** What the slider shows: the lines changed, the count after, and how far the edge moves. */
  const [shown, setShown] = useState<{ count: number; drift: number; ghost: Position[][] } | null>(
    null,
  );
  const plan = useRef<DetailPlan | null>(null);
  /** The map as the last preview left it: a change by anything else starts a new plan. */
  const last = useRef<MapFile | null>(null);

  const key = o.points ? [...o.points].sort().join() : o.lined.join();
  /** Points picked by the slider itself, as the stretch changes: not a new pick. */
  const ownKey = useRef<string | null>(null);
  /** The points picked before the slider moved, to pick again on Cancel. */
  const firstPicked = useRef<Set<string> | null>(null);
  const repick = (keys: Set<string>) => {
    if (!o.setPicked) return;
    ownKey.current = [...keys].sort().join();
    o.setPicked(keys);
  };
  const pending = shown !== null;

  /** The total of points now, before any change: what the heading counts. */
  let total = 0;
  if (o.map) {
    const p = plan.current;
    if (pending && p) total = p.total;
    else if (o.points) {
      // The stretch picked: from its first point to its last in each ring.
      const spans = new Map<string, [number, number, number]>();
      for (const k of o.points) {
        const cut = k.lastIndexOf(":");
        const ring = k.slice(0, cut);
        const i = Number(k.slice(cut + 1));
        const s = spans.get(ring);
        spans.set(ring, s ? [Math.min(s[0], i), Math.max(s[1], i), s[2] + 1] : [i, i, 1]);
      }
      for (const [a, b, n] of spans.values()) if (n >= 2) total += b - a + 1;
    } else {
      for (const id of o.lined) {
        const d = o.drawn.get(id);
        const own = o.map.features.find((f) => f.id === id);
        if (d && own) for (const r of ringsOf(d.feature, own)) total += r.length;
      }
    }
  }

  function measure() {
    if (!o.view) return undefined;
    const view = makeView(o.view, o.size.width, o.size.height);
    return (p: Position, a: Position, b: Position) => {
      const s = view.project(p);
      const sa = view.project(a);
      const sb = view.project(b);
      return s && sa && sb ? segmentDistance(s, sa, sb) : 0;
    };
  }

  /** The plan for the lines picked now, made afresh when the map was changed by anything else. */
  function planNow(): DetailPlan | null {
    const now = o.mapRef.current;
    if (!now) return null;
    if (plan.current && last.current === now) return plan.current;
    plan.current = planDetail(now, o.drawn, o.lined, o.points);
    last.current = now;
    return plan.current;
  }

  interface Choice {
    pos: number;
    typed: number | null;
    mode: DetailMode;
    far: number;
    scale: number;
    seed: string;
  }
  const choiceNow = (): Choice => ({ pos, typed, mode, far, scale, seed });

  /** Shows the result of a choice on the map, or puts the map back when it changes nothing. */
  function preview(c: Choice) {
    const p = planNow();
    if (!p) return;
    const count = c.typed ?? countAt(c.pos, p.total, p.fewest, mostOf(p));
    const r = detailResult(
      p,
      { count, mode: c.mode, rough: { far: c.far, scale: c.scale, seed: c.seed } },
      measure(),
    );
    if (r.same) {
      putBack();
      return;
    }
    if (o.points && !firstPicked.current) firstPicked.current = new Set(o.points);
    o.change(r.map, false);
    last.current = o.mapRef.current;
    if (r.picked) repick(r.picked);
    setShown({ count: r.count, drift: r.drift, ghost: p.parts.map((x) => [...x.line.points]) });
  }

  /** The map as it was before the slider moved, when the preview is still what is on it. */
  function putBack() {
    const p = plan.current;
    if (p && last.current && o.mapRef.current === last.current && last.current !== p.base) {
      o.change(p.base, false);
    }
    last.current = o.mapRef.current;
    if (firstPicked.current) repick(firstPicked.current);
    firstPicked.current = null;
    setShown(null);
  }

  function reset() {
    firstPicked.current = null;
    setModeState("keep");
    setPos(50);
    setTyped(null);
    plan.current = null;
    last.current = null;
    setShown(null);
  }

  // A new pick, or leaving points, puts the map back and starts again; the slider's own picks
  // (the stretch as it changes) do not.
  const own = ownKey.current === key;
  const keyNow = own ? "own" : key;
  const keyRef = useRef(key);
  keyRef.current = key;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useEffect(() => {
    if (!own) {
      ownKey.current = null;
      setPos(50);
      setTyped(null);
      setShown(null);
    }
    return () => {
      // Picked by the slider itself: the same change goes on.
      if (ownKey.current !== null && ownKey.current === keyRef.current) return;
      if (plan.current && last.current === o.mapRef.current && shownRef.current) {
        firstPicked.current = null;
        putBack();
      }
      plan.current = null;
      last.current = null;
    };
  }, [keyNow]);

  function update(next: Partial<Choice>) {
    const c = { ...choiceNow(), ...next };
    if (next.pos !== undefined) {
      setPos(next.pos);
      setTyped(null);
      c.typed = null;
    }
    if (next.typed !== undefined) setTyped(next.typed);
    if (next.mode !== undefined) setModeState(next.mode);
    if (next.far !== undefined) setFar(next.far);
    if (next.scale !== undefined) setScale(next.scale);
    if (next.seed !== undefined) setSeed(next.seed);
    const moved = c.typed !== null || c.pos !== 50 || c.mode === "rough";
    if (moved) preview(c);
    else if (pending) putBack();
  }

  /** Makes the change shown one step to undo. */
  function apply() {
    const p = plan.current;
    const now = o.mapRef.current;
    if (!p || !pending || !now || now !== last.current) return reset();
    o.change(p.base, false);
    o.change(now, true);
    reset();
  }
  function cancel() {
    putBack();
    reset();
  }

  const p = plan.current;
  const fewest = p?.fewest ?? 0;
  return {
    /** Whether there is anything for the slider to change. */
    offered: total > 0,
    total,
    pos,
    /** The count the slider stands at: as now, the preview's, or the one typed. */
    count: shown?.count ?? typed ?? total,
    /** The most an old point lies from the new line, in pixels at this zoom (fewer only). */
    drift: shown?.drift ?? 0,
    /** The lines as they were, while a change is shown: drawn faint under the new ones. */
    ghost: shown?.ghost ?? null,
    pending,
    fewer: (shown?.count ?? total) < total,
    atFewest: p ? total <= fewest : false,
    mode,
    far,
    scale,
    seed,
    setPos: (n: number) => update({ pos: n }),
    /** A count typed by hand: the slider moves to it. */
    setCount: (n: number) => {
      const q = planNow();
      if (!q) return;
      const most = mostOf(q);
      const c = Math.max(q.fewest, Math.min(most, Math.round(n)));
      setPos(posAt(c, q.total, q.fewest, most));
      update({ typed: c === q.total ? null : c });
    },
    setMode: (m: DetailMode) => update({ mode: m }),
    setFar: (n: number) => update({ far: n }),
    setScale: (n: number) => update({ scale: n }),
    setSeed: (s: string) => update({ seed: s }),
    again: () => update({ seed: newSeed() }),
    apply,
    cancel,
  };
}

export type Detail = ReturnType<typeof useDetail>;
