/** What the author brought to an adopted world, said in lines: each thing, its place or stage, and a way to see it. */
import { useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { Diamond } from "lucide-react";
import { type Given, latLonOf, whereWords } from "../../../wizard/audit/index.ts";
import type { WorldInputs } from "../../../wizard/index.ts";
import { GivenChip } from "../PipelinePanel.tsx";

export interface BroughtPlace {
  id: string;
  name: string;
  /** Where the author's own point is (their own, or chosen by the wizard); null while it waits. */
  position: [number, number, number] | null;
  how: "given" | "inferred";
}

/** The places of an adopted world, in the order they were brought. */
export function broughtPlaces(
  inputs: Pick<WorldInputs, "userFeatures" | "adopt" | "featureMeta">,
): BroughtPlace[] {
  const own = inputs.userFeatures
    .filter((u) => u.props.adopted === true)
    .map((u) => ({
      id: u.id,
      name: String(inputs.featureMeta[u.id]?.name ?? u.props.name ?? u.id),
      position: u.position as [number, number, number],
      how: (u.props.how === "inferred" ? "inferred" : "given") as "given" | "inferred",
    }));
  const waiting = (inputs.adopt?.unplaced ?? []).map((w) => ({
    id: w.id,
    name: w.name,
    position: null,
    how: "given" as const,
  }));
  return [...own, ...waiting];
}

const KEY = (name: string, seed: number): string => `ww-brought:${name}:${seed}`;

const split = (label: string): [string, string] => {
  const at = label.indexOf(": ");
  return at < 0 ? [label, ""] : [label.slice(0, at), label.slice(at + 2)];
};

export function BroughtCard({
  inputs,
  onShowStage,
  onShowPlace,
}: {
  inputs: Pick<WorldInputs, "userFeatures" | "adopt" | "featureMeta" | "name" | "seed">;
  onShowStage: (g: Given) => void;
  onShowPlace: (at: [number, number, number]) => void;
}) {
  // Open the first time the author sees it; after that one line, which opens again.
  const [open, setOpen] = useState(() => {
    try {
      const k = KEY(inputs.name, inputs.seed);
      const seen = localStorage.getItem(k) === "1";
      localStorage.setItem(k, "1");
      return !seen;
    } catch {
      return true;
    }
  });
  const brought = inputs.adopt?.given ?? [];
  if (brought.length === 0) return null;
  const places = broughtPlaces(inputs);
  const items = brought.filter((g) => g.id !== "places");
  const count = items.length + (places.length > 0 ? 1 : 0);
  if (!open)
    return (
      <section
        className="ww-given-card is-folded"
        aria-label="What you brought"
        data-testid="brought-card"
      >
        <p>
          <b>What you brought:</b> {count} {count === 1 ? "thing" : "things"}, all kept{" "}
          <button type="button" className="ww-linklike" onClick={() => setOpen(true)}>
            Show
          </button>
        </p>
      </section>
    );
  return (
    <section className="ww-given-card" aria-label="What you brought" data-testid="brought-card">
      <h3>
        What you brought{" "}
        <button type="button" className="ww-linklike" onClick={() => setOpen(false)}>
          Fold
        </button>
      </h3>
      <ul>
        {brought.map((g) => {
          if (g.id === "places")
            return (
              <li key={g.id} data-given-item="places" className="ww-brought-places">
                <div className="ww-brought-row">
                  <GivenChip how={g.how} />
                  <span className="ww-brought-label">Places you named</span>
                  <span className="ww-brought-value">{places.length}</span>
                </div>
                <ul aria-label="Your places">
                  {places.map((p) => (
                    <li key={p.id} data-place={p.id} data-state={p.position ? p.how : "waiting"}>
                      <Icon icon={Diamond} size="sm" className="ww-diamond" />
                      <span>
                        <b>{p.name}</b>,{" "}
                        {p.position
                          ? p.how === "inferred"
                            ? "spot chosen by the wizard"
                            : whereWords({ where: latLonOf(p.position) })
                          : "waiting for a spot"}
                      </span>
                      {p.position && (
                        <button
                          type="button"
                          className="ww-linklike"
                          onClick={() => onShowPlace(p.position!)}
                        >
                          Show
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            );
          const [label, value] = split(g.label);
          return (
            <li key={g.id} data-given-item={g.id}>
              <div className="ww-brought-row">
                <GivenChip how={g.how} />
                <span className="ww-brought-label">{label}</span>
                <span className="ww-brought-value">{value}</span>
                <button type="button" className="ww-linklike" onClick={() => onShowStage(g)}>
                  Show
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {(inputs.adopt?.looked ?? []).map((l) => (
        <p className="ww-hint" key={l.assetId} data-testid="brought-looked">
          Kept with the world to look at, not read: {l.name || l.assetId}.
        </p>
      ))}
      <p className="ww-hint">
        <b>Given</b>: what you brought. It is kept exactly and locked; no run changes it, and the
        wizard asks before any fix touches it. <b>Inferred</b>: worked out from what you brought,
        like the coast read from your height map.
      </p>
    </section>
  );
}
