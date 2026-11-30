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

/** The Make maps dialog, when it is open. Mounted once by the screen, whichever button opened it. */
export function MakeMapsDialog({
  session,
  state,
}: {
  session: WizardSession;
  state: SessionState;
}) {
  const ui = useFeaturesUi();
  if (!ui.exporting) return null;
  return (
    <ExportDialog
      session={session}
      state={state}
      onClose={() => setFeaturesUi({ exporting: false })}
    />
  );
}

/** Whether Make maps… can be used now, and why not when it cannot. */
export function makeMapsState(state: SessionState): { ready: boolean; title: string } {
  const ready = state.stages.some((s) => s.id === "biomes" && s.hasOutputs);
  return {
    ready,
    title: ready
      ? "Make a globe map, with zones, rivers and markers, in your project"
      : "Build the biomes first",
  };
}

export const openMakeMaps = (): void => setFeaturesUi({ exporting: true });

/** The "Make maps…" button (a world action, not a run: a quiet button in the header). */
export function MakeMaps({ session, state }: { session: WizardSession; state: SessionState }) {
  const { ready, title } = makeMapsState(state);
  return (
    <>
      <button
        type="button"
        className="ww-ghost"
        disabled={!ready || state.busy !== null}
        title={title}
        onClick={openMakeMaps}
      >
        Make maps…
      </button>
      <MakeMapsDialog session={session} state={state} />
    </>
  );
}
