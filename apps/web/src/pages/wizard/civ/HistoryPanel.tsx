/**
 * The History list: the events of the simulated past in date order (wars, foundings, falls,
 * plagues, voyages), with a filter on how important they are. Picking one turns the map to it,
 * moves the time control to the nearest moment and says what happened. The first, simple form of
 * the spec's timeline: no eras, no versions, no "split here".
 */
import { History } from "lucide-react";
import { useEffect, useMemo } from "react";
import type { ExtensionContext } from "../extensions.ts";
import {
  type HistoryItem,
  IMPORTANCE_WORDS,
  historyOf,
  nearestStep,
  timeStops,
  yearLabel,
  yearWords,
} from "../../../wizard/features/civ.ts";
import { flyOnly } from "../features/store.ts";
import { Seg } from "../Seg.tsx";
import { civUi, setCivUi, useCivUi } from "./store.ts";

const FILTERS = [
  { id: 1, text: "All", title: "Every event, the small ones too" },
  { id: 2, text: "Notable", title: "Notable and major events" },
  { id: 3, text: "Major", title: "Only the major events" },
] as const;

export function HistoryPanel({ ctx }: { ctx: ExtensionContext }) {
  const { state, selected } = ctx;
  const ui = useCivUi();
  const features = state.frame?.features;
  const stops = useMemo(
    () => timeStops(features ?? [], state.inputs.stages.civilisations.years),
    [features, state.inputs.stages.civilisations.years],
  );
  const all = useMemo(() => historyOf(features ?? [], 1), [features]);
  const events = useMemo(
    () => all.filter((e) => e.importance >= ui.importance),
    [all, ui.importance],
  );
  // The picked event's words come into view inside the list.
  useEffect(() => {
    if (ui.event)
      document.querySelector(".ww-event-detail")?.scrollIntoView?.({ block: "nearest" });
  }, [ui.event]);
  if (all.length === 0) return null;
  const picked = all.find((e) => e.id === ui.event) ?? null;

  const pick = (e: HistoryItem) => {
    const step = nearestStep(stops, e.year);
    setCivUi({ event: e.id, step, playing: false });
    flyOnly(e.position);
    ctx.setView("civ");
  };

  return (
    <details className="ww-history" open={selected === "civilisations" ? true : undefined}>
      <summary>
        <History size={14} aria-hidden="true" /> History{" "}
        <span className="wf-count">{events.length}</span>
      </summary>
      <div className="wf-body">
        <p className="ww-hint">
          What happened, in date order. Pick an event to turn the map to it and set the time control
          to the nearest moment.
        </p>
        <Seg
          label="How much history"
          items={FILTERS.map((f) => ({
            id: String(f.id),
            text: f.text,
            title: f.title,
            on: ui.importance === f.id,
            onClick: () => setCivUi({ importance: f.id }),
          }))}
        />
        {events.length === 0 ? (
          <p className="ww-hint">Nothing this important happened.</p>
        ) : (
          <ol className="ww-history-list" aria-label="Events in date order">
            {events.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  className={`wf-row ww-event is-${e.importance}${e.id === ui.event ? " is-picked" : ""}`}
                  aria-pressed={e.id === ui.event}
                  data-event-id={e.id}
                  onClick={() => (e.id === civUi().event ? setCivUi({ event: null }) : pick(e))}
                >
                  <time dateTime={String(e.year)} title={yearWords(e.year)}>
                    {yearLabel(e.year)}
                  </time>
                  <span>{e.title}</span>
                </button>
                {e.id === ui.event && picked && (
                  <div className="ww-event-detail" role="status">
                    <p>{picked.text}</p>
                    <p className="ww-hint">
                      {yearWords(picked.year)} · {IMPORTANCE_WORDS[picked.importance]} ·{" "}
                      {picked.kind === "battle"
                        ? "a battle"
                        : picked.kind === "campaign"
                          ? "a voyage or march"
                          : picked.type.replace(/-/g, " ")}
                      {stops[ui.step] && stops[ui.step]!.year !== picked.year
                        ? `. The map shows ${stops[ui.step]!.step === stops.length - 1 ? "now" : stops[ui.step]!.words}, the nearest moment.`
                        : ""}
                    </p>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
