import type { BoardGroup, BoardView, CardView } from "@frontier/schema";
import { CARD_WIDTH, GROUP_WIDTH } from "@frontier/schema";
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { CardFace, cardClass } from "./CardFace.tsx";

/** Where a dragged card is let go: in a group, before a card or last, or loose on the canvas. */
export type Drop = { group: string; before: string | null } | { group: null; x: number; y: number };

interface Drag {
  card: CardView;
  /** The pointer, and where on the card it holds it. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  width: number;
}

const EDGE = 48;
const START = 5;

/** A card that is opened by a press or Enter, and selected with Shift. */
export function CardButton({
  card,
  open,
  selected,
  fresh = false,
  className = "",
  style,
  onOpen,
  onSelect,
  onPointerDown,
}: {
  card: CardView;
  open: boolean;
  selected: boolean;
  fresh?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onOpen: () => void;
  onSelect: () => void;
  onPointerDown?: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const press = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) =>
    e.shiftKey || e.ctrlKey || e.metaKey ? onSelect() : onOpen();
  return (
    <div
      role="button"
      tabIndex={0}
      data-card={card.id}
      aria-pressed={selected}
      className={`${cardClass(card)}${open ? " is-open" : ""}${selected ? " is-selected" : ""}${fresh ? " is-new" : ""} ${className}`}
      style={style}
      onPointerDown={onPointerDown}
      onClick={press}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        press(e);
      }}
    >
      <CardFace card={card} />
    </div>
  );
}

/**
 * The board as a canvas (stage 90): groups and loose cards, each dragged by hand. Dragging is for a
 * pointer; the card's panel moves it between groups for keys and for a phone.
 */
export function Canvas({
  board,
  cards,
  open,
  selected,
  fresh,
  onOpen,
  onSelect,
  onDrop,
  onMoveGroup,
  groupMenu,
}: {
  board: BoardView;
  /** The cards shown. */
  cards: readonly CardView[];
  open: string | null;
  selected: ReadonlySet<string>;
  fresh: ReadonlySet<string>;
  onOpen: (id: string) => void;
  onSelect: (id: string) => void;
  onDrop: (card: string, to: Drop) => void;
  onMoveGroup: (group: string, x: number, y: number) => void;
  groupMenu: (group: BoardGroup) => ReactNode;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  /** The click that ends a drag is not a press. */
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const at = (e: { clientX: number; clientY: number }, dx: number, dy: number) => {
    const r = inner.current!.getBoundingClientRect();
    return {
      x: Math.round(Math.max(0, e.clientX - dx - r.left)),
      y: Math.round(Math.max(0, e.clientY - dy - r.top)),
    };
  };

  /** Follows the pointer from a press until it is let go, past the first few pixels. */
  const follow = (
    e: ReactPointerEvent<HTMLElement>,
    box: HTMLElement,
    move: (e: PointerEvent, dx: number, dy: number, width: number) => void,
    end: (e: PointerEvent | null, dx: number, dy: number) => void,
  ) => {
    if (e.button !== 0 || !e.isPrimary) return;
    stop.current?.();
    const r = box.getBoundingClientRect();
    const [dx, dy, sx, sy] = [e.clientX - r.left, e.clientY - r.top, e.clientX, e.clientY];
    const id = e.pointerId;
    let going = false;
    dragged.current = false;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      if (!going && Math.hypot(ev.clientX - sx, ev.clientY - sy) < START) return;
      going = true;
      dragged.current = true;
      // Held near an edge, the canvas moves on under it.
      const c = canvas.current!.getBoundingClientRect();
      const push = (p: number, low: number, high: number) =>
        p < low + EDGE ? -14 : p > high - EDGE ? 14 : 0;
      canvas.current!.scrollBy(
        push(ev.clientX, c.left, c.right),
        push(ev.clientY, c.top, c.bottom),
      );
      move(ev, dx, dy, r.width);
    };
    const finish = (ev: PointerEvent | null) => {
      stop.current?.();
      if (going) end(ev, dx, dy);
    };
    const onUp = (ev: PointerEvent) => ev.pointerId === id && finish(ev);
    const onCancel = (ev: PointerEvent) => ev.pointerId === id && finish(null);
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || !going) return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    stop.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      stop.current = null;
    };
  };

  const under = (e: PointerEvent) => document.elementFromPoint(e.clientX, e.clientY);

  const grabCard = (e: ReactPointerEvent<HTMLElement>, card: CardView) =>
    follow(
      e,
      e.currentTarget,
      (ev, dx, dy, width) => {
        setDrag({ card, x: ev.clientX, y: ev.clientY, dx, dy, width });
        setOver(under(ev)?.closest<HTMLElement>("[data-ws-group]")?.dataset.wsGroup ?? null);
      },
      (ev, dx, dy) => {
        setDrag(null);
        setOver(null);
        const el = ev && under(ev);
        if (!el || !canvas.current?.contains(el)) return;
        const group = el.closest<HTMLElement>("[data-ws-group]")?.dataset.wsGroup;
        if (!group) return onDrop(card.id, { group: null, ...at(ev, dx, dy) });
        const beside = el.closest<HTMLElement>("[data-card]")?.dataset.card ?? null;
        if (beside !== card.id) onDrop(card.id, { group, before: beside });
      },
    );

  const grabGroup = (e: ReactPointerEvent<HTMLElement>, g: BoardGroup) => {
    if ((e.target as Element).closest("button")) return;
    follow(
      e,
      e.currentTarget.parentElement!,
      (ev, dx, dy) => setMoving({ id: g.id, ...at(ev, dx, dy) }),
      (ev, dx, dy) => {
        setMoving(null);
        if (!ev) return;
        const to = at(ev, dx, dy);
        onMoveGroup(g.id, to.x, to.y);
      },
    );
  };

  const card = (c: CardView, loose = false) => (
    <CardButton
      key={c.id}
      card={c}
      open={open === c.id}
      selected={selected.has(c.id)}
      fresh={fresh.has(c.id)}
      className={`${loose ? "is-loose" : ""}${drag?.card.id === c.id ? " is-lifted" : ""}`}
      {...(loose ? { style: { left: c.x, top: c.y, width: CARD_WIDTH } } : {})}
      onOpen={() => !dragged.current && onOpen(c.id)}
      onSelect={() => !dragged.current && onSelect(c.id)}
      onPointerDown={(e) => grabCard(e, c)}
    />
  );

  const loose = cards.filter((c) => c.group === null);
  // Room past the last thing on each side, so there is always somewhere to put a card down.
  const wide = Math.max(0, ...board.groups.map((g) => g.x), ...loose.map((c) => c.x));
  const tall = Math.max(
    0,
    ...board.groups.map((g) => g.y + 80 + 130 * cards.filter((c) => c.group === g.id).length),
    ...loose.map((c) => c.y + 160),
  );

  return (
    <div className="ws-canvas" ref={canvas}>
      <div
        className="ws-inner"
        ref={inner}
        style={{ width: wide + GROUP_WIDTH * 2, height: tall + 260 }}
      >
        {board.groups.map((g) => {
          const mine = cards.filter((c) => c.group === g.id);
          const place = moving?.id === g.id ? moving : g;
          return (
            <section
              key={g.id}
              data-ws-group={g.id}
              aria-label={g.name}
              className={`ws-group${over === g.id ? " is-over" : ""}`}
              style={{ left: place.x, top: place.y, width: GROUP_WIDTH }}
            >
              <header onPointerDown={(e) => grabGroup(e, g)}>
                <h2 dir="auto">{g.name}</h2>
                <small>{mine.length}</small>
                {groupMenu(g)}
              </header>
              {mine.map((c) => card(c))}
              {mine.length === 0 && <p className="ws-hint">Drag a card here.</p>}
            </section>
          );
        })}
        {loose.map((c) => card(c, true))}
      </div>
      {drag &&
        createPortal(
          <div
            className={`${cardClass(drag.card)} ws-dragged ws-page`}
            style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.width }}
          >
            <CardFace card={drag.card} />
          </div>,
          document.body,
        )}
    </div>
  );
}
