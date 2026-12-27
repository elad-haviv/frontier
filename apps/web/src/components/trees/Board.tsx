import { glide } from "../../glide.ts";
import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RelationsResponse, TreeLine, TreesFile } from "@frontier/schema";
import { orientTie, tieKey } from "@frontier/schema";
import { changeTree, newTreeId } from "../../trees/data.ts";
import { CARD_H, CARD_W, type Graph, title } from "../../trees/model.ts";
import { EntryCombobox } from "../EntryCombobox.tsx";

/**
 * A board (stage 63): a tree whose cards are placed by hand and whose ties are labelled lines
 * with any word. Drag a card to move it (on a phone, press and hold first, so a drag still pans);
 * drag from the dot on a card's edge to another card to tie them, or select a card, press T and
 * pick the other. Everything is kept in the tree; no entry is changed.
 */

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

const GAP_X = CARD_W + 70;
const GAP_Y = CARD_H + 80;
const WORDS = ["allied with", "serves", "rival", "member of", "trades with", "partner", "parent"];

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const initials = (n: string) =>
  n
    .replace(/^(the|of)\s+/i, "")
    .split(/[\s-]+/)
    .filter((w) => /^\p{Lu}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("") || n.slice(0, 1).toUpperCase();

/** Everyone on the board: the start, the cards put on it and whoever a tie names. */
export function boardKeys(t: TreeLine): string[] {
  const out = new Set<string>([t.start, ...(t.cards ?? [])]);
  for (const x of t.ties ?? []) {
    out.add(x.a);
    out.add(x.b);
  }
  return [...out];
}

/**
 * Where each card is: where it was put, else in rings round the start (round the first card put
 * on the board, when the start has no place), skipping spots another card already holds.
 */
export function boardPlaces(t: TreeLine): Map<string, { x: number; y: number }> {
  const keys = boardKeys(t);
  const placed = t.places ?? {};
  const out = new Map<string, { x: number; y: number }>();
  for (const k of keys) if (placed[k]) out.set(k, placed[k]);
  const centre = out.get(t.start) ?? out.values().next().value ?? { x: 0, y: 0 };
  if (!out.has(t.start)) out.set(t.start, centre);
  const free = (x: number, y: number) =>
    [...out.values()].every(
      (p) => Math.abs(p.x - x) >= GAP_X * 0.8 || Math.abs(p.y - y) >= GAP_Y * 0.8,
    );
  let ring = 1;
  let slot = 0;
  for (const k of keys) {
    if (out.has(k)) continue;
    for (;;) {
      const slots = ring * 6;
      if (slot >= slots) {
        ring++;
        slot = 0;
        continue;
      }
      const a = -Math.PI / 2 + (slot / slots) * Math.PI * 2;
      slot++;
      const x = Math.round(centre.x + Math.cos(a) * GAP_X * 1.15 * ring);
      const y = Math.round(centre.y + Math.sin(a) * GAP_Y * ring);
      if (free(x, y)) {
        out.set(k, { x, y });
        break;
      }
    }
  }
  return out;
}

export function Board({
  g,
  response,
  tree,
  selected,
  phone,
  canWrite,
  change,
  onSelect,
  onOpen,
  tieFrom,
  setTieFrom,
}: {
  g: Graph;
  response: Pick<RelationsResponse, "kinds">;
  tree: TreeLine;
  selected: string | null;
  phone: boolean;
  canWrite: boolean;
  change: (fn: (file: TreesFile) => TreesFile) => Promise<void>;
  onSelect: (key: string | null) => void;
  onOpen: (key: string) => void;
  /** The card a tie is being drawn from, waiting for the other: set by T or "+ Tie". */
  tieFrom: string | null;
  setTieFrom: (key: string | null) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const view = useRef<View | null>(null);
  const places = useMemo(() => boardPlaces(tree), [tree]);
  const [live, setLive] = useState<{ key: string; x: number; y: number } | null>(null);
  const [rubber, setRubber] = useState<{
    from: string;
    x: number;
    y: number;
    /** The card it would land on. */
    over: string | null;
    /** Let go over nothing: it goes back to where it came from. */
    missed?: boolean;
  } | null>(null);
  const [ask, setAsk] = useState<{ a: string; b: string } | null>(null);
  const at = (key: string) => (live?.key === key ? live : places.get(key)!);

  const apply = useCallback(() => {
    const v = view.current;
    if (v && svg.current) svg.current.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
  }, []);
  const fit = useCallback(() => {
    const r = svg.current?.getBoundingClientRect();
    const aw = r?.width || 800;
    const ah = r?.height || 500;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of places.values()) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + CARD_W);
      y1 = Math.max(y1, p.y + CARD_H);
    }
    if (x0 === Infinity) [x0, y0, x1, y1] = [0, 0, CARD_W, CARD_H];
    const bw = x1 - x0 + 120;
    const bh = y1 - y0 + 120;
    const s = Math.max(bw / aw, bh / ah, 0.9);
    const w = aw * s;
    const h = ah * s;
    view.current = { x: x0 - 60 - (w - bw) / 2, y: y0 - 60 - (h - bh) / 2, w, h };
    apply();
  }, [places, apply]);
  const shown = useRef("");
  useLayoutEffect(() => {
    if (shown.current !== tree.id || !view.current) {
      shown.current = tree.id;
      fit();
    } else apply();
  });
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      if (!v) return;
      const r = el.getBoundingClientRect();
      const f = e.deltaY > 0 ? 1.12 : 1 / 1.12;
      const nw = Math.min(Math.max(v.w * f, 240), 9000);
      const nh = v.h * (nw / v.w);
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      v.x += (v.w - nw) * px;
      v.y += (v.h - nh) * py;
      v.w = nw;
      v.h = nh;
      apply();
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [apply]);

  /** A point on the page, in the board's own units. */
  const toBoard = (cx: number, cy: number) => {
    const r = svg.current!.getBoundingClientRect();
    const v = view.current!;
    return { x: v.x + ((cx - r.left) / r.width) * v.w, y: v.y + ((cy - r.top) / r.height) * v.h };
  };
  const cardAt = (x: number, y: number, not?: string) =>
    [...places.keys()].find((k) => {
      const p = at(k);
      return k !== not && x >= p.x && x <= p.x + CARD_W && y >= p.y && y <= p.y + CARD_H;
    }) ?? null;

  const press = useRef<{
    x: number;
    y: number;
    v: View;
    card: string | null;
    handle: boolean;
    moved: boolean;
    held: boolean;
    timer: number | null;
  } | null>(null);
  function down(e: PointerEvent<SVGSVGElement>) {
    const target = e.target as Element;
    if (target.closest("[data-tool]") && !target.closest("[data-tool=tie]")) return;
    const card = target.closest<SVGGElement>("[data-key]")?.dataset.key ?? null;
    const handle = !!target.closest("[data-tool=tie]");
    const p = {
      x: e.clientX,
      y: e.clientY,
      v: { ...view.current! },
      card,
      handle,
      moved: false,
      // A phone lifts a card only after a press and hold, so a drag over cards still pans.
      held: !phone,
      timer: null as number | null,
    };
    if (phone && card && canWrite) {
      p.timer = window.setTimeout(() => {
        p.held = true;
        setLive({ key: card, ...places.get(card)! });
      }, 420);
    }
    press.current = p;
    svg.current?.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const p = press.current;
    if (!p || !view.current) return;
    const far = Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y) > 5;
    if (!p.moved && far) {
      p.moved = true;
      if (p.timer !== null && !p.held) window.clearTimeout(p.timer);
    }
    if (!p.moved) return;
    const r = svg.current!.getBoundingClientRect();
    const s = p.v.w / r.width;
    if (p.handle && p.card && canWrite) {
      const at = toBoard(e.clientX, e.clientY);
      setRubber({ from: p.card, ...at, over: cardAt(at.x, at.y, p.card) });
      return;
    }
    if (p.card && canWrite && p.held) {
      const from = places.get(p.card)!;
      setLive({
        key: p.card,
        x: Math.round(from.x + (e.clientX - p.x) * s),
        y: Math.round(from.y + (e.clientY - p.y) * s),
      });
      return;
    }
    view.current.x = p.v.x - (e.clientX - p.x) * s;
    view.current.y = p.v.y - (e.clientY - p.y) * s;
    apply();
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.timer !== null) window.clearTimeout(p.timer);
    if (rubber && !rubber.missed) {
      const b = toBoard(e.clientX, e.clientY);
      const to = cardAt(b.x, b.y, rubber.from);
      setRubber(to ? null : { ...rubber, ...b, over: null, missed: true });
      if (to) setAsk({ a: rubber.from, b: to });
      return;
    }
    if (live) {
      const { key, x, y } = live;
      setLive(null);
      if (p.moved) {
        void changeTree(change, tree.id, (t) => ({
          ...t,
          places: { ...Object.fromEntries(places), ...(t.places ?? {}), [key]: { x, y } },
        }));
      }
      onSelect(key);
      return;
    }
    if (p.moved) return;
    if (p.card) {
      if (tieFrom && tieFrom !== p.card) {
        setAsk({ a: tieFrom, b: p.card });
        setTieFrom(null);
      } else onSelect(p.card);
    } else {
      setTieFrom(null);
      onSelect(null);
    }
  }

  async function tie(word: string) {
    if (!ask) return;
    const oriented = orientTie(response.kinds, word, ask.a, ask.b);
    setAsk(null);
    if (!oriented) return;
    await changeTree(change, tree.id, (t) =>
      (t.ties ?? []).some((x) => tieKey(x) === tieKey(oriented))
        ? t
        : { ...t, ties: [...(t.ties ?? []), { id: newTreeId(), ...oriented }] },
    );
    onSelect(ask.a);
  }

  function keys(e: KeyboardEvent<SVGSVGElement>) {
    if (!selected) return;
    if (e.key === "Enter") {
      e.preventDefault();
      onOpen(selected);
    } else if (e.key === "Escape") {
      setTieFrom(null);
      onSelect(null);
    } else if ((e.key === "t" || e.key === "T") && canWrite) {
      e.preventDefault();
      setTieFrom(selected);
    } else if (e.shiftKey && e.key.startsWith("Arrow") && canWrite) {
      e.preventDefault();
      const p = places.get(selected)!;
      const step = 20;
      const nx = p.x + (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0);
      const ny = p.y + (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0);
      void changeTree(change, tree.id, (t) => ({
        ...t,
        places: {
          ...Object.fromEntries(places),
          ...(t.places ?? {}),
          [selected]: { x: nx, y: ny },
        },
      }));
    } else if (e.key.startsWith("Arrow")) {
      // Arrows move the selection to the nearest card that way.
      e.preventDefault();
      const p = places.get(selected)!;
      const [dx, dy] =
        e.key === "ArrowLeft"
          ? [-1, 0]
          : e.key === "ArrowRight"
            ? [1, 0]
            : e.key === "ArrowUp"
              ? [0, -1]
              : [0, 1];
      let best: string | null = null;
      let bestD = Infinity;
      for (const [k, q] of places) {
        const vx = q.x - p.x;
        const vy = q.y - p.y;
        if (k === selected || vx * dx + vy * dy <= 0) continue;
        const d = Math.hypot(vx, vy);
        if (d < bestD) [best, bestD] = [k, d];
      }
      if (best) onSelect(best);
    }
  }

  const centre = (k: string) => {
    const p = at(k);
    return { x: p.x + CARD_W / 2, y: p.y + CARD_H / 2 };
  };
  /** Where the line from `a` towards `b` leaves `a`'s card. */
  const edge = (a: string, b: string) => {
    const A = centre(a);
    const B = centre(b);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const t = Math.min(CARD_W / 2 / Math.abs(dx || 1e-6), CARD_H / 2 / Math.abs(dy || 1e-6), 1);
    return { x: A.x + dx * t, y: A.y + dy * t };
  };
  const findKind = (word: string) =>
    response.kinds.find(
      (k) =>
        k.name === word ||
        k.reverse === word ||
        k.also?.includes(word) ||
        k.reverseAlso?.includes(word),
    );
  const said = selected ? title(g, selected) : "";

  return (
    <>
      <svg
        ref={svg}
        className={`tr-svg tr-board${tieFrom ? " is-tying" : ""}`}
        tabIndex={0}
        role="application"
        aria-roledescription="board"
        aria-label={`${tree.name}. Arrow keys move between cards, Shift and an arrow moves the card, T ties it to another, Enter opens, Escape clears.`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          press.current = null;
          setLive(null);
          setRubber(null);
        }}
        onKeyDown={keys}
      >
        <defs>
          <marker
            id={`arrow-${tree.id}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M0 0L10 5L0 10z" className="tr-arrow" />
          </marker>
        </defs>
        <g className="tr-lines">
          {(tree.ties ?? []).map((x) => {
            if (!places.has(x.a) || !places.has(x.b)) return null;
            const A = edge(x.a, x.b);
            const B = edge(x.b, x.a);
            const mx = (A.x + B.x) / 2;
            const my = (A.y + B.y) / 2;
            const kind = findKind(x.kind);
            // Above and below: the arrow points to the lower one, labelled with its word.
            const word = x.kind;
            const w = word.length * 7 + 18;
            return (
              <g key={x.id} className="tr-board-tie">
                <line
                  x1={A.x}
                  y1={A.y}
                  x2={B.x}
                  y2={B.y}
                  className="tr-line"
                  markerEnd={kind?.reverse ? `url(#arrow-${tree.id})` : undefined}
                />
                <rect
                  className="tr-board-label"
                  x={mx - w / 2}
                  y={my - 11}
                  width={w}
                  height={22}
                  rx={11}
                />
                <text x={mx} y={my + 4.5} textAnchor="middle" className="tr-board-word">
                  {word}
                </text>
              </g>
            );
          })}
          {rubber && (
            <Rubber
              from={centre(rubber.from)}
              to={
                rubber.missed
                  ? centre(rubber.from)
                  : rubber.over
                    ? edge(rubber.over, rubber.from)
                    : rubber
              }
              hold={rubber.missed ? "missed" : (rubber.over ?? "")}
              ms={rubber.missed ? 140 : 80}
              onHome={rubber.missed ? () => setRubber(null) : undefined}
            />
          )}
        </g>
        <g className="tr-cards">
          {[...places.keys()].map((k) => {
            const p = at(k);
            const person = g.people.get(k);
            const stub = !person?.path;
            const sub = person?.dates ?? (stub ? "No entry yet" : (person?.type ?? ""));
            return (
              <g
                key={k}
                data-key={k}
                className={`tr-card${k === selected ? " is-selected" : ""}${stub ? " is-stub" : ""}${live?.key === k ? " is-lifted" : ""}${tieFrom === k ? " is-path" : ""}${rubber?.over === k ? " is-target" : ""}`}
                transform={`translate(${p.x},${p.y})`}
              >
                <rect className="tr-box" width={CARD_W} height={CARD_H} rx={8} />
                {!stub && (
                  <>
                    <circle className="tr-avatar" cx={22} cy={CARD_H / 2} r={14} />
                    <text className="tr-initials" x={22} y={CARD_H / 2 + 4} textAnchor="middle">
                      {initials(title(g, k))}
                    </text>
                  </>
                )}
                <text className="tr-name" x={stub ? 12 : 44} y={24}>
                  {short(title(g, k), 18)}
                </text>
                <text className="tr-sub" x={stub ? 12 : 44} y={41}>
                  {short(sub, 24)}
                </text>
                {canWrite && !phone && (
                  <g
                    data-tool="tie"
                    className="tr-tie-handle"
                    role="button"
                    aria-label={`Tie ${title(g, k)} to another card`}
                  >
                    <title>Drag to another card to tie them</title>
                    <circle cx={CARD_W} cy={CARD_H / 2} r={7} />
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="sr-only" role="status" aria-live="polite">
        {tieFrom ? `Tying ${title(g, tieFrom)}: pick the other card.` : said}
      </div>
      {tieFrom && (
        <div className="tr-banner" role="status">
          <span>Pick the card to tie {title(g, tieFrom)} to.</span>
          <button type="button" className="quiet" onClick={() => setTieFrom(null)}>
            Cancel
          </button>
        </div>
      )}
      {ask && (
        <TieWord
          from={title(g, ask.a)}
          to={title(g, ask.b)}
          words={[...new Set([...WORDS, ...response.kinds.map((k) => k.name)])]}
          onPick={(w) => void tie(w)}
          onClose={() => setAsk(null)}
        />
      )}
    </>
  );
}

/**
 * The line of a tie being drawn. It follows the pointer one to one; when what it holds on to
 * changes (a card, nothing, or a miss) its end travels to the new place instead of jumping.
 */
function Rubber({
  from,
  to,
  hold,
  ms,
  onHome,
}: {
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** What its end is on: a card's key, "" for the pointer, or "missed". */
  hold: string;
  ms: number;
  /** It has gone back after a miss. */
  onHome: (() => void) | undefined;
}) {
  const line = useRef<SVGLineElement>(null);
  const end = useRef(to);
  const goal = useRef(to);
  goal.current = to;
  const moving = useRef(false);
  const draw = (x: number, y: number) => {
    end.current = { x, y };
    line.current?.setAttribute("x2", String(x));
    line.current?.setAttribute("y2", String(y));
  };
  useLayoutEffect(() => {
    if (!moving.current) draw(to.x, to.y);
  }, [to.x, to.y]);
  useLayoutEffect(() => {
    const start = end.current;
    moving.current = true;
    const stop = glide(null, ms, (t) => {
      const { x, y } = goal.current;
      draw(start.x + (x - start.x) * t, start.y + (y - start.y) * t);
      if (t < 1) return;
      moving.current = false;
      onHome?.();
    });
    return () => {
      stop();
      moving.current = false;
    };
  }, [hold]);
  return <line ref={line} className="tr-line is-rubber" x1={from.x} y1={from.y} />;
}

/** The word for a new tie on a board: one of the usual ones, or any typed. */
function TieWord({
  from,
  to,
  words,
  onPick,
  onClose,
}: {
  from: string;
  to: string;
  words: string[];
  onPick: (word: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div
      className="tr-pop tr-tie-word"
      role="dialog"
      aria-labelledby={`${id}-t`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <h3 id={`${id}-t`}>
        {from} → {to}
      </h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (typed.trim()) onPick(typed.trim().slice(0, 40));
        }}
      >
        <input
          ref={input}
          type="text"
          value={typed}
          maxLength={40}
          placeholder="Type a word, or pick one"
          aria-label="How they are tied"
          onChange={(e) => setTyped(e.target.value)}
        />
      </form>
      <div className="tr-words">
        {words.map((w) => (
          <button key={w} type="button" className="tr-chip-btn" onClick={() => onPick(w)}>
            {w}
          </button>
        ))}
      </div>
      <p className="tr-hint">
        Any word works on a board. Kept in this tree only; no entry is changed.
      </p>
      <button type="button" className="quiet" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

/** "+ Add entry" on a board: puts an entry, or a name with no entry, on it as a card. */
export function BoardAdd({
  tree,
  change,
  onAdded,
  onClose,
}: {
  tree: TreeLine;
  change: (fn: (file: TreesFile) => TreesFile) => Promise<void>;
  onAdded: (key: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [who, setWho] = useState<string | null>(null);
  async function add(key: string) {
    await changeTree(change, tree.id, (t) => ({
      ...t,
      cards: [...new Set([...(t.cards ?? []), key])],
    }));
    onAdded(key);
  }
  return (
    <div
      className="tr-pop tr-board-add"
      role="dialog"
      aria-labelledby={`${id}-t`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <h3 id={`${id}-t`}>Put an entry on the board</h3>
      <EntryCombobox
        labelledBy={`${id}-t`}
        value={who}
        open
        onChange={(p) => {
          setWho(p);
          if (p) void add(p);
        }}
        onCreate={(name) => void add(`?${name.trim()}`)}
      />
      <p className="tr-hint">A name with no entry yet is drawn as a dashed card.</p>
      <button type="button" className="quiet" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

/** A board's cards and ties, small, for its card on the Trees page. */
export function BoardShape({ tree }: { tree: TreeLine }) {
  const places = boardPlaces(tree);
  const ps = [...places.values()];
  if (ps.length === 0) return null;
  const x0 = Math.min(...ps.map((p) => p.x)) - 20;
  const y0 = Math.min(...ps.map((p) => p.y)) - 20;
  const x1 = Math.max(...ps.map((p) => p.x)) + CARD_W + 20;
  const y1 = Math.max(...ps.map((p) => p.y)) + CARD_H + 20;
  return (
    <svg className="tr-shape" viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} aria-hidden="true">
      {(tree.ties ?? []).map((x) => {
        const A = places.get(x.a);
        const B = places.get(x.b);
        if (!A || !B) return null;
        return (
          <path
            key={x.id}
            d={`M${A.x + CARD_W / 2},${A.y + CARD_H / 2} L${B.x + CARD_W / 2},${B.y + CARD_H / 2}`}
          />
        );
      })}
      {[...places.entries()].map(([k, p]) => (
        <rect key={k} x={p.x} y={p.y} width={CARD_W} height={CARD_H} rx={10} />
      ))}
    </svg>
  );
}
