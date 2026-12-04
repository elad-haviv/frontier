/**
 * Stage 5 for one planet: its moons and rings as a list, the selected one's values (size, distance
 * and period, shape and tilt of the orbit, mass, colour) with the physical checks as sentences,
 * and the tides they raise. Every field is a way to edit the same numbers the picture's handles
 * edit. Myth mode widens the ranges; the warnings stay, because an author should know.
 */
import { Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { type WorldInputs } from "../../../wizard/index.ts";
import {
  MOON_TYPES,
  MOON_TYPE_NAMES,
  RING_MATERIALS,
  type MoonBody,
  type RingBand,
  type SystemInputs,
  type SystemSources,
  addMoon,
  addRing,
  automaticMassLunar,
  deriveMoon,
  deriveRing,
  deriveTides,
  distanceForPeriod,
  eclipseRegime,
  generateMoonsInto,
  hostFacts,
  kmWords,
  moonColor,
  moonLabel,
  patchMoon,
  patchRing,
  periodText,
  removeMoon,
  removeRing,
  ringColor,
  ringLabel,
  ringMassWords,
  toggleStageLock,
} from "../../../wizard/system/index.ts";
import { Advanced, Check, Choice, Slider } from "../Fields.tsx";
import { SurfaceBlock } from "../moon/MoonUi.tsx";
import { type Change, ColorField, Fact, NumberField, f2 } from "./Parts.tsx";

/** The moon list's "nothing picked": after a moon is removed the editor must not show another one. */
export const NO_MOON = "-";

const days = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

export function MoonsPanel({
  inputs,
  system,
  sources,
  hostId,
  planetLabel,
  planetName = planetLabel,
  selId,
  onSelect,
  planetChoices,
  onPickPlanet,
  change,
  simple,
  surface,
}: {
  /** Opening a moon as a world (the home system's moons only). */
  surface?:
    | {
        has: (moonId: string) => boolean;
        open: (moonId: string) => void;
        undo: () => void;
        /** Asks before moons with a surface that is not kept are thrown away. */
        confirmLoss?: (names: string[]) => Promise<boolean>;
      }
    | undefined;
  inputs: WorldInputs;
  system: SystemInputs;
  sources: SystemSources;
  /** The planet whose moons are shown. */
  hostId: string;
  planetLabel: string;
  /** What the planet is called in headings and sentences ("planet g" while it has only a letter). */
  planetName?: string;
  /** The selected moon or ring (a moon's or ring's id), or "". */
  selId: string;
  onSelect: (id: string) => void;
  planetChoices: { id: string; label: string }[];
  onPickPlanet: (id: string) => void;
  change: Change;
  simple: boolean;
}) {
  const myth = inputs.mythMode;
  // What was just removed with its surface, until something else is picked: said, with Undo.
  const [removed, setRemoved] = useState<{ text: string; id: string } | null>(null);
  const host = hostFacts(system, hostId, sources);
  const moons = system.moons.filter((m) => m.hostId === hostId);
  const rings = system.rings.filter((r) => r.hostId === hostId);
  const tides = deriveTides(system, hostId, sources);
  const moon = moons.find((m) => m.id === selId) ?? null;
  const ring = moon ? null : (rings.find((r) => r.id === selId) ?? null);
  const isHostWorld = hostId === system.hostId;
  if (!host) return null;
  const R = host.radiusKm;

  const setMoon = (id: string, label: string, patch: Partial<MoonBody>, key?: string) =>
    change(label, (s) => patchMoon(s, id, patch), key ? `${key}.${id}` : undefined);
  const setRing = (id: string, label: string, patch: Partial<RingBand>, key?: string) =>
    change(label, (s) => patchRing(s, id, patch), key ? `${key}.${id}` : undefined);

  const moonFacts = moon ? deriveMoon(system, moon, sources) : null;
  const ringFacts = ring ? deriveRing(system, ring, sources) : null;
  const eclipse = moon ? eclipseRegime(system, moon, sources) : null;
  const [dLo, dHi] = myth ? [R * 1.0, host.hillKm * 3] : [R * 1.05, host.hillKm];

  return (
    <div className="ws-panel" data-panel="moons">
      <label className="ws-speed ws-pick">
        <span>Planet</span>
        <select
          value={hostId}
          onChange={(e) => onPickPlanet(e.target.value)}
          aria-label="Planet whose moons are shown"
        >
          {planetChoices.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <h3>
        Moons and rings of {planetName}
        {isHostWorld && <span className="ws-tag">this world</span>}
      </h3>
      {tides && tides.gaseous && moons.length > 0 && (
        <dl className="ws-facts" aria-label="Tides" data-testid="tidal-stretch">
          <Fact k="Tidal stretch">
            its moons pull the planet&rsquo;s cloud tops about{" "}
            {tides.springM >= 10 ? Math.round(tides.springM) : tides.springM.toFixed(1)} m out of
            round (no sea to feel it)
          </Fact>
        </dl>
      )}
      {tides && !tides.gaseous && (
        <div
          className={`ws-tides${tides.alert ? " is-alert" : " ws-note"}`}
          data-testid="tides"
          data-alert={tides.alert ? "true" : undefined}
        >
          <p>{tides.words}</p>
          <p className="ws-hint">
            {tides.stabilisesTilt
              ? "A big moon holds the planet's tilt steady over millions of years."
              : "No big moon: the tilt can wander over millions of years (Mars does)."}
            {isHostWorld
              ? " This world's tides go to the surface: strong tides wear its coasts more when erosion runs."
              : ""}
          </p>
        </div>
      )}

      <div className="ws-actions">
        <button
          type="button"
          className="ww-ghost"
          disabled={system.locks.moons}
          title={
            system.locks.moons
              ? "Moons and rings are locked"
              : "Make moons and rings for this planet from the seed. Locked ones stay."
          }
          onClick={async () => {
            // A moon whose surface has work on it but is not kept would go with the others.
            const lost = moons.filter((m) => !m.locked && surface?.has(m.id));
            if (lost.length > 0 && surface?.confirmLoss) {
              const ok = await surface.confirmLoss(
                lost.map((m) => moonLabel(system, m, planetLabel)),
              );
              if (!ok) return;
            }
            setRemoved(null);
            change("Make moons and rings", (s, d) => {
              generateMoonsInto(d.seed, s, hostId);
              s.edited.moons = false;
            });
          }}
        >
          Make moons
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            let made = "";
            change("Add a moon", (s, d) => {
              made = addMoon(s, d.seed, hostId) ?? "";
            });
            if (made) onSelect(made);
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a moon
        </button>
        <button
          type="button"
          className="ww-ghost"
          disabled={rings.length >= 4}
          onClick={() => {
            let made = "";
            change("Add a ring", (s) => {
              made = addRing(s, hostId) ?? "";
            });
            if (made) onSelect(made);
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a ring
        </button>
      </div>

      {removed && (
        <p className="ws-note ws-removed" role="status" data-testid="moon-removed">
          {removed.text}{" "}
          <button
            type="button"
            className="ww-ghost"
            onClick={() => {
              const back = removed.id;
              setRemoved(null);
              onSelect(back);
              surface?.undo();
            }}
          >
            Undo
          </button>
        </p>
      )}
      {moons.length === 0 && rings.length === 0 && (
        <p className="ws-hint" data-testid="no-moons">
          {system.made.moons ? (
            <>{planetName} has no moons or rings. That is a result too: many planets have none.</>
          ) : (
            <>
              <b>No moons yet.</b> A world like this usually gets one to three; a giant gets many.
              Make moons picks them from the seed; you can then change or remove any.
            </>
          )}
        </p>
      )}
      {(moons.length > 0 || rings.length > 0) && (
        <ul
          className="ws-moon-list"
          aria-label={`Moons and rings of ${planetLabel}`}
          data-testid="moon-list"
        >
          {moons.map((m) => {
            const f = deriveMoon(system, m, sources);
            const warn = f?.warnings[0];
            return (
              <li key={m.id}>
                <button
                  type="button"
                  data-moon-id={m.id}
                  aria-current={selId === m.id ? "true" : undefined}
                  className={selId === m.id ? "is-selected" : ""}
                  onClick={() => {
                    setRemoved(null);
                    onSelect(m.id);
                  }}
                >
                  <i style={{ background: moonColor(m) }} aria-hidden="true" />
                  <span className="ws-body-name">{moonLabel(system, m, planetLabel)}</span>
                  <span className="ws-body-sub">
                    {MOON_TYPE_NAMES[m.type]}, {Math.round(m.radiusKm).toLocaleString("en-US")} km
                    wide
                    {f ? `, every ${periodText(f.periodDays)}` : ""}
                    {m.locked ? " · locked" : ""}
                    {warn ? (
                      <>
                        {" · "}
                        <span className="ws-warn-text">&#9888; {warn.short}</span>
                      </>
                    ) : (
                      ""
                    )}
                  </span>
                </button>
              </li>
            );
          })}
          {rings.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                data-ring-id={r.id}
                aria-current={selId === r.id ? "true" : undefined}
                className={selId === r.id ? "is-selected" : ""}
                onClick={() => onSelect(r.id)}
              >
                <i
                  className="ws-ring-dot"
                  style={{ borderColor: ringColor(r) }}
                  aria-hidden="true"
                />
                <span className="ws-body-name">{ringLabel(system, r, planetLabel)}</span>
                <span className="ws-body-sub">
                  Ring, {r.innerRadii.toFixed(2)} to {r.outerRadii.toFixed(2)} planet radii
                  {r.locked ? " · locked" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {moon && moonFacts && (
        <div className="ws-edit" data-testid="moon-edit">
          <h4>{moonLabel(system, moon, planetLabel)}</h4>
          {moonFacts.warnings.map((w) => (
            <p key={w.code} className="ws-warning" role="note" data-code={w.code}>
              {w.text}
            </p>
          ))}
          <div className="ws-name">
            <label htmlFor="ws-moon-name">Name</label>
            <input
              id="ws-moon-name"
              type="text"
              value={moon.name}
              maxLength={40}
              placeholder={moonLabel(system, { ...moon, name: "" }, planetLabel)}
              onChange={(e) => setMoon(moon.id, "Moon name", { name: e.target.value }, "moon.name")}
            />
          </div>
          <Choice
            label="Kind of moon"
            value={moon.type}
            options={MOON_TYPES.map((t) => ({ id: t, title: MOON_TYPE_NAMES[t] }))}
            onChange={(t) => setMoon(moon.id, "Moon kind", { type: t })}
          />
          <Slider
            label="Size across"
            value={moon.radiusKm * 2}
            min={myth ? 2 : 10}
            max={myth ? 120000 : 12000}
            scale="log"
            format={(v) => `${Math.round(v).toLocaleString("en-US")} km`}
            onChange={(v) =>
              setMoon(
                moon.id,
                "Moon size",
                { radiusKm: Number((v / 2).toPrecision(4)) },
                "moon.size",
              )
            }
            hint={`Our Moon is 3,475 km across.${moon.radiusKm * 2 > host.radiusKm ? " That is bigger than half the planet." : ""}`}
          />
          <Slider
            label="Distance from the planet"
            value={Math.min(dHi, Math.max(dLo, moon.semiMajorKm))}
            min={dLo}
            max={dHi}
            scale="log"
            format={kmWords}
            onChange={(v) => setMoon(moon.id, "Moon distance", { semiMajorKm: v }, "moon.dist")}
            hint={`${(moon.semiMajorKm / R).toFixed(1)} planet radii. Our Moon: 60. ${myth ? "Myth mode lets it go beyond the Hill sphere." : `Allowed out to the Hill sphere, ${kmWords(host.hillKm)}.`}`}
          />
          {!simple && (
            <>
              <div className="ws-nums">
                <NumberField
                  label="Distance"
                  unit="km"
                  value={moon.semiMajorKm}
                  min={dLo}
                  max={dHi}
                  digits={6}
                  onCommit={(v) => setMoon(moon.id, "Moon distance", { semiMajorKm: v })}
                />
                <NumberField
                  label="Period"
                  unit={
                    moonFacts.periodDays < 2 ? `days = ${periodText(moonFacts.periodDays)}` : "days"
                  }
                  value={Number(moonFacts.periodDays.toPrecision(5))}
                  min={0.01}
                  max={100000}
                  digits={5}
                  onCommit={(v) => {
                    const a = distanceForPeriod(system, moon, v);
                    if (a)
                      setMoon(moon.id, "Moon period", { semiMajorKm: Number(a.toPrecision(6)) });
                  }}
                />
              </div>
              <Slider
                label="Oval orbit"
                value={moon.eccentricity}
                min={0}
                max={myth ? 0.9 : 0.5}
                step={0.005}
                format={(v) => `${v}`}
                onChange={(v) =>
                  setMoon(moon.id, "Moon orbit shape", { eccentricity: v }, "moon.ecc")
                }
                hint="0 is a circle. A little oval heats a moon from inside."
              />
              <Slider
                label="Tilt of the orbit"
                value={moon.inclinationDeg}
                min={0}
                max={180}
                step={0.5}
                format={(v) => `${v}°`}
                onChange={(v) =>
                  setMoon(moon.id, "Moon orbit tilt", { inclinationDeg: v }, "moon.inc")
                }
                hint="Against the planet's own orbit. Eclipses need a small tilt; above 90° it goes round backwards."
              />
              <Slider
                label="Where it starts"
                value={moon.phaseDeg}
                min={0}
                max={360}
                step={1}
                format={(v) => `${v}°`}
                onChange={(v) => setMoon(moon.id, "Moon start", { phaseDeg: v }, "moon.phase")}
                hint="Its place on the orbit at the start of year 1 (decides the first phase)."
              />
              <Advanced>
                <Slider
                  label="Where its orbit crosses"
                  value={moon.nodeDeg}
                  min={0}
                  max={360}
                  step={1}
                  format={(v) => `${v}°`}
                  onChange={(v) => setMoon(moon.id, "Moon node", { nodeDeg: v }, "moon.node")}
                  hint="The crossing point with the planet's orbit plane, where eclipses happen."
                />
                <div className="ws-nums">
                  <NumberField
                    label="Mass"
                    unit="Moons"
                    value={moon.massLunar ?? Number(automaticMassLunar(moon).toPrecision(4))}
                    min={1e-6}
                    max={myth ? 1e6 : 1e4}
                    digits={4}
                    onCommit={(v) => setMoon(moon.id, "Moon mass", { massLunar: v })}
                  />
                  <button
                    type="button"
                    className="ww-ghost"
                    disabled={moon.massLunar === null}
                    onClick={() => setMoon(moon.id, "Moon mass", { massLunar: null })}
                  >
                    From size and kind
                  </button>
                </div>
                <ColorField
                  label="Colour"
                  value={moonColor(moon)}
                  automatic={moon.color === null}
                  onChange={(v) => setMoon(moon.id, "Moon colour", { color: v }, "moon.color")}
                />
              </Advanced>
            </>
          )}
          <dl className="ws-facts" aria-label="What follows from this moon">
            <Fact k="Period">
              {periodText(moonFacts.periodDays)} round the planet
              {moonFacts.retrograde ? " (backwards)" : ""}
            </Fact>
            <Fact k="Mass">
              {f2(moonFacts.massLunar)} × our Moon, density {f2(moonFacts.densityGcc)} g/cm³,
              gravity {f2(moonFacts.gravityMs2)} m/s²
            </Fact>
            <Fact k="Looks like">
              {moonFacts.apparentDiameterDeg.toFixed(2)}° wide from the planet (our Moon: 0.52°; the
              Sun: 0.53°)
            </Fact>
            <Fact k="Tidal locking">
              {moonFacts.locked
                ? `Locked: one face always to the planet, so its day is ${days(moonFacts.periodDays)} Earth days.`
                : `Not yet: it would lock in about ${f2(moonFacts.lockTimeGyr)} billion years.`}
            </Fact>
            <Fact k="Tidal heat">
              {moonFacts.heatingWm2 < 0.001
                ? "none"
                : `${moonFacts.heatingWm2.toFixed(moonFacts.heatingWm2 < 0.1 ? 3 : 2)} W/m²`}{" "}
              (Io: about 2)
            </Fact>
            {eclipse && (
              <Fact k="Eclipses">
                Tilted {eclipse.tiltDeg.toFixed(1)}° to the planet&rsquo;s orbit:{" "}
                {eclipse.flat
                  ? "eclipses almost every month"
                  : "eclipses only in short seasons, a few times a year"}{" "}
                (our Moon: 5.1°, a few a year)
              </Fact>
            )}
            <Fact k="Tide it raises">
              {moonFacts.tideM.toFixed(2)} m on the planet (our Moon: 0.37 m)
            </Fact>
          </dl>
          {surface && (
            <SurfaceBlock
              moon={moon}
              planetName={planetName}
              has={surface.has(moon.id)}
              onOpen={() => surface.open(moon.id)}
            />
          )}
          <div className="ws-actions">
            <label className="ww-check">
              <input
                type="checkbox"
                checked={moon.locked}
                onChange={(e) => setMoon(moon.id, "Lock a moon", { locked: e.target.checked })}
              />
              <span>
                <Icon icon={moon.locked ? Lock : LockOpen} size="sm" /> Keep this moon when moons
                are made again
              </span>
            </label>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => {
                const had = !!surface?.has(moon.id);
                const name = moonLabel(system, moon, planetLabel);
                change("Remove a moon", (s) => removeMoon(s, moon.id));
                if (had) {
                  // The editor shows nothing rather than the next moon as if it were this one.
                  setRemoved({ text: `${name} and its surface removed.`, id: moon.id });
                  onSelect(NO_MOON);
                } else onSelect("");
              }}
            >
              <Icon icon={Trash2} size="sm" /> Remove moon
            </button>
          </div>
        </div>
      )}

      {ring && ringFacts && (
        <div className="ws-edit" data-testid="ring-edit">
          <h4>{ringLabel(system, ring, planetLabel)}</h4>
          {ringFacts.warnings.map((w) => (
            <p key={w} className="ws-warning" role="note">
              {w}
            </p>
          ))}
          <Slider
            label="Inner edge"
            value={ring.innerRadii}
            min={1.02}
            max={myth ? 30 : 6}
            scale="log"
            format={(v) => `${v} planet radii`}
            onChange={(v) => setRing(ring.id, "Ring inner edge", { innerRadii: v }, "ring.in")}
          />
          <Slider
            label="Outer edge"
            value={ring.outerRadii}
            min={1.05}
            max={myth ? 60 : 8}
            scale="log"
            format={(v) => `${v} planet radii`}
            onChange={(v) => setRing(ring.id, "Ring outer edge", { outerRadii: v }, "ring.out")}
            hint={`Ring material of this kind stays a ring out to ${ringFacts.rocheRadii.toFixed(1)} planet radii; past that it clumps into moons. Saturn's rings reach 2.3.`}
          />
          <Slider
            label="Thickness"
            value={ring.density}
            min={0}
            max={1}
            step={0.01}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setRing(ring.id, "Ring thickness", { density: v }, "ring.dens")}
            hint="Faint dust to solid ice. It is also how opaque the ring looks."
          />
          <Choice
            label="Made of"
            value={ring.material}
            options={RING_MATERIALS.map((m) => ({
              id: m,
              title: m[0]!.toUpperCase() + m.slice(1),
            }))}
            onChange={(m) => setRing(ring.id, "Ring material", { material: m })}
          />
          {!simple && (
            <Advanced>
              <Slider
                label="Gaps"
                value={ring.gaps}
                min={0}
                max={6}
                step={1}
                format={(v) => `${v}`}
                onChange={(v) =>
                  setRing(ring.id, "Ring gaps", { gaps: Math.round(v) }, "ring.gaps")
                }
                hint="Dark lanes between separate rings, evenly spaced."
              />
              <ColorField
                label="Colour"
                value={ringColor(ring)}
                automatic={ring.color === null}
                onChange={(v) => setRing(ring.id, "Ring colour", { color: v }, "ring.color")}
              />
            </Advanced>
          )}
          <dl className="ws-facts" aria-label="What follows from this ring">
            <Fact k="Width">
              {kmWords(ringFacts.innerKm)} to {kmWords(ringFacts.outerKm)} from the centre
            </Fact>
            <Fact k="Mass">{ringMassWords(ringFacts.massE15kg)}</Fact>
          </dl>
          <div className="ws-actions">
            <label className="ww-check">
              <input
                type="checkbox"
                checked={ring.locked}
                onChange={(e) => setRing(ring.id, "Lock a ring", { locked: e.target.checked })}
              />
              <span>Keep this ring when moons are made again</span>
            </label>
            <button
              type="button"
              className="ww-ghost"
              onClick={() => {
                change("Remove a ring", (s) => removeRing(s, ring.id));
                onSelect("");
              }}
            >
              <Icon icon={Trash2} size="sm" /> Remove ring
            </button>
          </div>
        </div>
      )}

      {!simple && (
        <label className="ww-check ws-lock">
          <input
            type="checkbox"
            checked={system.locks.moons}
            onChange={() => change("Lock the moons", (s) => toggleStageLock(s, "moons"))}
          />
          <span>Lock moons and rings: Generate system leaves them alone</span>
        </label>
      )}
      <Check
        label="Myth mode"
        checked={myth}
        note="Physics limits off: the ranges widen; the warnings stay"
        onChange={(v) => change("Myth mode", (_s, d) => void (d.mythMode = v))}
      />
      <p className="ws-hint ws-later" data-testid="moons-later">
        Coming later: air, water and life on a moon's surface, tilting a ring against the planet's
        equator, the day growing longer from tides, and meteors from rings and belts feeding the
        surface's events.
      </p>
    </div>
  );
}
