/**
 * The world's places and their export, registered as one extension: the Places panel in the side
 * panel, and (through the page) the pins on the map and the "Make maps…" action. The screen asks
 * this module for `useFeaturePins` and `MakeMaps`.
 */
import { registerWizardExtension } from "../extensions.ts";
import "./features.css";
import { ExportDialog } from "./ExportDialog.tsx";
import { FeaturesPanel } from "./FeaturesPanel.tsx";
import type { SessionState, WizardSession } from "../session.ts";
import { setFeaturesUi, useFeaturesUi } from "./store.ts";

registerWizardExtension({
  id: "features",
  sidePanel: (ctx) => <FeaturesPanel ctx={ctx} />,
});

export { useFeaturePins } from "./useFeatures.ts";

/** The "Make maps…" action: enabled once the biomes are built; opens the export dialog. */
export function MakeMaps({ session, state }: { session: WizardSession; state: SessionState }) {
  const ui = useFeaturesUi();
  const ready = state.stages.some((s) => s.id === "biomes" && s.hasOutputs);
  const stale = state.stages.some((s) => s.built && s.status === "stale");
  return (
    <>
      <button
        type="button"
        className={stale ? "" : "primary"}
        disabled={!ready || state.busy !== null}
        title={
          ready
            ? "Make a globe map, with zones, rivers and markers, in your project"
            : "Build the biomes first"
        }
        onClick={() => setFeaturesUi({ exporting: true })}
      >
        Make maps…
      </button>
      {ui.exporting && (
        <ExportDialog
          session={session}
          state={state}
          onClose={() => setFeaturesUi({ exporting: false })}
        />
      )}
    </>
  );
}
