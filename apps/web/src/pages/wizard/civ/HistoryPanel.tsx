/**
 * The History tab of the Places and History card: the events of the simulated past in date order
 * (wars, foundings, falls, plagues, voyages), with a filter on how important they are. Picking one
 * turns the map to it, moves the time control to the nearest moment and says what happened. The
 * first, simple form of the spec's timeline: no eras, no versions, no "split here".
 */
import { useEffect, useMemo, useState } from "react";
import type { ViewId } from "../../../wizard/index.ts";
import type { ExtensionContext } from "../extensions.ts";
import type { SessionState } from "../session.ts";
import {
  type HistoryItem,
  IMPORTANCE_WORDS,
  historyOf,
  nearestStep,
  timeStops,
} from "../../../wizard/features/civ.ts";
import { flyOnly } from "../features/store.ts";
import { Seg } from "../Seg.tsx";
import { civUi, setCivUi, useCivUi } from "./store.ts";
import { agoLong, agoShort } from "./years.ts";

const FILTERS = [
  { id: 1, text: "All", title: "Every event, the small ones too" },
  { id: 2, text: "Notable", title: "Notable and major events" },
  { id: 3, text: "Major", title: "Only the major events" },
] as const;

/** On a phone this many events are listed before "Show more": the page scrolls, not the list. */
const PHONE_FIRST = 15;

/** Picks an event: the map turns to it, at the nearest moment of the time control. */
export function useEventPick(state: SessionState, setView: (v: ViewId) => void) {
  const features = state.frame?.features;
  const years = state.inputs.stages.civilisations.years;
  const stops = useMemo(() => timeStops(features ?? [], years), [features, years]);
  return (e: HistoryItem) => {
    setCivUi({ event: e.id, step: nearestStep(stops, e.year), playing: false });
    flyOnly(e.position);
    setView("civ");
  };
}

export function HistoryBody({ ctx }: { ctx: ExtensionContext }) {
  const { state } = ctx;
  const ui = useCivUi();
  const features = state.frame?.features;
  const years = state.inputs.stages.civilisations.years;
  const stops = useMemo(() => timeStops(features ?? [], years), [features, years]);
  const all = useMemo(() => historyOf(features ?? [], 1), [features]);
  const events = useMemo(
    () => all.filter((e) => e.importance >= ui.importance),
    [all, ui.importance],
  );
  const pick = useEventPick(ctx.state, ctx.setView);
  const [more, setMore] = useState(false);
  // The picked event's words come into view inside the list.
  useEffect(() => {
    if (ui.event)
      document.querySelector(".ww-event-detail")?.scrollIntoView?.({ block: "nearest" });
  }, [ui.event]);
  const picked = all.find((e) => e.id === ui.event) ?? null;
  // A phone lists the first fifteen (and the picked one); the rest wait behind a button.
  const cut = ctx.phone && !more && events.length > PHONE_FIRST;
  const shown = cut ? events.filter((e, i) => i < PHONE_FIRST || e.id === ui.event) : events;

  return (
    <div className="ww-history">
      <p className="ww-hint">
        What happened, in date order. Pick an event to turn the map to it and set the time control
        to the nearest moment.
      </p>
      <div className="ww-history-filter">
        <span>
          Showing {events.length} of {all.length}:
        </span>
        <Seg
          label="How much history"
          items={FILTERS.map((f) => ({
            id: String(f.id),
            text: f.text,
            title: f.title,
            on: ui.importance === f.id,
            onClick: () => {
              setMore(false);
              setCivUi({ importance: f.id });
            },
          }))}
        />
      </div>
      {events.length === 0 ? (
        <p className="ww-hint">Nothing this important happened.</p>
      ) : (
        <ol className="ww-history-list" aria-label="Events in date order">
          {shown.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className={`wf-row ww-event is-${e.importance}${e.id === ui.event ? " is-picked" : ""}`}
                aria-pressed={e.id === ui.event}
                data-event-id={e.id}
                onClick={() => (e.id === civUi().event ? setCivUi({ event: null }) : pick(e))}
              >
                <time dateTime={String(e.year)} title={agoLong(e.year)}>
                  {agoShort(e.year)}
                </time>
                <span>{e.title}</span>
              </button>
              {e.id === ui.event && picked && (
                <div className="ww-event-detail" role="status">
                  <p>{picked.text}</p>
                  <p className="ww-hint">
                    {agoLong(picked.year)} · {IMPORTANCE_WORDS[picked.importance]} ·{" "}
                    {picked.kind === "battle"
                      ? "a battle"
                      : picked.kind === "campaign"
                        ? "a voyage or march"
                        : picked.type.replace(/-/g, " ")}
                    {stops[ui.step] && stops[ui.step]!.year !== picked.year
                      ? `. The map shows ${stops[ui.step]!.step === stops.length - 1 ? "now" : agoLong(stops[ui.step]!.year)}, the nearest moment.`
                      : ""}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {cut && (
        <button type="button" className="ww-ghost ww-history-more" onClick={() => setMore(true)}>
          Show {events.length - shown.length} more
        </button>
      )}
    </div>
  );
}
