/** The History list, registered as an extension: a section under the stage's controls. */
import { registerWizardExtension } from "../extensions.ts";
import "./civ.css";
import { HistoryPanel } from "./HistoryPanel.tsx";

registerWizardExtension({
  id: "history",
  sidePanel: (ctx) => <HistoryPanel ctx={ctx} />,
});

export { CivMapPick, TimeBar } from "./CivWidgets.tsx";
export { resetCivUi, setCivUi, useCivUi } from "./store.ts";
export { useCiv } from "./useCiv.ts";
