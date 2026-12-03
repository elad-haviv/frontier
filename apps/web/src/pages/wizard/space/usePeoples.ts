/** The peoples of the world's History, for the sky's chooser and its sky view: read from the built world as it is now. */
import { useMemo } from "react";
import { FULL_N } from "../../../wizard/core/grid.ts";
import { rowsOf } from "../../../wizard/features/model.ts";
import { type PeoplesView, peoplesView } from "../../../wizard/space/index.ts";
import type { SessionState } from "../session.ts";

export function usePeoplesView(state: SessionState): PeoplesView {
  const { frame, inputs, stages, fullPending } = state;
  const built = stages.find((s) => s.id === "civilisations")?.hasOutputs ?? false;
  return useMemo(
    () =>
      peoplesView(
        frame && built
          ? rowsOf(
              frame.features.filter((f) => f.kind === "people"),
              inputs,
            )
          : null,
        built,
        fullPending,
        // A sketch-size run's peoples are not the full run's: listed, but never taken as the History.
        !!frame && frame.n >= FULL_N,
      ),
    [frame, built, fullPending, inputs],
  );
}
