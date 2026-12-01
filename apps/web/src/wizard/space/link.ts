/**
 * How the space level meets the rest of the world. A world with no `space` record reads as
 * `defaultSpace()`: ordinary physics, the usual age of the universe, a Milky-Way-like galaxy with
 * home in the middle of the habitable band, no constellations, and one plane (this universe). None
 * of that is written into the saved world until the author edits or makes something, and none of it
 * touches the sky or any other level, so every world saved before this level opened exactly as it
 * was.
 */
import type { WorldInputs } from "../core/worldState.ts";
import { deriveSources } from "../system/derive.ts";
import { systemOf } from "../system/link.ts";
import type { MakeContext } from "./generate.ts";
import { type NeighbourContext, neighbourhoodOf } from "./neighbourhood.ts";
import { type SkyField, skyFieldOf } from "./sky.ts";
import {
  PRIME_PLANE,
  type SpaceInputs,
  USUAL_UNIVERSE_AGE_GYR,
  planeSchema,
  spaceSchema,
} from "./schema.ts";

/** The plane every world has: the universe the world is in. */
export function primePlane(): SpaceInputs["planes"][number] {
  return planeSchema.parse({
    id: PRIME_PLANE,
    name: "This universe",
    kind: "universe",
    x: 0.5,
    y: 0.5,
    by: "seed",
  });
}

/** The skeleton: what a world has before the author does anything at this level. */
export function defaultSpace(): SpaceInputs {
  const s = spaceSchema.parse({});
  s.planes = [primePlane()];
  return s;
}

export type SpaceSource = Pick<WorldInputs, "system" | "planet" | "name" | "seed" | "mythMode"> & {
  space?: SpaceInputs | undefined;
};

/** The world's space record, or the skeleton when it has none. */
export function spaceOf(inputs: Pick<WorldInputs, "space">): SpaceInputs {
  return inputs.space ?? defaultSpace();
}

/** A record that is safe to edit: with the prime plane in it. */
export function ensurePrime(space: SpaceInputs): void {
  if (!space.planes.some((p) => p.id === PRIME_PLANE)) space.planes.unshift(primePlane());
}

export const universeAgeGyr = (space: Pick<SpaceInputs, "universe">): number =>
  space.universe.ageGyr ?? USUAL_UNIVERSE_AGE_GYR;

/** What the neighbourhood and the sky need from the rest of the world. */
export function contextOf(inputs: SpaceSource): NeighbourContext {
  const sources = deriveSources(systemOf(inputs));
  return {
    seed: inputs.seed,
    home: sources.primary,
    universeAgeGyr: universeAgeGyr(spaceOf(inputs)),
  };
}

/**
 * The sky field for the sky view, or null when the old field of random stars is to be used: the
 * space level's sky stage has not been made (and no constellation was drawn).
 */
export function skyFieldFor(inputs: SpaceSource): SkyField | null {
  const space = inputs.space;
  if (!space) return null;
  if (!space.made["sky"] && space.sky.constellations.length === 0) return null;
  const ctx = contextOf(inputs);
  return skyFieldOf(space, ctx, neighbourhoodOf(space, ctx));
}

/**
 * The latest age a star may have, from the universe's age: nothing is older than the universe.
 * Returns undefined while the universe has the usual age, so the star's own limits stay as they were.
 */
export function universeAgeLimit(inputs: Pick<WorldInputs, "space">): number | undefined {
  const age = inputs.space?.universe.ageGyr;
  return age === null || age === undefined ? undefined : Math.max(0.2, age - 0.3);
}

/** Everything the stages need to be made: the neighbourhood's context, the myth switch and the system. */
export function makeContextOf(inputs: SpaceSource): MakeContext {
  return {
    ...contextOf(inputs),
    mythMode: inputs.mythMode,
    system: systemOf(inputs),
    worldName: inputs.name,
  };
}
