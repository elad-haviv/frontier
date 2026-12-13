/**
 * Settings › Travel (stage 47): how fast people get about in this world. Hours travelled in a
 * day, what a day is called, and the four ways of travelling's names and speeds, kept in
 * `.frontier/travel.json` with the unsaved changes, as types are. Find paths uses them for every
 * route. Everything left empty is Frontier's own value. An owner changes them; anyone else reads.
 */
import { type TravelFile, type TravelWay, type TravelWaySpeeds } from "@frontier/schema";
import { type ReactNode, useId, useState } from "react";
import { useRole } from "../../components/projectContext.ts";
import { MODES, type Mode, worldTravel } from "../../map/findPaths/cost.ts";
import { FRONTIER_DAY, travelTime } from "../../map/findPaths/travel.ts";
import { useTravel } from "../../map/useTravel.ts";
import { useWide } from "./shared.tsx";
import "./travel.css";
import { Loading } from "../../components/ui/Loading.tsx";

const WAYS: { id: TravelWay; label: string }[] = [
  { id: "foot", label: "On foot" },
  { id: "horse", label: "Horse" },
  { id: "cart", label: "Cart" },
  { id: "ship", label: "Ship" },
];

type SpeedKey = "open" | "forest" | "marsh" | "road" | "ford" | "sea" | "steepest";
const COLUMNS: { key: SpeedKey; label: string }[] = [
  { key: "open", label: "Open land" },
  { key: "forest", label: "Forest" },
  { key: "marsh", label: "Marsh" },
  { key: "road", label: "Road" },
  { key: "ford", label: "Ford" },
  { key: "sea", label: "Sea" },
  { key: "steepest", label: "Steepest" },
];

/** Which speeds a way has a field for: a ship only its sea; the others everything but the sea. */
const hasField = (way: TravelWay, key: SpeedKey): boolean =>
  way === "ship" ? key === "sea" : key !== "sea";

/** The example the page shows: a cart's 128 hours, as a route would say it. */
const EXAMPLE_HOURS = 128;

/** A typed number as a speed or grade to keep, null for "Frontier's", or a reason it can't be. */
export function readSpeed(text: string, key: SpeedKey): number | null | { problem: string } {
  const t = text.trim().replace(/%$/, "").trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return { problem: "A number, 0 or more." };
  if (key === "steepest") {
    if (n < 1 || n > 200) return { problem: "A grade from 1% to 200%." };
    return Math.round(n) / 100;
  }
  if (n > 200) return { problem: "At most 200 km an hour." };
  return Math.round(n * 100) / 100;
}

/** The file with one value of one way set, or taken back to Frontier's (null). */
export function withSpeed(
  file: TravelFile,
  way: TravelWay,
  key: SpeedKey | "name",
  value: number | string | null,
): TravelFile {
  const ways = [...file.ways];
  const at = ways.findIndex((w) => w.id === way);
  const next: TravelWaySpeeds = { ...(at >= 0 ? ways[at]! : { id: way }) };
  if (value === null) delete (next as Record<string, unknown>)[key];
  else (next as Record<string, unknown>)[key] = value;
  const empty = Object.keys(next).every((k) => k === "id");
  if (at >= 0) {
    if (empty) ways.splice(at, 1);
    else ways[at] = next;
  } else if (!empty) ways.push(next);
  ways.sort((a, b) => WAYS.findIndex((w) => w.id === a.id) - WAYS.findIndex((w) => w.id === b.id));
  return { ...file, ways };
}

const shownValue = (key: SpeedKey, v: number): string =>
  key === "steepest" ? `${Math.round(v * 100)}%` : String(v);

export function Travel() {
  const { isOwner } = useRole();
  const wide = useWide();
  const { file, travel, ready, error, change } = useTravel();
  const [problem, setProblem] = useState<string | null>(null);
  const [openWay, setOpenWay] = useState<TravelWay>("foot");
  const ids = useId();
  const current: TravelFile = file ?? { version: 1, ways: [] };
  const own = (way: TravelWay) => current.ways.find((w) => w.id === way);

  const save = (fn: (f: TravelFile) => TravelFile) => {
    setProblem(null);
    void change(fn).catch((err: unknown) =>
      setProblem(err instanceof Error ? err.message : "That could not be kept."),
    );
  };

  /** A number field of one way: its own value, or Frontier's as the placeholder. */
  const speedField = (way: TravelWay, key: SpeedKey, label: string): ReactNode => {
    if (!hasField(way, key)) return <span className="travel-none">—</span>;
    const mine = own(way)?.[key];
    const built = MODES[way as Mode][key];
    return (
      <SpeedInput
        key={`${way}-${key}-${mine ?? ""}`}
        label={label}
        value={typeof mine === "number" ? shownValue(key, mine) : ""}
        placeholder={shownValue(key, built)}
        changed={typeof mine === "number"}
        disabled={!isOwner}
        onCommit={(text) => {
          const v = readSpeed(text, key);
          if (v !== null && typeof v === "object") return v.problem;
          if ((v ?? undefined) === mine) return null;
          save((f) => withSpeed(f, way, key, v));
          return null;
        }}
      />
    );
  };

  const nameField = (way: TravelWay, label: string) => {
    const mine = own(way)?.name;
    return (
      <SpeedInput
        key={`${way}-name-${mine ?? ""}`}
        label={label}
        className="travel-name"
        value={mine ?? ""}
        placeholder={MODES[way as Mode].name}
        changed={mine !== undefined}
        disabled={!isOwner}
        onCommit={(text) => {
          const t = text.trim();
          if (t.length > 40) return "At most 40 letters.";
          const next = t === "" || t === MODES[way as Mode].name ? null : t;
          if ((next ?? undefined) === mine) return null;
          save((f) => withSpeed(f, way, "name", next));
          return null;
        }}
      />
    );
  };

  const dayField = (key: "hoursADay" | "day" | "days", label: string) => {
    const mine = current[key];
    const placeholder =
      key === "hoursADay"
        ? String(FRONTIER_DAY.hoursADay)
        : key === "day"
          ? FRONTIER_DAY.day
          : current.day
            ? `${current.day}s`
            : FRONTIER_DAY.days;
    return (
      <SpeedInput
        key={`${key}-${mine ?? ""}`}
        label={label}
        visibleLabel
        className="travel-day"
        value={mine === undefined ? "" : String(mine)}
        placeholder={placeholder}
        changed={mine !== undefined}
        disabled={!isOwner}
        onCommit={(text) => {
          const t = text.trim();
          let next: number | string | null = t === "" ? null : t;
          if (key === "hoursADay" && next !== null) {
            const n = Number(String(next).replace(",", "."));
            if (!Number.isFinite(n) || n < 1 || n > 24) return "From 1 to 24 hours.";
            next = Math.round(n * 10) / 10;
          } else if (typeof next === "string" && next.length > 24) return "At most 24 letters.";
          if ((next ?? undefined) === mine) return null;
          save((f) => {
            const out = { ...f } as Record<string, unknown>;
            if (next === null) delete out[key];
            else out[key] = next;
            return out as TravelFile;
          });
          return null;
        }}
      />
    );
  };

  // The example sentence, live: what a cart's journey reads as in this world.
  const shown = worldTravel(current);
  const example = `about ${travelTime(EXAMPLE_HOURS, shown)} ${shown.modes.cart.name}`;

  return (
    <section className="settings-block travel-page" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>Travel</h2>
      <p className="travel-lead">
        How fast people get about in this world. Find paths uses these for every route, and the note
        kept on a path says which speeds it used.{" "}
        {isOwner
          ? "A change here is kept with your unsaved changes. Leave a field empty for Frontier's own value."
          : "The project's owners change them."}
      </p>
      {error && <p className="field-error">{error}</p>}
      {!ready && !error && <Loading label="Loading travel speeds" rows={2} />}
      <div className="travel-days">
        {dayField("hoursADay", "Hours travelled in a day")}
        {dayField("day", "A day is called")}
        {dayField("days", "Plural")}
      </div>
      <p className="settings-note travel-example" aria-live="polite">
        A route reads: <b>{example}</b> at {shown.hoursADay} hours a {shown.day}.
      </p>

      <h3>Speeds, km an hour</h3>
      {wide ? (
        <table className="travel-table">
          <thead>
            <tr>
              <th scope="col">Way</th>
              <th scope="col">Called</th>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {WAYS.map((w) => (
              <tr key={w.id}>
                <th scope="row">{w.label}</th>
                <td>{nameField(w.id, `${w.label}, called`)}</td>
                {COLUMNS.map((c) => (
                  <td key={c.key}>
                    {speedField(w.id, c.key, `${w.label}, ${c.label.toLowerCase()}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="travel-cards">
          {WAYS.map((w) => {
            const changed = Object.keys(own(w.id) ?? {}).filter((k) => k !== "id").length;
            const isOpen = openWay === w.id;
            return (
              <div key={w.id} className="travel-card">
                <button
                  type="button"
                  className="travel-card-head"
                  aria-expanded={isOpen}
                  onClick={() => setOpenWay(w.id)}
                >
                  <b>{w.label}</b>
                  <small>
                    {travel.modes[w.id].name !== MODES[w.id].name
                      ? `called “${travel.modes[w.id].name}”`
                      : ""}
                    {changed > 0 ? ` · ${changed} changed` : ""}
                  </small>
                </button>
                {isOpen && (
                  <div className="travel-card-body">
                    <label className="travel-card-row">
                      <span>Called</span>
                      {nameField(w.id, `${w.label}, called`)}
                    </label>
                    {COLUMNS.filter((c) => hasField(w.id, c.key)).map((c) => (
                      <label key={c.key} className="travel-card-row">
                        <span>{c.label}</span>
                        {speedField(w.id, c.key, `${w.label}, ${c.label.toLowerCase()}`)}
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="field-hint">
        Changed values are marked. A ship goes on land as on foot. Biomes still slow or speed each
        way by their own factors.
      </p>
      {problem && <p className="field-error">{problem}</p>}
      {isOwner && travel.own && (
        <button
          type="button"
          onClick={() => save((f) => ({ version: 1, ways: [], ...keepUnknown(f) }) as TravelFile)}
        >
          Back to Frontier's speeds
        </button>
      )}
      <h3>On the map</h3>
      <p className="field-hint travel-lead">
        Find paths' tooltip on each way shows these numbers. A path made before a change keeps its
        note; its Find again uses the new speeds.
      </p>
    </section>
  );
}

/** What the file holds that this page does not know (a later Frontier's fields): kept as it is. */
function keepUnknown(f: TravelFile): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(f)) {
    if (!["version", "ways", "hoursADay", "day", "days"].includes(k)) out[k] = v;
  }
  return out;
}

/**
 * One field, kept when it loses focus or on Enter; Escape puts back what was there. A problem is
 * said under it and nothing is kept.
 */
function SpeedInput(p: {
  label: string;
  value: string;
  placeholder: string;
  changed: boolean;
  disabled: boolean;
  className?: string;
  visibleLabel?: boolean;
  onCommit: (text: string) => string | null;
}) {
  const [text, setText] = useState(p.value);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const commit = () => setProblem(p.onCommit(text));
  const input = (
    <input
      id={id}
      className={`${p.className ?? "travel-speed"}${p.changed ? " changed" : ""}`}
      value={text}
      placeholder={p.placeholder}
      disabled={p.disabled}
      inputMode={
        p.className === "travel-name" || p.className === "travel-day" ? undefined : "decimal"
      }
      {...(p.visibleLabel ? {} : { "aria-label": p.label })}
      aria-invalid={problem ? true : undefined}
      aria-describedby={problem ? `${id}-p` : undefined}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          setText(p.value);
          setProblem(null);
        }
      }}
    />
  );
  const said = problem && (
    <em id={`${id}-p`} className="field-error">
      {problem}
    </em>
  );
  if (p.visibleLabel) {
    return (
      <label htmlFor={id} className="travel-field">
        <span>{p.label}</span>
        {input}
        {said}
      </label>
    );
  }
  return (
    <span className="travel-field">
      {input}
      {said}
    </span>
  );
}
