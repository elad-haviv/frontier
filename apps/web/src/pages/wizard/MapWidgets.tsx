/**
 * The controls around the map: the layer switcher, the legend, the month control and the sea-level
 * handle. They only report what the person did; the page decides what it means.
 */
import { ChevronDown, Pause, Play } from "lucide-react";
import { type PointerEvent as ReactPointer, useEffect, useRef, useState } from "react";
import { type ViewId, legendOf } from "../../wizard/index.ts";
import { LIFE_MAPS, type SpeciesKind } from "../../wizard/stages/lifeIds.ts";
import { RESOURCE_IDS, RESOURCE_NAMES, type ResourceId } from "../../wizard/stages/resourceIds.ts";
import type { CivMap } from "../../wizard/render/civ.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { onRovingKey } from "./Seg.tsx";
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

export function Legend({
  view,
  seaM,
  month,
  resource,
  life,
  civ,
  afterErosion,
}: {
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
        entries: readonly { label: string; colour: string }[];
      }
    | undefined;
  /** Erosion has run, so the heights shown are the eroded ones. */
  afterErosion?: boolean;
}) {
  // On a phone the legend starts folded to its title, so it does not hide the map.
  const [open] = useState(() => window.innerWidth >= 640);
  const legend = legendOf(view, {
    seaLevelM: seaM,
    month: month === 0 ? "year" : month,
    ...(resource ? { resource } : {}),
    ...(life ? { life: life.layer } : {}),
    ...(life?.name ? { lifeName: life.name } : {}),
    ...(life?.role ? { lifeRole: life.role } : {}),
    ...(civ ? { civ } : {}),
  });
  return (
    <details className="ww-legend" open={open}>
      <summary>
        <span>{legend.title}</span>
        {view === "height" && afterErosion && (
          <small className="ww-legend-sub"> after erosion</small>
        )}
      </summary>
      {legend.kind === "ramp" ? (
        <div className="ww-ramp">
          <div
            className="ww-ramp-bar"
            style={{
              background: `linear-gradient(to right, ${legend.stops.map((s) => s.colour).join(", ")})`,
            }}
            aria-hidden="true"
          />
          <div className="ww-ramp-labels">
            {legend.stops.map((s, i) =>
              i % Math.ceil(legend.stops.length / 5) === 0 || i === legend.stops.length - 1 ? (
                <span key={s.label + i}>{s.label}</span>
              ) : null,
            )}
          </div>
        </div>
      ) : (
        <ul className="ww-swatches">
          {legend.stops.map((s) => (
            <li key={s.label}>
              <i style={{ background: s.colour }} aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ul>
      )}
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
    <label className="ww-resource-pick" data-nodrag>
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
    <label className="ww-resource-pick ww-life-pick" data-nodrag>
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
}: {
  value: number;
  onLive: (m: number) => void;
  onCommit: (m: number) => void;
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
    <div className="ww-sea" data-nodrag>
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
