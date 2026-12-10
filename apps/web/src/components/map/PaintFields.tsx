/**
 * The look of a paint item or an image (stage 56): what paint paints (a colour, a gradient or
 * noise), and for both, how solid it is, how it blends and where it shows.
 */
import {
  BLEND_MODES,
  type BlendMode,
  type MapFeature,
  type MapFile,
  type MapImage,
  type MapMask,
  type MapPaint,
  type NoisePattern,
} from "@frontier/schema";
import { Dices, Plus, X } from "lucide-react";
import { useId } from "react";
import { noiseDefaults, PATTERN_FAMILIES } from "../../map/paint.ts";
import { maskZones } from "../../map/paintDraw.ts";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";

type Image = MapFile["images"][number];
type Change = Partial<Pick<Image, "paint" | "opacity" | "blend" | "mask">>;

export const BLEND_WORDS: Record<BlendMode, string> = {
  multiply: "Multiply",
  screen: "Screen",
  overlay: "Overlay",
  "soft-light": "Soft light",
  darken: "Darken",
  lighten: "Lighten",
  color: "Colour",
  luminosity: "Luminosity",
};

const FRACTAL: readonly NoisePattern[] = ["fbm", "turbulence", "ridged", "warped"];
const newSeed = () => Math.floor(Math.random() * 1_000_000);

/** What paint paints: its kind and the kind's settings. */
export function PaintFields({
  paint,
  onChange,
}: {
  paint: MapPaint;
  onChange: (paint: MapPaint) => void;
}) {
  const id = useId();
  const first =
    paint.kind === "colour"
      ? paint.colour
      : paint.kind === "gradient"
        ? paint.stops[0]!.colour
        : paint.colours[1];
  const kinds: [MapPaint["kind"], string][] = [
    ["colour", "Colour"],
    ["gradient", "Gradient"],
    ["noise", "Noise"],
  ];
  const toKind = (kind: MapPaint["kind"]) => {
    if (kind === paint.kind) return;
    if (kind === "colour") onChange({ kind, colour: first });
    else if (kind === "gradient")
      onChange({
        kind,
        shape: "linear",
        angle: 0,
        stops: [
          { at: 0, colour: first },
          { at: 1, colour: "#ffffff" },
        ],
      });
    else onChange({ ...noiseDefaults("fbm", newSeed()), colours: ["#ffffff", first] });
  };
  return (
    <div className="paint-fields">
      <div className="paint-kinds" role="radiogroup" aria-label="Paints">
        {kinds.map(([kind, words]) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={paint.kind === kind}
            className={paint.kind === kind ? "is-on" : ""}
            onClick={() => toKind(kind)}
          >
            {words}
          </button>
        ))}
      </div>
      {paint.kind === "colour" && (
        <label className="paint-row">
          <span>Colour</span>
          <input
            type="color"
            value={paint.colour}
            onChange={(e) => onChange({ ...paint, colour: e.target.value })}
          />
        </label>
      )}
      {paint.kind === "gradient" && <GradientFields paint={paint} onChange={onChange} />}
      {paint.kind === "noise" && (
        <>
          <label className="paint-row">
            <span>Pattern</span>
            <select
              id={`${id}-pattern`}
              value={paint.pattern}
              onChange={(e) => {
                const pattern = e.target.value as NoisePattern;
                const fresh = noiseDefaults(pattern, paint.seed);
                onChange({ ...fresh, colours: paint.colours, contrast: paint.contrast });
              }}
            >
              {PATTERN_FAMILIES.map((f) => (
                <optgroup key={f.family} label={f.family}>
                  {f.patterns.map(([p, words]) => (
                    <option key={p} value={p}>
                      {words}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="paint-row">
            <span>Colours</span>
            {([0, 1] as const).map((at) => (
              <input
                key={at}
                type="color"
                aria-label={at === 0 ? "Low colour" : "High colour"}
                value={paint.colours[at]}
                onChange={(e) => {
                  const colours: [string, string] = [...paint.colours];
                  colours[at] = e.target.value;
                  onChange({ ...paint, colours });
                }}
              />
            ))}
          </div>
          <Slider
            label="Scale"
            min={0.5}
            max={200}
            step={0.5}
            value={paint.scale}
            onChange={(scale) => onChange({ ...paint, scale })}
          />
          <Slider
            label="Contrast"
            min={0.1}
            max={4}
            step={0.1}
            value={paint.contrast ?? 1}
            onChange={(contrast) => onChange({ ...paint, contrast })}
          />
          {FRACTAL.includes(paint.pattern) && (
            <>
              <Slider
                label="Octaves"
                min={1}
                max={8}
                step={1}
                value={paint.octaves ?? 5}
                onChange={(octaves) => onChange({ ...paint, octaves })}
              />
              <Slider
                label="Roughness"
                min={0}
                max={1}
                step={0.05}
                value={paint.roughness ?? 0.5}
                onChange={(roughness) => onChange({ ...paint, roughness })}
              />
              <Slider
                label="Lacunarity"
                min={1}
                max={4}
                step={0.1}
                value={paint.lacunarity ?? 2}
                onChange={(lacunarity) => onChange({ ...paint, lacunarity })}
              />
            </>
          )}
          <div className="paint-row">
            <label htmlFor={`${id}-seed`}>Seed</label>
            <input
              id={`${id}-seed`}
              type="number"
              min="0"
              max="1000000"
              step="1"
              value={paint.seed}
              onChange={(e) => {
                const seed = Math.round(Number(e.target.value));
                if (Number.isFinite(seed) && seed >= 0 && seed <= 1_000_000) {
                  onChange({ ...paint, seed });
                }
              }}
            />
            <IconButton
              label="A new seed"
              icon={Dices}
              size="sm"
              className="plain"
              onClick={() => onChange({ ...paint, seed: newSeed() })}
            />
          </div>
        </>
      )}
    </div>
  );
}

function GradientFields({
  paint,
  onChange,
}: {
  paint: Extract<MapPaint, { kind: "gradient" }>;
  onChange: (paint: MapPaint) => void;
}) {
  const setStop = (at: number, change: Partial<{ at: number; colour: string }>) =>
    onChange({ ...paint, stops: paint.stops.map((s, i) => (i === at ? { ...s, ...change } : s)) });
  return (
    <>
      <label className="paint-row">
        <span>Shape</span>
        <select
          value={paint.shape}
          onChange={(e) => onChange({ ...paint, shape: e.target.value as "linear" | "radial" })}
        >
          <option value="linear">Linear</option>
          <option value="radial">Radial</option>
        </select>
      </label>
      {paint.shape === "linear" && (
        <Slider
          label="Angle"
          min={-180}
          max={180}
          step={5}
          unit="°"
          value={paint.angle ?? 0}
          onChange={(angle) => onChange({ ...paint, angle })}
        />
      )}
      <ol className="paint-stops" aria-label="Colour stops">
        {paint.stops.map((stop, i) => (
          <li key={i}>
            <input
              type="color"
              aria-label={`Stop ${i + 1} colour`}
              value={stop.colour}
              onChange={(e) => setStop(i, { colour: e.target.value })}
            />
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              aria-label={`Stop ${i + 1} place`}
              value={Math.round(stop.at * 100)}
              onChange={(e) => setStop(i, { at: Number(e.target.value) / 100 })}
            />
            <span className="paint-value">{Math.round(stop.at * 100)}%</span>
            <IconButton
              label={`Remove stop ${i + 1}`}
              icon={X}
              size="sm"
              className="plain"
              disabled={paint.stops.length <= 2}
              onClick={() => onChange({ ...paint, stops: paint.stops.filter((_, k) => k !== i) })}
            />
          </li>
        ))}
      </ol>
      {paint.stops.length < 5 && (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            const sorted = [...paint.stops].sort((a, b) => a.at - b.at);
            // The new stop goes in the widest gap, in the colour of its start.
            let best = 0;
            for (let i = 1; i < sorted.length - 1; i++) {
              if (sorted[i + 1]!.at - sorted[i]!.at > sorted[best + 1]!.at - sorted[best]!.at) {
                best = i;
              }
            }
            const a = sorted[best]!;
            const b = sorted[best + 1]!;
            const at = Math.round(((a.at + b.at) / 2) * 100) / 100;
            onChange({ ...paint, stops: [...sorted, { at, colour: a.colour }] });
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a stop
        </button>
      )}
    </>
  );
}

function Slider({
  label,
  min,
  max,
  step,
  value,
  unit = "",
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="paint-row">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="paint-value">
        {Math.round(value * 100) / 100}
        {unit}
      </span>
    </label>
  );
}

type Where = "everywhere" | MapMask["where"];

/** How solid an image or paint is, how it blends, and where it shows. */
export function LookFields({
  map,
  image,
  hidden,
  titleOf,
  onChange,
}: {
  map: MapFile;
  image: MapImage;
  hidden: ReadonlySet<string>;
  titleOf: (feature: MapFeature) => string;
  onChange: (change: Change) => void;
}) {
  const id = useId();
  const mask = image.mask;
  const where: Where = mask?.where ?? "everywhere";
  const terrain = map.space.kind === "flat" && map.terrain != null;
  const zones = map.features.filter((f) => f.kind === "zone");
  const named = new Set(mask?.zones ?? []);
  const setMask = (change: Partial<MapMask> | null) =>
    onChange({ mask: change === null ? undefined : ({ ...mask, ...change } as MapMask) });
  const toggle = (zoneOrLayer: string, on: boolean) => {
    const next = new Set(named);
    if (on) next.add(zoneOrLayer);
    else next.delete(zoneOrLayer);
    setMask({ zones: [...next] });
  };
  const allHidden =
    where === "zones" && named.size > 0 && maskZones(map, [...named], hidden).length === 0;
  const layersWithZones = map.layers.filter((l) => zones.some((z) => z.layer === l.id));
  const opacity = Math.round((image.opacity ?? 1) * 100);
  return (
    <div className="look-fields">
      <label className="paint-row">
        <span>Opacity</span>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          aria-label="Opacity"
          value={opacity}
          onChange={(e) => {
            const n = Number(e.target.value) / 100;
            onChange({ opacity: n >= 1 ? undefined : n });
          }}
        />
        <span className="paint-value">{opacity}%</span>
      </label>
      <label className="paint-row">
        <span>Blend</span>
        <select
          value={image.blend ?? "normal"}
          onChange={(e) =>
            onChange({
              blend: e.target.value === "normal" ? undefined : (e.target.value as BlendMode),
            })
          }
        >
          <option value="normal">Normal</option>
          {BLEND_MODES.map((b) => (
            <option key={b} value={b}>
              {BLEND_WORDS[b]}
            </option>
          ))}
        </select>
      </label>
      <label className="paint-row">
        <span>Shows</span>
        <select
          id={`${id}-where`}
          value={where}
          onChange={(e) => {
            const w = e.target.value as Where;
            if (w === "everywhere") setMask(null);
            else setMask({ where: w });
          }}
        >
          <option value="everywhere">Everywhere</option>
          <option value="zones">Inside zones…</option>
          <option value="land" disabled={!terrain}>
            On land{terrain ? "" : " (needs a height map)"}
          </option>
          <option value="sea" disabled={!terrain}>
            At sea{terrain ? "" : " (needs a height map)"}
          </option>
        </select>
      </label>
      {where === "zones" && zones.length === 0 && (
        <p className="paint-note">Draw a zone first, or use Everywhere.</p>
      )}
      {where === "zones" && zones.length > 0 && (
        <fieldset className="mask-zones">
          <legend>Inside</legend>
          {layersWithZones.map((layer) => (
            <div key={layer.id} className="mask-layer">
              <label>
                <input
                  type="checkbox"
                  checked={named.has(layer.id)}
                  onChange={(e) => toggle(layer.id, e.target.checked)}
                />
                <span>Every zone of {layer.name}</span>
              </label>
              {!named.has(layer.id) &&
                zones
                  .filter((z) => z.layer === layer.id)
                  .map((z) => (
                    <label key={z.id} className="mask-zone">
                      <input
                        type="checkbox"
                        checked={named.has(z.id)}
                        onChange={(e) => toggle(z.id, e.target.checked)}
                      />
                      <span>{titleOf(z) || "A zone with no name"}</span>
                    </label>
                  ))}
            </div>
          ))}
        </fieldset>
      )}
      {allHidden && <p className="paint-note">Its zones are all hidden, so it is hidden too.</p>}
      {where !== "everywhere" && (
        <>
          <label className="paint-row">
            <input
              type="checkbox"
              checked={mask?.outside === true}
              onChange={(e) => setMask({ outside: e.target.checked || undefined })}
            />
            <span>Everywhere except there</span>
          </label>
          <label className="paint-row">
            <span>Feather</span>
            <input
              type="range"
              min="0"
              max="40"
              step="1"
              aria-label="Feather"
              value={mask?.feather ?? 0}
              onChange={(e) => setMask({ feather: Number(e.target.value) || undefined })}
            />
            <span className="paint-value">{mask?.feather ?? 0} px</span>
          </label>
        </>
      )}
    </div>
  );
}
