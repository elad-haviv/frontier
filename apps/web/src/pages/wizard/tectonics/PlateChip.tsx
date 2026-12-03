/**
 * A small button on the map, shown while a plate is open (outlined) and its row in the list is out
 * of sight: it takes the person to the row. A click on a plate leaves the page where it is, so the
 * map stays whole; this is the way down to the row when the person wants it.
 */
import { ArrowDown } from "lucide-react";
import { useEffect, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";

/** The first line of a plate's row: what must be in sight for the row to count as seen. */
const summaryOf = (plate: number): HTMLElement | null =>
  document.querySelector<HTMLElement>(`.ww-plate[data-plate="${plate}"] > details > summary`);

export function PlateChip({ plate, name }: { plate: number | null; name: string }) {
  // Whether the row's first line is out of sight (false until it is known).
  const [away, setAway] = useState(false);
  useEffect(() => {
    setAway(false);
    if (plate === null) return;
    const el = summaryOf(plate);
    if (!el || typeof IntersectionObserver === "undefined") return;
    // The foot of the page has the Run bar over it: a row under it is out of sight too.
    const watch = new IntersectionObserver(([hit]) => setAway(!hit?.isIntersecting), {
      threshold: 1,
      rootMargin: "0px 0px -64px 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [plate]);
  if (plate === null || !away) return null;
  return (
    <button
      type="button"
      className="ww-plate-chip"
      data-testid="plate-chip"
      data-nodrag
      data-occupies
      onClick={() => {
        const el = summaryOf(plate);
        if (!el) return;
        el.scrollIntoView({ block: "center", behavior: "auto" });
        el.focus({ preventScroll: true });
      }}
    >
      <span>{name} open · show in list</span>
      <Icon icon={ArrowDown} size="sm" />
    </button>
  );
}
