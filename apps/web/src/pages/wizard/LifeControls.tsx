/**
 * The controls of stage 10, Life: how rich the life is and how many species the wizard makes, what
 * the planet's gravity does to bodies, a summary of what was made, and the author's own species
 * (the by-hand way: conditions the wizard places them by). Painting a species' range is the brush,
 * on the Life layer.
 */
import { BIOME_KINDS } from "@frontier/schema";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type CustomSpecies,
  LIFE_RICHNESS,
  type LifeRichness,
  SPECIES_HABITATS,
  SPECIES_ORIGINS,
  SPECIES_ROLES,
  type SpeciesHabitat,
  type SpeciesOrigin,
  type SpeciesRole,
  type WorldInputs,
} from "../../wizard/index.ts";
import { setNameIn } from "../../wizard/features/model.ts";
import { isSpeciesKind } from "../../wizard/stages/lifeIds.ts";
import { bodyFor, hasComplexLife } from "../../wizard/stages/life.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { Advanced, Choice, Slider, rand } from "./Fields.tsx";
import type { ControlsProps } from "./StageControls.tsx";

export const LIFE_ABOUT =
  "The plants and creatures of the world, from the biomes, the climate and the water: how thickly plants cover the ground, which species live where and what eats what, and where people could live, farm and graze. Gravity changes how bodies are built. A planet with little life has none of it.";

const RICHNESS_WORDS: Record<LifeRichness, string> = {
  sparse: "Sparse",
  normal: "Normal",
  lush: "Lush",
};
const ROLE_WORDS: Record<SpeciesRole, string> = {
  producer: "Plant or alga",
  grazer: "Grazer",
  predator: "Predator",
};
const ORIGIN_WORDS: Record<SpeciesOrigin, string> = {
  native: "This world's own",
  arrived: "Came from elsewhere",
  created: "Made by someone",
};

/** The biome kinds a land species can name (the sea and the shore are not among them). */
const LAND_BIOMES = BIOME_KINDS.map((k, index) => ({ k, index })).filter(
  (b) => b.k !== "ocean" && b.k !== "coast",
);
const biomeText = (k: string): string =>
  `${k.charAt(0).toUpperCase()}${k.slice(1).replace(/-/g, " ")}`;

/** "stocky": what this planet's gravity does to a grazer of 1.4 m, in a sentence. */
export function gravityLine(gravityG: number): string {
  const b = bodyFor({ body: "animal", sizeM: 1.4, massKg: 300, habitat: "land" }, gravityG);
  const g = Math.round(gravityG * 100) / 100;
  if (b.stoutness >= 0.92 && b.stoutness <= 1.12) {
    return `Gravity is ${g} g, near Earth's: bodies are built much as on Earth.`;
  }
  const size = b.sizeM >= 1 ? `${b.sizeM} m` : `${Math.round(b.sizeM * 100)} cm`;
  return `Gravity is ${g} g: animals are ${b.build} (a grazer that is 1.4 m long on Earth is ${size} here) and plants are ${gravityG > 1 ? "shorter" : "taller"}.`;
}

interface Draft {
  id: string;
  name: string;
  role: SpeciesRole;
  habitat: SpeciesHabitat;
  origin: SpeciesOrigin;
  originNote: string;
  tempMinC: number;
  tempMaxC: number;
  rainMinMm: number;
  rainMaxMm: number;
  biomes: number[];
}

const newId = (): string =>
  `my-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

const blankDraft = (): Draft => ({
  id: newId(),
  name: "",
  role: "grazer",
  habitat: "land",
  origin: "native",
  originNote: "",
  tempMinC: 5,
  tempMaxC: 28,
  rainMinMm: 300,
  rainMaxMm: 2000,
  biomes: [],
});

const draftOf = (c: CustomSpecies, name: string): Draft => ({ ...c, name, biomes: [...c.biomes] });

function counts(frame: ControlsProps["frame"]) {
  const mine = (frame?.features ?? []).filter((f) => f.stage === "life" && isSpeciesKind(f.kind));
  const by = (kind: string) => mine.filter((f) => f.kind === kind).length;
  return {
    all: mine.length,
    flora: by("flora"),
    grazer: by("grazer"),
    predator: by("predator"),
    sea: mine.filter((f) => f.props["habitat"] === "sea").length,
    empty: new Set(mine.filter((f) => f.props["empty"] === true).map((f) => f.id)),
  };
}

export function LifeControls({
  inputs,
  edit,
  openPlanet,
  frame,
  sketch,
  empty: unrun,
  run,
}: ControlsProps) {
  const s = inputs.stages.life;
  const p = inputs.planet;
  const complex = hasComplexLife(p.biosphere, inputs.mythMode);
  const n = counts(frame);
  return (
    <>
      {!complex && (
        <p className="ww-stale-note" role="status">
          {p.biosphere === "none" ? "No life on this planet" : "Only microbes on this planet"}{" "}
          (Biosphere: {p.biosphere === "none" ? "None" : "Microbial"} on{" "}
          <button type="button" className="ww-link" onClick={openPlanet}>
            the planet card
          </button>
          ), so there are no plants or animals, no farmland and nobody to live here. Give it complex
          life, or turn on myth mode, to allow them.
        </p>
      )}
      <Choice
        label="How rich the life is"
        value={s.richness}
        options={LIFE_RICHNESS.map((r) => ({
          id: r,
          title: RICHNESS_WORDS[r],
        }))}
        onChange={(v) => edit("How rich the life is", (d) => void (d.stages.life.richness = v))}
      />
      <p className="ww-hint">
        Sparse: thin cover, narrow ranges. Lush: thick cover, species spread to marginal ground.
      </p>
      <Slider
        label="Species"
        value={Math.round(s.species)}
        min={0}
        max={60}
        step={1}
        format={(v) => `${v}`}
        onChange={(v) =>
          edit("How many species", (d) => void (d.stages.life.species = v), "life.n")
        }
        random={() => Math.round(rand(12, 40))}
        hint="How many species the wizard makes: plants and algae, grazers and predators, on land and in the sea. Yours come on top."
      />
      {sketch && (
        <p className="ww-hint ww-counts" role="status">
          Working out the species at full size…
        </p>
      )}
      {frame && n.all > 0 && !sketch && (
        <p className="ww-hint ww-counts" aria-label="Species made">
          {n.all} species: {n.flora} plants and algae, {n.grazer} grazers, {n.predator} predators;{" "}
          {n.all - n.sea} on land, {n.sea} in the sea.
        </p>
      )}
      <section className="ww-reads" aria-label="Read from the planet card">
        <h4>Read from the planet card</h4>
        <p className="ww-hint">{gravityLine(p.gravityG)}</p>
        <button type="button" className="ww-ghost" onClick={openPlanet}>
          Open the planet card
        </button>
      </section>
      <MySpecies inputs={inputs} edit={edit} frame={frame} empty={n.empty} complex={complex} />
      <p className="ww-later-note">
        <b>Coming later:</b> migrations, the homelands of thinking peoples, and evolution trees.
      </p>
      <Advanced>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            edit("Roll the species again", (d) => void (d.stages.life.seedOffset += 1));
            if (unrun) run?.();
          }}
          title="Makes a different set of species from the same world. The made ones get new names; yours stay."
        >
          {unrun ? "Roll the species" : "Roll the species again"}
        </button>
        <p className="ww-hint">
          A different set of species from the same world. The ones the wizard made get new names;
          your own species keep everything.
        </p>
      </Advanced>
    </>
  );
}

function MySpecies({
  inputs,
  edit,
  frame,
  empty,
  complex,
}: Pick<ControlsProps, "inputs" | "edit"> & {
  frame?: ControlsProps["frame"] | undefined;
  empty: Set<string>;
  complex: boolean;
}) {
  const custom = inputs.stages.life.custom;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState(false);
  // The species just added: its row takes the focus and a line says what to do next.
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    if (added) document.getElementById(`ww-mine-${added}`)?.focus();
  }, [added, custom.length]);
  const nameOf = (id: string): string => inputs.featureMeta[id]?.name?.trim() || "Unnamed species";

  function save(d: Draft) {
    const spec: CustomSpecies = {
      id: d.id,
      role: d.role,
      habitat: d.habitat,
      origin: d.origin,
      originNote: d.originNote.trim(),
      tempMinC: Math.min(d.tempMinC, d.tempMaxC),
      tempMaxC: Math.max(d.tempMinC, d.tempMaxC),
      rainMinMm: Math.min(d.rainMinMm, d.rainMaxMm),
      rainMaxMm: Math.max(d.rainMinMm, d.rainMaxMm),
      biomes: d.habitat === "land" ? d.biomes : [],
    };
    edit(editing ? "Change a species" : "Add a species", (w: WorldInputs) => {
      const list = w.stages.life.custom;
      const at = list.findIndex((c) => c.id === spec.id);
      if (at >= 0) list[at] = spec;
      else list.push(spec);
      setNameIn(w, spec.id, d.name);
    });
    setDraft(null);
    setEditing(false);
    setAdded(editing ? null : spec.id);
  }

  function remove(id: string) {
    edit("Remove a species", (w: WorldInputs) => {
      w.stages.life.custom = w.stages.life.custom.filter((c) => c.id !== id);
      delete w.featureMeta[id];
      w.edits = w.edits.filter(
        (o) =>
          !(o.op === "brush"
            ? o.layer === `life.range.${id}`
            : "featureId" in o && o.featureId === id),
      );
      w.locks = w.locks.filter((l) => !(l.kind === "feature" && l.featureId === id));
    });
  }

  return (
    <section className="ww-life-mine" aria-label="My species">
      <h4>My species</h4>
      <p className="ww-hint">
        Add a species with the conditions it lives in, and the wizard places it wherever they hold.
        To draw a range by hand instead, pick the species on the Life layer and turn on the brush
        (B).
      </p>
      {custom.length > 0 && (
        <ul className="ww-life-list">
          {custom.map((c) => (
            <li key={c.id} id={`ww-mine-${c.id}`} tabIndex={-1}>
              <span>
                <b>{nameOf(c.id)}</b>
                <small>
                  {" "}
                  {ROLE_WORDS[c.role].toLowerCase()},{" "}
                  {c.habitat === "sea" ? "in the sea" : "on land"}, {c.tempMinC} to {c.tempMaxC} °C
                </small>
                {empty.has(c.id) && (
                  <em className="ww-life-warn" role="status">
                    No place in this world fits these conditions. Widen them, or paint its range.
                  </em>
                )}
              </span>
              <button
                type="button"
                className="ww-icon"
                aria-label={`Change ${nameOf(c.id)}`}
                title="Change its conditions"
                onClick={() => {
                  setEditing(true);
                  setDraft(draftOf(c, inputs.featureMeta[c.id]?.name ?? ""));
                }}
              >
                <Icon icon={Pencil} size="sm" />
              </button>
              <button
                type="button"
                className="ww-icon"
                aria-label={`Remove ${nameOf(c.id)}`}
                title="Remove this species"
                onClick={() => remove(c.id)}
              >
                <Icon icon={Trash2} size="sm" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {added && custom.some((c) => c.id === added) && (
        <p className="ww-hint" role="status">
          Added. Run Life to place it.
        </p>
      )}
      {!complex && custom.length > 0 && (
        <p className="ww-hint">Yours are not placed while the planet has no complex life.</p>
      )}
      {draft ? (
        <SpeciesForm
          draft={draft}
          editing={editing}
          onChange={setDraft}
          onSave={save}
          onCancel={() => {
            setDraft(null);
            setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            setEditing(false);
            setDraft(blankDraft());
          }}
        >
          <Icon icon={Plus} size="sm" /> Add a species
        </button>
      )}
      {custom.length > 0 && frame === null && <p className="ww-hint">Run Life to place them.</p>}
    </section>
  );
}

function SpeciesForm({
  draft,
  editing,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft;
  editing: boolean;
  onChange: (d: Draft) => void;
  onSave: (d: Draft) => void;
  onCancel: () => void;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  /** "Average temperature: from [5] to [28] °C": one row for the two ends of a range. */
  const range = (
    label: string,
    lo: keyof Draft,
    hi: keyof Draft,
    unit: string,
    min: number,
    max: number,
  ) => {
    const field = (key: keyof Draft, end: string) => (
      <input
        type="number"
        className="ww-num-input"
        aria-label={`${label}, ${end}`}
        min={min}
        max={max}
        step={unit === "mm" ? 50 : 1}
        value={draft[key] as number}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v)) set({ [key]: Math.max(min, Math.min(max, v)) } as Partial<Draft>);
        }}
      />
    );
    return (
      <div className="ww-life-range" role="group" aria-label={label}>
        <span>{label}: from</span>
        {field(lo, "from")}
        <span>to</span>
        {field(hi, "to")}
        <span>{unit}</span>
      </div>
    );
  };
  return (
    <form
      className="ww-life-form"
      aria-label={editing ? "Change a species" : "New species"}
      onSubmit={(e) => {
        e.preventDefault();
        onSave(draft);
      }}
    >
      <label className="ww-select">
        <span>Name</span>
        <input
          type="text"
          aria-label="Species name"
          placeholder="Leave empty to name it later"
          maxLength={120}
          value={draft.name}
          onChange={(e) => set({ name: e.target.value })}
        />
      </label>
      <Choice
        label="What it is"
        value={draft.role}
        options={SPECIES_ROLES.map((r) => ({ id: r, title: ROLE_WORDS[r] }))}
        onChange={(role) => set({ role })}
      />
      <Choice
        label="Where it lives"
        value={draft.habitat}
        options={SPECIES_HABITATS.map((h) => ({
          id: h,
          title: h === "sea" ? "In the sea" : "On land",
        }))}
        onChange={(habitat) => set({ habitat })}
      />
      {range("Average temperature", "tempMinC", "tempMaxC", "°C", -80, 80)}
      {draft.habitat === "land" && (
        <>
          {range("Rain a year", "rainMinMm", "rainMaxMm", "mm", 0, 12000)}
          <fieldset className="ww-biome-grid">
            <legend>Biomes (none picked means any)</legend>
            {LAND_BIOMES.map((b) => (
              <label key={b.k} className="ww-check">
                <input
                  type="checkbox"
                  checked={draft.biomes.includes(b.index)}
                  onChange={(e) =>
                    set({
                      biomes: e.target.checked
                        ? [...draft.biomes, b.index]
                        : draft.biomes.filter((x) => x !== b.index),
                    })
                  }
                />
                <span>{biomeText(b.k)}</span>
              </label>
            ))}
          </fieldset>
        </>
      )}
      <label className="ww-select">
        <span>Where it comes from</span>
        <select
          aria-label="Where it comes from"
          value={draft.origin}
          onChange={(e) => set({ origin: e.target.value as SpeciesOrigin })}
        >
          {SPECIES_ORIGINS.map((o) => (
            <option key={o} value={o}>
              {ORIGIN_WORDS[o]}
            </option>
          ))}
        </select>
      </label>
      {draft.origin !== "native" && (
        <label className="ww-select">
          <span>{draft.origin === "arrived" ? "From where" : "Made by"}</span>
          <input
            type="text"
            aria-label={draft.origin === "arrived" ? "From where" : "Made by"}
            maxLength={300}
            value={draft.originNote}
            onChange={(e) => set({ originNote: e.target.value })}
          />
        </label>
      )}
      <div className="ww-row">
        <button type="submit" className="primary">
          {editing ? "Save the species" : "Add the species"}
        </button>
        <button type="button" className="ww-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="ww-hint">
        Changing a species makes Life out of date; run it to place the species. It then appears in
        Places, where it can be named, locked and linked to an entry.
      </p>
    </form>
  );
}
