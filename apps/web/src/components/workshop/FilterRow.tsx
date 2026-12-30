import {
  CARD_KIND_NAMES,
  CARD_KINDS,
  CARD_STANDING_NAMES,
  type CardStanding,
  type CardView,
} from "@frontier/schema";
import { X } from "lucide-react";
import { Icon } from "../ui/Icon.tsx";
import { KIND_ICONS } from "./CardFace.tsx";
import {
  ALL_CARDS,
  type CardFilter,
  isFiltered,
  type Order,
  ORDERS,
  STANDINGS,
} from "./sorting.ts";

/** Shows only some kinds of card, or one state, and orders the list (stage 91). */
export function FilterRow({
  cards,
  filter,
  onFilter,
  order,
  onOrder,
}: {
  cards: readonly CardView[];
  filter: CardFilter;
  onFilter: (f: CardFilter) => void;
  order: Order;
  /** Left out on the canvas, which is arranged by hand. */
  onOrder?: (o: Order) => void;
}) {
  const kinds = CARD_KINDS.filter(
    (k) => filter.kinds.includes(k) || cards.some((c) => c.kind === k),
  );
  const states = STANDINGS.filter(
    (s) => filter.standing === s || cards.some((c) => c.standing === s),
  );
  return (
    <div className="ws-sift" role="group" aria-label="Filter the cards">
      {kinds.map((k) => {
        const on = filter.kinds.includes(k);
        return (
          <button
            key={k}
            type="button"
            className={`ws-sift-kind ws-${k}`}
            aria-pressed={on}
            onClick={() =>
              onFilter({
                ...filter,
                kinds: on ? filter.kinds.filter((o) => o !== k) : [...filter.kinds, k],
              })
            }
          >
            <Icon icon={KIND_ICONS[k]} size="sm" /> {CARD_KIND_NAMES[k]}{" "}
            <small>{cards.filter((c) => c.kind === k).length}</small>
          </button>
        );
      })}
      <select
        aria-label="State"
        value={filter.standing ?? ""}
        onChange={(e) =>
          onFilter({ ...filter, standing: (e.target.value || null) as CardStanding | null })
        }
      >
        <option value="">Any state</option>
        {states.map((s) => (
          <option key={s} value={s}>
            {CARD_STANDING_NAMES[s]}
          </option>
        ))}
      </select>
      {onOrder && (
        <select aria-label="Order" value={order} onChange={(e) => onOrder(e.target.value as Order)}>
          {Object.entries(ORDERS).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      )}
      {isFiltered(filter) && (
        <button type="button" className="ws-button is-quiet" onClick={() => onFilter(ALL_CARDS)}>
          <Icon icon={X} size="sm" /> Show all
        </button>
      )}
    </div>
  );
}
