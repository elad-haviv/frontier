/**
 * Another star's moons, rings, belts and comets: shown, not changed (the first release of opening
 * another star's system changes the star and its planets only). The one sentence that says so is in
 * the strip at the top of the screen, so it is not repeated here.
 */
import {
  type PlanetBody,
  type SystemInputs,
  type SystemSources,
  PLANET_TYPE_NAMES,
  deriveBelt,
  deriveComet,
  deriveMoon,
  kmWords,
  moonLabel,
  ringLabel,
  MOON_TYPE_NAMES,
} from "../../../wizard/system/index.ts";
import { Fact } from "./Parts.tsx";

const f2 = (v: number): string => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

/** The moons and rings of one planet, read only. */
export function OtherMoons({
  system,
  sources,
  planet,
  planetName,
  planetLabel,
  planetChoices,
  onPickPlanet,
  selId,
  onSelect,
}: {
  system: SystemInputs;
  sources: SystemSources;
  planet: PlanetBody;
  planetName: string;
  /** The planet's short name, as the moon diagram calls it ("d"): moons are "d I". */
  planetLabel: string;
  planetChoices: { id: string; label: string }[];
  onPickPlanet: (id: string) => void;
  selId: string;
  onSelect: (id: string) => void;
}) {
  const moons = system.moons.filter((m) => m.hostId === planet.id);
  const rings = system.rings.filter((r) => r.hostId === planet.id);
  const moon = moons.find((m) => m.id === selId) ?? null;
  const facts = moon ? deriveMoon(system, moon, sources) : null;
  return (
    <div className="ws-panel" data-panel="moons" data-readonly="">
      <label className="ws-speed ws-pick">
        <span>Planet</span>
        <select
          value={planet.id}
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
      <h3>Moons and rings of {planetName}</h3>
      {moons.length + rings.length === 0 ? (
        <p className="ws-hint" data-testid="no-moons">
          {planetName} has no moons or rings.
        </p>
      ) : (
        <ul className="ws-bodies ws-readonly-list" aria-label="Moons and rings">
          {moons.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className={m.id === selId ? "is-selected" : ""}
                aria-current={m.id === selId ? "true" : undefined}
                onClick={() => onSelect(m.id)}
              >
                <span className="ws-body-name">{moonLabel(system, m, planetLabel)}</span>
                <span className="ws-body-sub">
                  {MOON_TYPE_NAMES[m.type]}, {kmWords(m.semiMajorKm)} out
                </span>
              </button>
            </li>
          ))}
          {rings.map((r) => (
            <li key={r.id}>
              <span className="ws-readonly-ring">
                <span className="ws-body-name">{ringLabel(system, r, planetLabel)}</span>
                <span className="ws-body-sub">
                  {f2(r.innerRadii)} to {f2(r.outerRadii)} planet radii
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {moon && facts && (
        <dl className="ws-facts" aria-label="The moon" data-testid="moon-facts">
          <Fact k="Kind">{MOON_TYPE_NAMES[moon.type]}</Fact>
          <Fact k="Across">{kmWords(moon.radiusKm * 2)}</Fact>
          <Fact k="Distance">{kmWords(moon.semiMajorKm)}</Fact>
          <Fact k="Month">{f2(facts.periodDays)} days</Fact>
        </dl>
      )}
    </div>
  );
}

/** The belts and comets of the system, read only. */
export function OtherSmall({
  system,
  sources,
  selId,
  onSelect,
}: {
  system: SystemInputs;
  sources: SystemSources;
  selId: string;
  onSelect: (id: string) => void;
}) {
  const empty = system.belts.length + system.comets.length === 0;
  return (
    <div className="ws-panel" data-panel="small" data-readonly="">
      <h3>Belts and comets</h3>
      {empty ? (
        <p className="ws-hint" data-testid="no-small">
          This system has no belts or comets.
        </p>
      ) : (
        <ul className="ws-bodies ws-readonly-list" aria-label="Belts and comets">
          {system.belts.map((b) => {
            const f = deriveBelt(system, b, sources);
            return (
              <li key={b.id}>
                <button
                  type="button"
                  className={b.id === selId ? "is-selected" : ""}
                  aria-current={b.id === selId ? "true" : undefined}
                  onClick={() => onSelect(b.id)}
                >
                  <span className="ws-body-name">{b.name || `Belt ${b.id}`}</span>
                  <span className="ws-body-sub">
                    {f2(b.innerAU)} to {f2(b.outerAU)} AU, {b.material}
                    {f.beyondFrost ? ", past the frost line" : ""}
                  </span>
                </button>
              </li>
            );
          })}
          {system.comets.map((c) => {
            const f = deriveComet(system, c, sources);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  className={c.id === selId ? "is-selected" : ""}
                  aria-current={c.id === selId ? "true" : undefined}
                  onClick={() => onSelect(c.id)}
                >
                  <span className="ws-body-name">{c.name || `Comet ${c.id}`}</span>
                  <span className="ws-body-sub">Returns every {f2(f.periodYears)} years</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A planet's type and distance in a line, for the planet chooser. */
export const planetChoiceText = (name: string, p: PlanetBody): string =>
  `${name} (${PLANET_TYPE_NAMES[p.type].toLowerCase()}, ${Number(p.semiMajorAU.toPrecision(3))} AU)`;

/** What the question before removing a planet says goes with it: "2 moons and a ring go with it." */
export function removeWords(moons: number, rings: number): string {
  const parts = [
    moons > 0 ? (moons === 1 ? "1 moon" : `${moons} moons`) : "",
    rings > 0 ? (rings === 1 ? "a ring" : `${rings} rings`) : "",
  ].filter(Boolean);
  const text = parts.join(" and ");
  const one = moons + rings === 1 || (moons === 0 && rings === 1);
  const first = `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
  return `${first} ${one ? "goes" : "go"} with it. You can undo this.`;
}
