/**
 * The controls of the Tectonic plates stage: the switch (the stage is optional), the mode, how
 * many plates, the history's length, hotspots, each plate's direction and speed, and the list of
 * what is not built yet. Nothing here runs the stage by itself; changing a value makes the stage
 * and what follows it out of date, as on every stage.
 */
import { Lock, LockOpen } from "lucide-react";
import { useEffect, useRef } from "react";
import {
  type PlateOverride,
  type PlatesSettings,
  type WorldInputs,
  platesOf,
  platesSettingsSchema,
} from "../../../wizard/index.ts";
import { Icon } from "../../../components/ui/Icon.tsx";
import { plateRgb, rgbHex } from "../../../wizard/index.ts";
import { Choice, Slider, rand } from "../Fields.tsx";
import type { ControlsProps } from "../StageControls.tsx";
import { setTools, useTools } from "../tools/toolsStore.ts";
import {
  type PlateInfo,
  landChange,
  platesOfFrame,
  plateLabel,
  rowScroll,
  tectonicsLines,
} from "./model.ts";
import {
  headingAt,
  motionDegrees,
  motionFromHeading,
  motionOf,
  poleDistance,
} from "../../../wizard/stages/plates.ts";
import { latLonToVec } from "../../../wizard/core/util.ts";

const RAD = Math.PI / 180;
const roll = () => Math.floor(Math.random() * 100000);

/** Changes the plate settings in a draft of the inputs, making them if the world has none yet. */
const mut =
  (fn: (p: PlatesSettings) => void) =>
  (d: WorldInputs): void => {
    d.stages.plates ??= platesSettingsSchema.parse({});
    fn(d.stages.plates);
  };

export const PLATES_ABOUT =
  "Divides the planet into plates that drift, collide and pull apart. It decides where mountain ranges, trenches, island chains and old basins are.";

/** What is in the spec's tectonics section and is not built yet. */
export const PLATES_LATER = [
  "A plate splitting in two during the history, and plates fusing after a collision",
  "Stopping the history at a moment and changing a plate's direction or speed from there on",
  "Comparing alternative histories side by side (the world's version picker will do this)",
  "Evolution trees from continents that split",
] as const;

export function ComingLater() {
  return (
    <section className="ww-later-box" aria-label="Coming later">
      <h4>Coming later</h4>
      <ul>
        {PLATES_LATER.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </section>
  );
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export const compassOf = (deg: number): string =>
  COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;

export function PlatesControls({ inputs, edit, frame, empty, run, remake }: ControlsProps) {
  const s = platesOf(inputs);
  const plates = platesOfFrame(frame ?? null);
  const lines = tectonicsLines(frame ?? null);
  const land = landChange(frame ?? null);
  // A new number of plates is a new set of plates: the row that was open is no longer that plate.
  const count = useRef(plates.length);
  useEffect(() => {
    if (count.current !== plates.length) setTools({ openPlate: null });
    count.current = plates.length;
  }, [plates.length]);
  const turnOn = (mode: PlatesSettings["mode"]) => {
    edit(
      mode === "inferred" ? "Use tectonics: fit to my land" : "Use tectonics: move my land",
      mut((p) => {
        p.enabled = true;
        p.mode = mode;
      }),
    );
    run?.();
  };
  if (!s.enabled) {
    return (
      <>
        <section className="ww-reads" aria-label="Tectonics is off">
          <h4>Plates are off in this world</h4>
          <p className="ww-hint">
            Your heights are built straight from the land and sea you drew. With plates, mountains
            rise where plates push together, trenches and volcanoes form where one dives under
            another, and lines of volcanic islands appear over hot spots.
          </p>
          <section className="ww-reads ww-turning-on" aria-label="Turning plates on">
            <h4>Turning plates on</h4>
            <ul>
              <li>
                Heights and the 8 stages after it will be out of date. Nothing changes until you run
                them.
              </li>
              <li>
                Fit to my land keeps your coastlines. Move my land drifts them and can change them a
                lot.
              </li>
              <li>Undo, or Turn plates off, puts everything back.</li>
            </ul>
          </section>
          <div className="ww-row ww-turn-on">
            <button type="button" className="primary" onClick={() => turnOn("inferred")}>
              Turn on: fit to my land
            </button>
            <button type="button" className="ww-ghost" onClick={() => turnOn("forward")}>
              Turn on: move my land
            </button>
          </div>
        </section>
        <ComingLater />
      </>
    );
  }
  const setOverride = (index: number, patch: PlateOverride, label: string, key?: string) =>
    edit(
      label,
      mut((p) => {
        p.overrides[String(index)] = { ...p.overrides[String(index)], ...patch };
      }),
      key,
    );
  return (
    <>
      <Choice
        label="What happens to the land you drew"
        value={s.mode}
        options={[
          {
            id: "inferred",
            title: "Fit to my land",
            note: "Your land and sea is today. The plates are made up to fit it, and nothing moves.",
          },
          {
            id: "forward",
            title: "Move my land",
            note: "Your land and sea is where the history starts. The plates carry it for millions of years.",
          },
        ]}
        onChange={(v) =>
          edit(
            "Tectonics mode",
            mut((p) => void (p.mode = v)),
          )
        }
      />
      <p className="ww-hint">
        {s.mode === "inferred"
          ? "Your land and sea stay exactly as drawn. Plates are fitted under them to explain where mountains and trenches go."
          : "Your land and sea are the start. The plates carry them for the time below, and the world is built from where they end up. Coastlines can change a lot."}
      </p>
      <Slider
        label="Plates"
        value={s.count}
        min={3}
        max={24}
        step={1}
        format={(v) => String(v)}
        onChange={(v) =>
          edit(
            "Number of plates",
            mut((p) => void (p.count = v)),
            "plates.count",
          )
        }
        random={() => Math.round(rand(5, 16))}
        hint="Earth has about 7 big plates and a dozen small ones."
      />
      {s.mode === "forward" && (
        <Slider
          label="History length"
          value={s.spanMyr}
          min={50}
          max={600}
          step={10}
          format={(v) => `${v} million years`}
          onChange={(v) =>
            edit(
              "History length",
              mut((p) => void (p.spanMyr = v)),
              "plates.span",
            )
          }
          random={() => Math.round(rand(100, 400) / 10) * 10}
          hint="How long the plates move the land. The time slider under the map goes from the start to today."
        />
      )}
      <Slider
        label="Hot spots"
        value={s.hotspots}
        min={0}
        max={10}
        step={1}
        format={(v) => String(v)}
        onChange={(v) =>
          edit(
            "Hot spots",
            mut((p) => void (p.hotspots = v)),
            "plates.hotspots",
          )
        }
        random={() => Math.round(rand(2, 7))}
        hint="Hot spots deep under the crust punch up volcanoes. As a plate drifts over one, it leaves a line of volcanic islands, oldest farthest away."
      />
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            edit(
              "Roll the plates again",
              mut((p) => {
                p.reroll = roll();
                // Only locked plates survive a new roll.
                for (const k of Object.keys(p.overrides))
                  if (!p.overrides[k]?.locked) delete p.overrides[k];
              }),
            );
            if (empty) run?.();
          }}
        >
          {empty ? "Roll the plates" : "Roll the plates again"}
        </button>
      </div>
      {empty && <p className="ww-hint">Nothing is made yet. Run this stage to see the plates.</p>}
      {lines.length > 0 && (
        <section className="ww-reads ww-did" aria-label="What the plates made">
          <h4>What the plates made</h4>
          <ul>
            {lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
            {land && <li data-testid="land-change">{land.line}</li>}
          </ul>
          {land?.broke && s.mode === "forward" && (
            <div className="ww-warn" role="status" data-testid="continents-broke">
              <b>Your continents broke up.</b>
              <p>
                The plates tore them apart and pushed some of the land under other land. For a world
                closer to what you drew, use fewer plates, a shorter history, or Fit to my land.
              </p>
              <div className="ww-row">
                {s.spanMyr > 100 && (
                  <button
                    type="button"
                    className="ww-ghost"
                    onClick={() => {
                      edit(
                        "Shorten the history to 100 million years",
                        mut((p) => void (p.spanMyr = 100)),
                      );
                      run?.();
                    }}
                  >
                    Shorten to 100 million years
                  </button>
                )}
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() => {
                    edit(
                      "Switch to Fit to my land",
                      mut((p) => void (p.mode = "inferred")),
                    );
                    run?.();
                  }}
                >
                  Switch to Fit to my land
                </button>
              </div>
            </div>
          )}
        </section>
      )}
      {plates.length > 0 && (
        <section className="ww-plates-list" aria-label="Each plate">
          <h4>Each plate</h4>
          <p className="ww-hint ww-reshape">
            <b>Reshape a plate:</b> pick{" "}
            <button
              type="button"
              className="ww-linkish"
              onClick={() => setTools({ brushOn: true })}
            >
              Brush
            </button>{" "}
            above the map (B), choose Draw a plate and the plate, and paint.
            {s.mode === "forward" ? " The map then shows the start of the history." : ""}
          </p>
          <ul>
            {plates.map((pl) => (
              <PlateRow
                key={pl.index}
                plate={pl}
                override={s.overrides[String(pl.index)]}
                setOverride={(patch, label, key) => setOverride(pl.index, patch, label, key)}
                commit={() => remake?.()}
                reset={() =>
                  edit(
                    `Put ${pl.name} back`,
                    mut((p) => void delete p.overrides[String(pl.index)]),
                  )
                }
              />
            ))}
          </ul>
        </section>
      )}
      <div className="ww-turn-off">
        <button
          type="button"
          className="ww-ghost"
          onClick={() =>
            edit(
              "Turn plates off",
              mut((p) => void (p.enabled = false)),
            )
          }
        >
          Turn plates off
        </button>
        <p className="ww-hint">
          The heights and what follows go back to being built without plates. Run what is out of
          date to see it.
        </p>
      </div>
      <ComingLater />
    </>
  );
}

function PlateRow({
  plate,
  override,
  setOverride,
  commit,
  reset,
}: {
  plate: PlateInfo;
  override: PlateOverride | undefined;
  setOverride: (patch: PlateOverride, label: string, key?: string) => void;
  /** A slider was let go: the plates are made again so the arrow follows. */
  commit: () => void;
  reset: () => void;
}) {
  const centre = latLonToVec(plate.centreLat * RAD, plate.centreLon * RAD);
  // What the plate is set to: the hand's change when there is one (the map shows it after a run).
  const set = {
    poleLat: override?.poleLat ?? plate.poleLat,
    poleLon: override?.poleLon ?? plate.poleLon,
    rateDegMyr: override?.rateDegMyr ?? plate.rateDegMyr,
  };
  const motion = motionOf(set.poleLat, set.poleLon, set.rateDegMyr);
  const head = headingAt(centre, motion);
  const phi = poleDistance(centre, motion);
  /** A motion that goes this way at this speed from the plate's centre, as the override values. */
  const heading = (azimuthDeg: number, speed: number): PlateOverride => {
    const m = motionFromHeading(centre, azimuthDeg, speed, phi);
    const d = motionDegrees(m);
    return {
      poleLat: Math.round(d.poleLat * 10) / 10,
      poleLon: Math.round(d.poleLon * 10) / 10,
      rateDegMyr: Math.round(d.rateDegMyr * 1000) / 1000,
    };
  };
  const key = `plate.${plate.index}`;
  const locked = override?.locked === true;
  // One row is open at a time: the one picked here or by a click on the plate on the map, which
  // outlines it. The focus stays where it was (on the map after a click there, so the arrow keys
  // still turn it). The row is brought into view only when the map stays in sight (see `rowScroll`).
  const open = useTools().openPlate === plate.index;
  const row = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = row.current;
    if (!open || !el) return;
    // The nearest thing that scrolls: the panel where it scrolls by itself, else the page.
    let scroller: HTMLElement | null = el.parentElement;
    while (scroller) {
      const flow = getComputedStyle(scroller).overflowY;
      if ((flow === "auto" || flow === "scroll") && scroller.scrollHeight > scroller.clientHeight)
        break;
      scroller = scroller.parentElement;
    }
    if (!scroller) return;
    const view = scroller.getBoundingClientRect();
    const map = scroller.querySelector(".ww-map")?.getBoundingClientRect() ?? null;
    const at = el.getBoundingClientRect();
    // Room is left for the Run bar, which lies over the foot of the page.
    const bar = scroller.querySelector(".ww-actions")?.getBoundingClientRect();
    const foot =
      bar && getComputedStyle(scroller.querySelector(".ww-actions")!).position === "sticky"
        ? Math.min(view.bottom, bar.top)
        : view.bottom;
    const by = rowScroll(
      { top: at.top - 8, bottom: at.bottom + 8 },
      { top: view.top, bottom: foot },
      map,
    );
    if (by !== 0) scroller.scrollTop += by;
  }, [open]);
  return (
    <li className={`ww-plate${open ? " is-open" : ""}`} data-plate={plate.index}>
      <details
        ref={row}
        open={open}
        onToggle={(e) => {
          const now = e.currentTarget.open;
          if (now !== open) setTools({ openPlate: now ? plate.index : null });
        }}
      >
        <summary>
          <i
            className="ww-plate-swatch"
            style={{ background: rgbHex(plateRgb(plate.slot, true)) }}
            aria-hidden="true"
          />
          <span className="ww-plate-name">{plateLabel(plate)}</span>
          <span className="ww-plate-sum">
            {head.speed.toFixed(1)} cm a year, {compassOf(head.azimuthDeg)}
            {locked ? " · kept" : override ? " · changed" : ""}
          </span>
        </summary>
        <div className="ww-plate-body">
          <div
            className="ww-compass"
            role="group"
            aria-label={`${plate.name} direction, by compass point`}
          >
            {COMPASS.map((c, k) => (
              <button
                key={c}
                type="button"
                className="ww-ghost"
                aria-pressed={compassOf(head.azimuthDeg) === c}
                onClick={() => {
                  setOverride(
                    heading(k * 45, Math.max(0.2, head.speed)),
                    `Turn ${plate.name}`,
                    `${key}.dir`,
                  );
                  commit();
                }}
              >
                {c}
              </button>
            ))}
          </div>
          <Slider
            label={`${plate.name} direction`}
            value={Math.round(head.azimuthDeg)}
            min={0}
            max={359}
            step={1}
            format={(v) => `${v}° ${compassOf(v)}`}
            onChange={(v) =>
              setOverride(heading(v, Math.max(0.2, head.speed)), `Turn ${plate.name}`, `${key}.dir`)
            }
            random={() => Math.round(rand(0, 359))}
            onCommit={commit}
            hint="Which way this plate drifts, measured at its middle."
          />
          <Slider
            label={`${plate.name} speed`}
            value={Math.round(head.speed * 10) / 10}
            min={0.2}
            max={12}
            step={0.1}
            format={(v) => `${v.toFixed(1)} cm a year`}
            onChange={(v) =>
              setOverride(heading(head.azimuthDeg, v), `Speed of ${plate.name}`, `${key}.speed`)
            }
            random={() => Math.round(rand(1, 9) * 10) / 10}
            onCommit={commit}
            hint="Earth's plates move 1 to 10 cm a year."
          />
          <div className="ww-row">
            <button
              type="button"
              className="ww-ghost"
              aria-pressed={locked}
              title="A kept plate stays as it is when the plates are rolled again."
              onClick={() =>
                locked
                  ? setOverride({ locked: false }, `Release ${plate.name}`)
                  : setOverride(
                      {
                        locked: true,
                        centreLat: plate.centreLat,
                        centreLon: plate.centreLon,
                        poleLat: set.poleLat,
                        poleLon: set.poleLon,
                        rateDegMyr: set.rateDegMyr,
                      },
                      `Keep ${plate.name}`,
                    )
              }
            >
              <Icon icon={locked ? Lock : LockOpen} size="sm" />{" "}
              {locked ? "Kept when rolling" : "Keep when rolling"}
            </button>
            {override && (
              <button type="button" className="ww-ghost" onClick={reset}>
                Undo my changes to {plate.name}
              </button>
            )}
          </div>
          <p className="ww-hint">
            {Math.round(plate.share * 100)}% of the planet, {Math.round(plate.continental * 100)}%
            of it continental crust.
          </p>
        </div>
      </details>
    </li>
  );
}
