/**
 * Where a map lies on its globe (stage 41), for Suggest biomes' latitude: the tiny globe drawn on
 * the bar's button and larger in its popover, and the popover's body (on a phone, the detail under
 * the Options row): where the latitude and span were read, the way to the globe, and the switch
 * between following the globe and setting them by hand.
 * See docs/designs/stage-41-globe-child-biomes.md.
 */
import { makeView, outline, type Position, type Space } from "@frontier/geo";
import { ArrowUpRight } from "lucide-react";
import { type KeyboardEvent, type RefObject } from "react";
import { mapUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { latText, spanText, type Whereabouts } from "../../map/whereItLies.ts";

const SPHERE: Space = { kind: "sphere", radius: null, unit: "" };

/** A globe of `size` pixels turned to the place, with the place on it and, large, its band. */
export function TinyGlobe(p: {
  size: number;
  where: Pick<Whereabouts, "shapes" | "marker" | "south" | "north" | "lat"> | null;
  band?: boolean;
  stale?: boolean;
}) {
  const { size, where } = p;
  const r = size / 2 - 1.5;
  const lons = where?.shapes.flatMap((s) => s.points.map((q) => q[0])) ?? [];
  const lon = lons.length ? (Math.min(...lons) + Math.max(...lons)) / 2 : 12;
  const view = makeView({ kind: "globe", lon, lat: (where?.lat ?? 28) * 0.5, k: r }, size, size);
  /** The visible runs of a line of positions, as an SVG path. */
  const path = (line: Position[], close = false) => {
    let d = "";
    let pen = false;
    for (const q of line) {
      const s = view.project(q);
      if (!s) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${s[0].toFixed(1)} ${s[1].toFixed(1)}`;
      pen = true;
    }
    return d && close ? `${d}Z` : d;
  };
  const along = (lat: number) =>
    Array.from({ length: 73 }, (_, i): Position => [lon - 180 + i * 5, lat]);
  const big = size > 60;
  const lines: string[] = [];
  if (size > 40) {
    for (let lat = -60; lat <= 60; lat += 30) lines.push(path(along(lat)));
    for (let m = -180; m < 180; m += 30) {
      lines.push(path(Array.from({ length: 37 }, (_, i): Position => [m, -90 + i * 5])));
    }
  }
  return (
    <svg
      className="tiny-globe"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      <circle cx={size / 2} cy={size / 2} r={r} className="tiny-globe-sea" />
      {lines.map((d, i) => (
        <path key={i} d={d} className="tiny-globe-grid" />
      ))}
      {where && p.band && (
        <>
          <path d={path(along(where.north))} className="tiny-globe-band" />
          <path d={path(along(where.south))} className="tiny-globe-band" />
        </>
      )}
      {where &&
        (where.marker
          ? where.shapes.slice(0, 1).map((s, i) => {
              const at = view.project(s.points[0] as Position);
              return (
                at && (
                  <circle
                    key={i}
                    cx={at[0]}
                    cy={at[1]}
                    r={big ? 4.5 : 2.6}
                    className="tiny-globe-marker"
                  />
                )
              );
            })
          : where.shapes.map((s, i) => (
              <path
                key={i}
                d={path(
                  outline(SPHERE, s.points as Position[], { curve: s.curve, closed: s.closed })
                    .line,
                  s.closed,
                )}
                className={`tiny-globe-place${p.stale ? " is-stale" : ""}${s.closed ? "" : " is-line"}`}
              />
            )))}
    </svg>
  );
}

/** Follow the globe · Set by hand. Arrows move within it, as in a radio group. */
export function FollowSwitch(p: {
  follow: boolean;
  onFollow: (follow: boolean) => void;
  first?: RefObject<HTMLButtonElement | null> | undefined;
}) {
  const keys = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const other = e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
      `[aria-checked="${e.currentTarget.getAttribute("aria-checked") === "true" ? "false" : "true"}"]`,
    );
    other?.focus();
  };
  return (
    <div className="follow-switch" role="radiogroup" aria-label="Latitude and span">
      <button
        ref={p.follow ? p.first : undefined}
        type="button"
        role="radio"
        aria-checked={p.follow}
        tabIndex={p.follow ? 0 : -1}
        onClick={() => p.onFollow(true)}
        onKeyDown={keys}
      >
        Follow the globe
      </button>
      <button
        ref={p.follow ? undefined : p.first}
        type="button"
        role="radio"
        aria-checked={!p.follow}
        tabIndex={p.follow ? -1 : 0}
        onClick={() => p.onFollow(false)}
        onKeyDown={keys}
      >
        Set by hand
      </button>
    </div>
  );
}

/** The sentence on where the latitude and span were read. */
export function whereWords(where: Whereabouts, mapTitle: string): string {
  const name = where.place.name ?? mapTitle;
  const kind = where.place.kind === "group" ? "group" : where.place.kind;
  if (where.via) {
    return `Read from ${name}’s place on ${where.via.title}, which lies on ${where.globe.title} as ${where.via.place}. Move it on ${where.via.title}, or ${where.via.title} on the globe, and the next suggestion follows it.`;
  }
  if (where.marker) {
    const scale =
      where.span === null
        ? "This map has no scale, so the usual 10° is used."
        : `A marker has no size, so the span comes from this map's scale, at ${Math.round(where.kmPerDegree).toLocaleString("en")} km a degree${where.radius ? "" : ` (${where.globe.title} has no radius, so Earth's is used)`}.`;
    return `Read from the ${name} marker on ${where.globe.title}. ${scale}`;
  }
  return `Read from the ${name} ${kind} on ${where.globe.title}, from its north and south edges. Move or reshape the ${kind} there and the next suggestion follows it.`;
}

/** The popover's body, or a phone's detail under the Options row (without the globe). */
export function WhereBody(p: {
  mapTitle: string;
  /** The place followed; null when the globe can't be read. */
  where: Whereabouts | null;
  /** What was kept with the map, for a globe that can't be read. */
  kept: { lat: number; span: number | null; title: string } | null;
  others: Whereabouts[];
  onPick: (index: number) => void;
  picked: number;
  /** What the map's own scale gives, in the globe's degrees; null without a scale. */
  scaleSpan: number | null;
  follow: boolean;
  onFollow: (follow: boolean) => void;
  first?: RefObject<HTMLButtonElement | null> | undefined;
  phone: boolean;
}) {
  const { where, kept } = p;
  const span = where ? (where.span ?? p.scaleSpan) : (kept?.span ?? null);
  const lat = where ? where.lat : (kept?.lat ?? 0);
  const differs =
    where &&
    !where.marker &&
    where.span !== null &&
    p.scaleSpan !== null &&
    Math.abs(where.span - p.scaleSpan) > p.scaleSpan / 4;
  const open = where ? (where.via ?? { id: where.globe.id, title: where.globe.title }) : null;
  return (
    <>
      {!p.phone && (
        <div className="where-row">
          <TinyGlobe size={112} where={where} band stale={!where} />
          <dl>
            <dt>Middle</dt>
            <dd>{latText(lat)}</dd>
            <dt>N–S span</dt>
            <dd>
              {span !== null ? spanText(span) : "10°"}{" "}
              {where && (
                <small>
                  {where.marker
                    ? "this map's scale"
                    : `${latText(where.south)} to ${latText(where.north)}`}
                </small>
              )}
            </dd>
          </dl>
        </div>
      )}
      {where ? (
        <p>{whereWords(where, p.mapTitle)}</p>
      ) : (
        <p className="warn">
          {kept?.title ?? "The globe"} isn't on this device just now, so this is what was kept with{" "}
          {p.mapTitle} when a suggestion was last accepted. It is read again when the globe is.
        </p>
      )}
      {differs && <p>This map&apos;s scale gives {spanText(p.scaleSpan!)}.</p>}
      {p.others.length > 1 && (
        <label className="where-pick">
          Placed on
          <select value={p.picked} onChange={(e) => p.onPick(Number(e.target.value))}>
            {p.others.map((o, i) => (
              <option key={`${o.globe.id}:${o.place.id}:${o.via?.id ?? ""}`} value={i}>
                {o.globe.title}
                {o.via ? `, through ${o.via.title}` : ""} ({latText(o.lat)})
              </option>
            ))}
          </select>
        </label>
      )}
      {where && open && (
        <Link className="where-open" to={`${mapUrl(open.id, where.place.id)}&edit=1`}>
          Open {open.title} at {where.place.name ?? p.mapTitle}
          <ArrowUpRight size={14} aria-hidden />
        </Link>
      )}
      <FollowSwitch follow={p.follow} onFollow={p.onFollow} first={p.first} />
    </>
  );
}
