/**
 * The controls around the map: the layer switcher, the legend, the month control and the sea-level
 * handle. They only report what the person did; the page decides what it means.
 */
import { ChevronDown, ChevronUp, Pause, Play } from "lucide-react";
import { type PointerEvent as ReactPointer, useEffect, useRef, useState } from "react";
import { type AirlessInfo, type ViewId, airlessLegend, legendOf } from "../../wizard/index.ts";
import { LIFE_MAPS, type SpeciesKind } from "../../wizard/stages/lifeIds.ts";
import { RESOURCE_IDS, RESOURCE_NAMES, type ResourceId } from "../../wizard/stages/resourceIds.ts";
import type { CivMap } from "../../wizard/render/civ.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { Seg, onRovingKey } from "./Seg.tsx";
import { PlacesKey } from "./features/MarkersControl.tsx";
import type { MarkerDraw, PlacesSeen } from "./features/markerIcons.ts";
import {
  type LayerChoice,
  type MonthValue,
  SEA_MAX,
  SEA_MIN,
  SEA_STEP,
  clampSea,
  MONTH_INITIALS,
  groupLayers,
  layerKeyText,
  monthLabel,
  seaText,
} from "./viewModel.ts";

function LayerBar({
  choices,
  value,
  onChange,
}: {
  choices: LayerChoice[];
  value: ViewId;
  onChange: (v: ViewId) => void;
}) {
  // Where the layers sit in a row that scrolls, the one chosen stays in view.
  useEffect(() => {
    const on = document.querySelector<HTMLElement>('.ww-layers [aria-pressed="true"]');
    on?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [value]);
  const groups = groupLayers(choices);
  const stop = Math.max(
    0,
    choices.findIndex((c) => c.id === value),
  );
  const landing = choices[stop]?.id;
  return (
    <div className="ww-layers" role="group" aria-label="Layers" onKeyDown={onRovingKey}>
      {groups.map((g) => (
        <div key={g.title} className="ww-layer-group" role="group" aria-label={g.title}>
          <span className="ww-layer-cap" aria-hidden="true">
            {g.title}
          </span>
          <div className="ww-seg">
            {g.items.map((c) => (
              <button
                key={c.id}
                type="button"
                data-roving=""
                tabIndex={c.id === landing ? 0 : -1}
                aria-pressed={value === c.id}
                aria-disabled={c.disabled ? true : undefined}
                title={c.disabled ?? `${c.title} (${layerKeyText(choices.indexOf(c))})`}
                onClick={() => !c.disabled && onChange(c.id)}
              >
                {c.title}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Where the map is narrow the layers are one button, "Layer: Satellite", that opens the same three
 * groups as a list to pick from.
 */
function LayerMenu({
  choices,
  value,
  onChange,
}: {
  choices: LayerChoice[];
  value: ViewId;
  onChange: (v: ViewId) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    // The chosen layer has the focus, so the arrow keys start from it.
    box.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const here = choices.find((c) => c.id === value);
  const move = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
      return;
    }
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    let next = at;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (at + 1) % items.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft")
      next = (at - 1 + items.length) % items.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    else return;
    e.preventDefault();
    items[next]!.focus();
  };
  return (
    <div className="ww-layer-menu" ref={box} onKeyDown={move}>
      <button
        ref={button}
        type="button"
        className="ww-menu-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Layer: {here?.title ?? "Satellite"} <Icon icon={ChevronDown} size="sm" />
      </button>
      {open && (
        <div className="ww-menu-list is-down ww-layer-list" role="listbox" aria-label="Layers">
          {groupLayers(choices).map((g) => (
            <div key={g.title} role="group" aria-label={g.title} className="ww-layer-list-group">
              <span className="ww-layer-cap" aria-hidden="true">
                {g.title}
              </span>
              {g.items.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={value === c.id}
                  aria-disabled={c.disabled ? true : undefined}
                  title={c.disabled ?? `${c.title} (${layerKeyText(choices.indexOf(c))})`}
                  onClick={() => {
                    if (c.disabled) return;
                    onChange(c.id);
                    setOpen(false);
                    button.current?.focus();
                  }}
                >
                  {c.title}
                  {c.id === "plates" && (
                    <span className="ww-layer-key" aria-hidden="true">
                      {layerKeyText(choices.indexOf(c))}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The layer switcher: the three groups in a row where there is room, else one button with a list. */
export function LayerSwitcher(props: {
  choices: LayerChoice[];
  value: ViewId;
  onChange: (v: ViewId) => void;
}) {
  return (
    <>
      <LayerBar {...props} />
      <LayerMenu {...props} />
    </>
  );
}

/** A key sample drawn as it is on the map: a split plate swatch, a boundary line in its pattern, or an arrow. */
function LegendMark({ mark, colour }: { mark: string; colour: string }) {
  const under = "rgba(10,12,16,0.65)";
  return (
    <svg className="ww-mark" width="28" height="14" viewBox="0 0 28 14" aria-hidden="true">
      {mark === "plate" && (
        <>
          <polygon points="0,0 28,0 0,14" fill="#d9d4cc" />
          <polygon points="28,0 28,14 0,14" fill="#3a3631" />
        </>
      )}
      {mark === "line-subduction" && (
        <>
          <line x1="0" y1="9" x2="28" y2="9" stroke={under} strokeWidth="4.2" />
          <line x1="0" y1="9" x2="28" y2="9" stroke={colour} strokeWidth="2.4" />
          {[4, 14, 24].map((x) => (
            <polygon key={x} points={`${x - 3},8 ${x + 3},8 ${x},2`} fill={colour} />
          ))}
        </>
      )}
      {mark === "line-collision" && (
        <>
          <line x1="0" y1="7" x2="28" y2="7" stroke={under} strokeWidth="5" />
          <line x1="0" y1="7" x2="28" y2="7" stroke={colour} strokeWidth="3.4" />
          {[3, 12, 21].map((x) => (
            <line key={x} x1={x} y1="1" x2={x} y2="13" stroke={colour} strokeWidth="1.4" />
          ))}
        </>
      )}
      {mark === "line-rift" && (
        <>
          <line x1="0" y1="5" x2="28" y2="5" stroke={colour} strokeWidth="1.8" />
          <line x1="0" y1="9" x2="28" y2="9" stroke={colour} strokeWidth="1.8" />
        </>
      )}
      {mark === "line-transform" && (
        <>
          <line
            x1="0"
            y1="7"
            x2="28"
            y2="7"
            stroke={under}
            strokeWidth="4.2"
            strokeDasharray="6 4"
          />
          <line
            x1="0"
            y1="7"
            x2="28"
            y2="7"
            stroke={colour}
            strokeWidth="2.4"
            strokeDasharray="6 4"
          />
        </>
      )}
      {mark === "line-hotspot" && (
        <line
          x1="2"
          y1="7"
          x2="27"
          y2="7"
          stroke={colour}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray="0.1 5"
        />
      )}
      {mark === "arrow" && (
        <>
          <path
            d="M2 7 H24 M24 7 L19 3 M24 7 L19 11"
            stroke={under}
            strokeWidth="4.6"
            fill="none"
          />
          <path d="M2 7 H24 M24 7 L19 3 M24 7 L19 11" stroke="#fff" strokeWidth="2.4" fill="none" />
        </>
      )}
    </svg>
  );
}

export function Legend({
  view,
  seaM,
  month,
  resource,
  life,
  civ,
  afterErosion,
  sketch,
  onPickEntry,
  plates,
  places,
  airless,
}: {
  /** A world with no air (a moon): its own key for the layers it has. */
  airless?: AirlessInfo | undefined;
  /** With a marker set: the set and what the map drew of the places, for the "Places" part of the key. */
  places?: { draw: MarkerDraw; seen: PlacesSeen } | undefined;
  /** The Plates layer's key: the length of each kind of boundary in the frame, and whether it has hot spots. */
  plates?: { lengthKm: Record<string, number>; hotspots: number } | undefined;
  view: ViewId;
  seaM: number;
  month: MonthValue;
  resource?: ResourceId | undefined;
  /** What the Life layer shows: the layer, the species' name and its place in the food chain. */
  life?: { layer: string; name?: string | undefined; role?: SpeciesKind | undefined } | undefined;
  /** What the Civilisations layer shows: the map, the moment in words, the owners to list. */
  civ?:
    | {
        map: CivMap;
        when: string;
        entries: readonly { label: string; colour: string; hatch?: boolean; id?: string }[];
        sketch?: boolean;
        /** A line under the ramp: "About 268 million people". */
        total?: string;
      }
    | undefined;
  /** Erosion has run, so the heights shown are the eroded ones. */
  afterErosion?: boolean;
  /** Only the shape of the territories is known: the key says so and names nothing. */
  sketch?: boolean | undefined;
  /** A row of the key was clicked: pick that state, culture or faith. */
  onPickEntry?: ((id: string) => void) | undefined;
}) {
  // On a phone the legend starts folded to its title, so it does not hide the map.
  const [open, setOpen] = useState(() => window.innerWidth >= 640);
  const asSketch = sketch === true && view === "civ";
  const legend = airless
    ? airlessLegend(view, airless, month === 0 ? "year" : month)
    : legendOf(view, {
        seaLevelM: seaM,
        month: month === 0 ? "year" : month,
        ...(resource ? { resource } : {}),
        ...(life ? { life: life.layer } : {}),
        ...(life?.name ? { lifeName: life.name } : {}),
        ...(life?.role ? { lifeRole: life.role } : {}),
        ...(civ ? { civ: asSketch ? { map: civ.map, when: civ.when } : civ } : {}),
        ...(plates ? { plates } : {}),
      });
  const stops =
    legend.kind === "categories"
      ? legend.stops.map((st) => ({
          ...st,
          label: st.label === "Land no one holds" ? "Empty land" : st.label,
        }))
      : [];
  const ids = new Map((civ?.entries ?? []).map((e) => [e.label, e]));
  return (
    <details
      className="ww-legend"
      open={open}
      // A press on the key is the key's own (it folds and opens it): the map under it neither
      // turns nor takes it for a click on the ground.
      data-nodrag
      data-occupies
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary aria-label={`Key: ${legend.title}. ${open ? "Hide" : "Show"}`}>
        <span className="ww-legend-title">{legend.title}</span>
        {view === "height" && afterErosion && (
          <small className="ww-legend-sub"> after erosion</small>
        )}
        {asSketch && (
          <span className="ww-legend-note" role="status">
            Sketch: the full history is on its way
          </span>
        )}
        {/* Folded, the colours still show: a few swatches, or the bar of a ramp. */}
        {!open && legend.kind === "categories" && !asSketch && (
          <span className="ww-legend-peek" aria-hidden="true">
            {stops.slice(0, 4).map((st) => (
              <i key={st.label} style={{ background: st.colour }} />
            ))}
            {stops.length > 4 && <b>+{stops.length - 4}</b>}
          </span>
        )}
        {!open && legend.kind === "ramp" && (
          <span
            className="ww-legend-peek ww-legend-bar"
            aria-hidden="true"
            style={{
              background: `linear-gradient(to right, ${legend.stops.map((st) => st.colour).join(", ")})`,
            }}
          />
        )}
        <span className="ww-legend-chev" aria-hidden="true">
          <Icon icon={open ? ChevronUp : ChevronDown} size="sm" />
        </span>
      </summary>
      {asSketch ? null : legend.kind === "ramp" ? (
        <div className="ww-ramp">
          <div
            className="ww-ramp-bar"
            style={{
              background: `linear-gradient(to right, ${legend.stops.map((st) => st.colour).join(", ")})`,
            }}
            aria-hidden="true"
          />
          <div className="ww-ramp-labels">
            {legend.stops.map((st, i) =>
              i % Math.ceil(legend.stops.length / 5) === 0 || i === legend.stops.length - 1 ? (
                <span key={st.label + i}>{st.label}</span>
              ) : null,
            )}
          </div>
          {civ?.total && view === "civ" && <p className="ww-legend-total">{civ.total}</p>}
        </div>
      ) : (
        <ul className={`ww-swatches${view === "plates" ? " is-plates" : ""}`}>
          {stops.map((st) => {
            const entry = ids.get(st.label);
            const swatch = (
              <>
                {st.mark ? (
                  <LegendMark mark={st.mark} colour={st.colour} />
                ) : (
                  <i
                    className={entry?.hatch ? "is-hatch-people" : undefined}
                    style={{ background: st.colour }}
                    aria-hidden="true"
                  />
                )}
                {st.label}
              </>
            );
            return (
              <li key={st.label}>
                {entry?.id && onPickEntry ? (
                  <button
                    type="button"
                    className="ww-swatch-row"
                    title={`Pick ${st.label}`}
                    onClick={() => onPickEntry(entry.id!)}
                  >
                    {swatch}
                  </button>
                ) : (
                  swatch
                )}
              </li>
            );
          })}
        </ul>
      )}
      {places && <PlacesKey draw={places.draw} seen={places.seen} />}
    </details>
  );
}

/**
 * Which resource the resources view shows. A resource the planet cannot have (no life, no coal) is
 * listed but cannot be picked, and says why.
 */
export function ResourcePick({
  value,
  onChange,
  has,
}: {
  value: ResourceId;
  onChange: (r: ResourceId) => void;
  has: (r: ResourceId) => boolean;
}) {
  return (
    <label className="ww-resource-pick" data-nodrag data-occupies>
      <span>Resource</span>
      <select
        aria-label="Resource"
        value={value}
        onChange={(e) => onChange(e.target.value as ResourceId)}
      >
        {RESOURCE_IDS.map((r) => (
          <option key={r} value={r} disabled={!has(r)}>
            {RESOURCE_NAMES[r]}
            {has(r) ? "" : " (needs life)"}
          </option>
        ))}
      </select>
    </label>
  );
}

/** One choice of the Life layer's list: a map of the whole world, or a species' range. */
export interface LifeChoice {
  layer: string;
  text: string;
}

/**
 * What the Life layer shows: the vegetation, the maps people need (where they can live, farmland,
 * grazing), or the range of one species, grouped by place in the food chain.
 */
export function LifePick({
  value,
  onChange,
  maps,
  species,
}: {
  value: string;
  onChange: (layer: string) => void;
  /** The maps of the world that exist. */
  maps: readonly string[];
  /** The species: a heading and its choices each. */
  species: readonly { title: string; items: readonly LifeChoice[] }[];
}) {
  return (
    <label className="ww-resource-pick ww-life-pick" data-nodrag data-occupies>
      <span>Showing</span>
      <select aria-label="Life layer" value={value} onChange={(e) => onChange(e.target.value)}>
        <optgroup label="The whole world">
          {LIFE_MAPS.filter((m) => maps.includes(m.layer)).map((m) => (
            <option key={m.layer} value={m.layer}>
              {m.name}
            </option>
          ))}
        </optgroup>
        {species.map((g) => (
          <optgroup key={g.title} label={g.title}>
            {g.items.map((c) => (
              <option key={c.layer} value={c.layer}>
                {c.text}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

/**
 * The time-of-day control of an airless world, in the place of the months (a moon has almost no
 * seasons, but a day that bakes and freezes): 0 the average, 1 noon, 2 midnight.
 */
export function DayBar({
  value,
  onChange,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  disabled: string | null;
}) {
  const items = [
    { v: 0, text: "Average", title: "The temperature averaged over a whole day" },
    { v: 1, text: "Noon", title: "The ground at local noon, at the hottest time of the year" },
    {
      v: 2,
      text: "Midnight",
      title: "The ground at local midnight, at the coldest time of the year",
    },
  ];
  return (
    <div className="ww-months ww-daybar" title={disabled ?? undefined} data-testid="day-bar">
      <Seg
        label="Time of day"
        items={items.map((it) => ({
          id: String(it.v),
          text: it.text,
          title: it.title,
          on: value === it.v,
          ariaDisabled: !!disabled,
          onClick: () => !disabled && onChange(it.v),
        }))}
      />
    </div>
  );
}

export function MonthBar({
  value,
  onChange,
  playing,
  onPlay,
  disabled,
}: {
  value: MonthValue;
  onChange: (v: MonthValue) => void;
  playing: boolean;
  onPlay: () => void;
  disabled: string | null;
}) {
  return (
    <div className="ww-months" title={disabled ?? undefined}>
      <button
        type="button"
        className="ww-play"
        aria-label={playing ? "Pause the months" : "Play through the months"}
        aria-disabled={disabled ? true : undefined}
        onClick={() => !disabled && onPlay()}
      >
        <Icon icon={playing ? Pause : Play} size="sm" />
      </button>
      <label htmlFor="ww-month">Season</label>
      <div className="ww-month-track">
        <input
          id="ww-month"
          type="range"
          min={0}
          max={12}
          step={1}
          value={value}
          disabled={!!disabled}
          aria-valuetext={monthLabel(value, true)}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {/* Marks under the track: the whole year at the left end, then the twelve months. */}
        <div className="ww-month-ticks" aria-hidden="true">
          <span>Year</span>
          {MONTH_INITIALS.map((m, i) => (
            <span key={i}>{m}</span>
          ))}
        </div>
      </div>
      <output htmlFor="ww-month" className="ww-month-now">
        {monthLabel(value)}
      </output>
    </div>
  );
}

/**
 * The sea-level handle on the map's right edge: drag it (or use the arrow keys) between about
 * -600 m and +600 m. The coast moves while it is held; the inputs follow when it is let go.
 */
export function SeaHandle({
  value,
  onLive,
  onCommit,
  below,
}: {
  value: number;
  onLive: (m: number) => void;
  onCommit: (m: number) => void;
  /** Opened from the Sea button: the column starts under it. */
  below?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const last = useRef(value);
  const keyed = useRef<{ v: number; at: number } | null>(null);
  const at = (e: ReactPointer<HTMLElement>): number => {
    const r = track.current!.getBoundingClientRect();
    const t = (e.clientY - r.top) / r.height;
    return clampSea(SEA_MAX - t * (SEA_MAX - SEA_MIN));
  };
  const top = ((SEA_MAX - value) / (SEA_MAX - SEA_MIN)) * 100;
  const move = (e: ReactPointer<HTMLElement>) => {
    if (!dragging.current) return;
    last.current = at(e);
    onLive(last.current);
  };
  return (
    <div className={`ww-sea${below ? " is-sheet" : ""}`} data-nodrag data-occupies>
      <span className="ww-sea-cap" aria-hidden="true">
        Sea
        <br />
        level
      </span>
      <div
        ref={track}
        className="ww-sea-track"
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          last.current = at(e);
          onLive(last.current);
        }}
        onPointerMove={move}
        onPointerUp={() => {
          if (!dragging.current) return;
          dragging.current = false;
          onCommit(last.current);
        }}
      >
        <span className="ww-sea-tick" style={{ top: "0%" }}>
          +600
        </span>
        <span className="ww-sea-tick" style={{ top: "50%" }}>
          0
        </span>
        <span className="ww-sea-tick" style={{ top: "100%" }}>
          {"−"}600
        </span>
        <div
          className="ww-sea-thumb"
          role="slider"
          tabIndex={0}
          aria-label="Sea level"
          aria-orientation="vertical"
          aria-valuemin={SEA_MIN}
          aria-valuemax={SEA_MAX}
          aria-valuenow={value}
          aria-valuetext={seaText(value)}
          style={{ top: `${top}%` }}
          onKeyDown={(e) => {
            const big = e.shiftKey ? 5 : 1;
            // Keys can arrive faster than the screen redraws: step from the value the last key
            // set, not from the one drawn, so none is lost.
            const now = Date.now();
            const from = keyed.current && now - keyed.current.at < 500 ? keyed.current.v : value;
            let next: number | null = null;
            if (e.key === "ArrowUp" || e.key === "ArrowRight") next = from + SEA_STEP * big;
            else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = from - SEA_STEP * big;
            else if (e.key === "PageUp") next = from + SEA_STEP * 5;
            else if (e.key === "PageDown") next = from - SEA_STEP * 5;
            else if (e.key === "Home") next = SEA_MAX;
            else if (e.key === "End") next = SEA_MIN;
            if (next === null) return;
            e.preventDefault();
            keyed.current = { v: clampSea(next), at: now };
            onCommit(clampSea(next));
          }}
        >
          <b>{seaText(value)}</b>
        </div>
      </div>
    </div>
  );
}

/**
 * On a phone, on the stages where the sea level does not matter, the column gives way to one
 * button, "Sea 0 m", at the map's top right. It opens the same slider.
 */
export function SeaButton(props: {
  value: number;
  onLive: (m: number) => void;
  onCommit: (m: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="ww-sea-button"
        data-nodrag
        data-occupies
        aria-expanded={open}
        title="The sea level: open the slider"
        onClick={() => setOpen((o) => !o)}
      >
        Sea {seaText(props.value)}
      </button>
      {open && <SeaHandle {...props} below />}
    </>
  );
}
