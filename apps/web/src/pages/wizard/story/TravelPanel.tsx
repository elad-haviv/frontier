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
  type SeasonReport,
  type TravelPlace,
  MODE_INFO,
  SEASONS,
  SEASON_TITLES,
  TRAVEL_MODES,
  daysText,
  roundDays,
  timeText,
} from "../../../wizard/travel/index.ts";
import type { Vec3 } from "../../../wizard/index.ts";
import { Seg } from "../Seg.tsx";
import { PlacePick } from "./PlacePick.tsx";
import { showMap } from "./pickUi.ts";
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
              {daysText(roundDays(r.days, route.approx), {
                mode: route.mode,
                approx: route.approx,
              })}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">Whole way</th>
          <td>{km(route.km)}</td>
          <td>{daysText(route.shownDays, { mode: route.mode, approx: route.approx })}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** The four seasons side by side, the one asked for in bold. */
function SeasonStrip({ report, route }: { report: SeasonReport; route: Route }) {
  return (
    <p className="st-strip" data-testid="season-strip">
      {SEASONS.map((s, i) => (
        <span key={s} className={s === route.season ? "is-now" : undefined}>
          {i > 0 ? " \u00b7 " : ""}
          {SEASON_TITLES[s]} {report.shown[s] === null ? "no way" : report.shown[s]}
        </span>
      ))}
      <span> days</span>
    </p>
  );
}

export function TravelResult({
  result,
  seasons,
  onRegionNear,
}: {
  result: RouteResult;
  seasons?: SeasonReport | null;
  /** Opens the Regions tool with a draft centred on the middle of the way. Absent inside a region. */
  onRegionNear?: (centre: Vec3) => void;
}) {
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
  const middle = r.points[Math.floor(r.points.length / 2)]!;
  return (
    <div className="st-result" role="status" data-testid="travel-result">
      <p className="st-big">
        <b data-testid="travel-days">{timeText(r)}</b>
        <span>
          {" "}
          {MODE_INFO[r.mode].short} in {r.season}
        </span>
      </p>
      <p className="st-sub">
        {km(r.km)} along the way, {km(r.straightKm)} in a straight line.
      </p>
      <Breakdown route={r} />
      {seasons && <SeasonStrip report={seasons} route={r} />}
      <p className="st-season">{seasons ? seasons.note : r.seasonNote}</p>
      {r.approx && (
        <p className="st-approx" data-testid="travel-approx">
          Measured on the world map, where a cell is about {Math.round(r.cellKm / 10) * 10} km wide,
          so expect it to be out by about a fifth either way.{" "}
          {onRegionNear && (
            <>
              <button type="button" className="st-link" onClick={() => onRegionNear(middle)}>
                Open a region here
              </button>{" "}
              for a closer figure.
            </>
          )}
        </p>
      )}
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
  seasons,
  ready,
  onAddStatement,
  onRegionNear,
}: {
  ui: StoryUi;
  places: readonly TravelPlace[];
  result: RouteResult | null;
  seasons?: SeasonReport | null;
  onRegionNear?: (centre: Vec3) => void;
  /** The map has what a route needs. */
  ready: boolean;
  /** Writes the route as a story statement. */
  onAddStatement: (a: PlaceRef, b: PlaceRef, days: number) => void;
}) {
  const setEnd = (which: "a" | "b") => (ref: PlaceRef | null) =>
    setStoryUi({ [which]: ref, picking: null, focus: null });
  const pickMap = (which: "a" | "b") => () => {
    const on = ui.picking !== which;
    setStoryUi({ picking: on ? which : null, focus: null });
    if (on) showMap();
  };
  const hint = ui.picking
    ? null
    : !ui.a
      ? "Click a place on the map for From, or press \u201cOn the map\u201d to set any point."
      : !ui.b
        ? "Click a place on the map for To."
        : "Click a place on the map to change To.";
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
          onPickMap={pickMap("a")}
          field="a"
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
          onPickMap={pickMap("b")}
          field="b"
        />
      </div>
      {hint && (
        <p className="ww-hint st-clickhint" data-testid="travel-hint">
          {hint}
        </p>
      )}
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
        <TravelResult
          result={result}
          seasons={seasons ?? null}
          {...(onRegionNear ? { onRegionNear } : {})}
        />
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
          onClick={() => onAddStatement(ui.a!, ui.b!, Math.max(0.5, result.shownDays))}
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
