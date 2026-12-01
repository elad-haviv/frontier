/**
 * The travel-time tool: two places, a way of travelling and a season; the route is drawn on the
 * map and this says how long it takes and where the time goes. Used on the surface and in a region.
 */
import { Repeat } from "lucide-react";
import { Icon } from "../../../components/ui/Icon.tsx";
import {
  type PlaceRef,
  type Route,
  type RouteResult,
  type TravelPlace,
  MODE_INFO,
  SEASONS,
  SEASON_TITLES,
  TRAVEL_MODES,
  daysText,
  roundDays,
} from "../../../wizard/travel/index.ts";
import { Seg } from "../Seg.tsx";
import { PlacePick } from "./PlacePick.tsx";
import { type StoryUi, setStoryUi } from "./store.ts";

const MODE_SHORT = { foot: "Foot", horse: "Horse", ship: "Ship", magic: "Magic" } as const;
const km = (v: number): string => `${Math.round(v).toLocaleString("en")} km`;

export function Breakdown({ route }: { route: Route }) {
  const rows = route.breakdown;
  return (
    <table className="st-breakdown">
      <caption className="ww-sr">Where the time goes</caption>
      <thead>
        <tr>
          <th scope="col">Ground</th>
          <th scope="col">Distance</th>
          <th scope="col">Time</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <th scope="row">{r.label}</th>
            <td>{km(r.km)}</td>
            <td>
              <span className="st-bar" aria-hidden="true">
                <i
                  style={{
                    width: `${Math.max(2, Math.round((100 * r.days) / Math.max(route.days, 1e-9)))}%`,
                  }}
                />
              </span>
              {daysText(r.days)}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Whole way</th>
          <td>{km(route.km)}</td>
          <td>{daysText(route.days)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export function TravelResult({ result }: { result: RouteResult }) {
  if (!result.ok) {
    return (
      <div className="st-result is-none" role="status">
        <p className="st-big">No way</p>
        <p>{result.reason}</p>
        {result.hint && <p className="ww-hint">{result.hint}</p>}
      </div>
    );
  }
  const r = result;
  return (
    <div className="st-result" role="status" data-testid="travel-result">
      <p className="st-big">
        <b data-testid="travel-days">{daysText(r.days)}</b>
        <span>
          {" "}
          {MODE_INFO[r.mode].short} in {r.season}
        </span>
      </p>
      <p className="st-sub">
        {km(r.km)} along the way, {km(r.straightKm)} in a straight line.
      </p>
      <Breakdown route={r} />
      <p className="st-season">{r.seasonNote}</p>
      {r.passes.length > 0 && (
        <p className="st-passes">
          <b>Passes:</b>{" "}
          {r.passes
            .slice(0, 8)
            .map((p) => `${p.name} (${km(p.atKm)})`)
            .join(", ")}
          {r.passes.length > 8 ? ` and ${r.passes.length - 8} more` : ""}.
        </p>
      )}
    </div>
  );
}

export function TravelPanel({
  ui,
  places,
  result,
  ready,
  onAddStatement,
}: {
  ui: StoryUi;
  places: readonly TravelPlace[];
  result: RouteResult | null;
  /** The map has what a route needs. */
  ready: boolean;
  /** Writes the route as a story statement. */
  onAddStatement: (a: PlaceRef, b: PlaceRef, days: number) => void;
}) {
  const setEnd = (which: "a" | "b") => (ref: PlaceRef | null) =>
    setStoryUi({ [which]: ref, picking: null, focus: null });
  const swap = () => setStoryUi({ a: ui.b, b: ui.a });
  return (
    <section className="ww-controls st-panel" aria-labelledby="st-travel-h">
      <h2 id="st-travel-h" tabIndex={-1}>
        Travel times
      </h2>
      <p className="ww-hint">
        How long it takes to get from one place to another, and where the time goes. The way follows
        the land, the roads and the water of the map, and the season.
      </p>
      {!ready && (
        <p className="ww-stale-note">
          Build the world first: heights, water and biomes are needed.
        </p>
      )}
      <div className="st-ends">
        <PlacePick
          label="From"
          value={ui.a}
          places={places}
          onChange={setEnd("a")}
          picking={ui.picking === "a"}
          onPickMap={() => setStoryUi({ picking: ui.picking === "a" ? null : "a", focus: null })}
        />
        <button
          type="button"
          className="ww-icon st-swap"
          aria-label="Swap the two places"
          title="Swap the two places"
          onClick={swap}
        >
          <Icon icon={Repeat} size="sm" />
        </button>
        <PlacePick
          label="To"
          value={ui.b}
          places={places}
          onChange={setEnd("b")}
          picking={ui.picking === "b"}
          onPickMap={() => setStoryUi({ picking: ui.picking === "b" ? null : "b", focus: null })}
        />
      </div>
      <Seg
        label="Way of travelling"
        className="ww-seg st-seg"
        items={TRAVEL_MODES.map((m) => ({
          id: m,
          text: MODE_SHORT[m],
          on: ui.mode === m,
          title: MODE_INFO[m].about,
          onClick: () => setStoryUi({ mode: m, focus: null }),
        }))}
      />
      <p className="ww-hint">{MODE_INFO[ui.mode].about}</p>
      <Seg
        label="Season"
        className="ww-seg st-seg"
        items={SEASONS.map((s) => ({
          id: s,
          text: SEASON_TITLES[s],
          on: ui.season === s,
          onClick: () => setStoryUi({ season: s, focus: null }),
        }))}
      />
      {result ? (
        <TravelResult result={result} />
      ) : (
        <p className="ww-hint st-empty">
          Choose two places, or press &ldquo;On the map&rdquo; and click the map, to see the way and
          how long it takes.
        </p>
      )}
      {result?.ok && ui.a && ui.b && (
        <button
          type="button"
          className="ww-ghost"
          onClick={() => onAddStatement(ui.a!, ui.b!, Math.max(0.5, roundDays(result.days)))}
        >
          Make this a story statement
        </button>
      )}
      <p className="ww-hint st-later">
        <b>Coming later:</b> river boats, carts and caravans, rest days and supplies, travel across
        the timeline (roads that did not exist yet), and travel between the stars.
      </p>
    </section>
  );
}
