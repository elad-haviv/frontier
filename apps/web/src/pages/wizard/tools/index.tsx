/**
 * The map tools of the World Wizard, registered as one extension: the brush and region locks, the
 * quick start gallery, and importing a land mask or a height map. The screen asks this module for
 * the map's painting (`useMapPaint`) and for the quick start; the toolbar and the side panel come
 * through `registerWizardExtension`.
 */
import { registerWizardExtension } from "../extensions.ts";
import "./tools.css";
import { BrushSheet, BrushToolbar, HandWorkPanel } from "./BrushUi.tsx";
import { ImportCard, ImportHost } from "./ImportUi.tsx";
import { SeedBrowser } from "./QuickStartUi.tsx";

registerWizardExtension({
  id: "map-tools",
  toolbar: (ctx) => <BrushToolbar ctx={ctx} />,
  sheet: (ctx) => <BrushSheet ctx={ctx} />,
  sidePanel: (ctx) => (
    <>
      <HandWorkPanel ctx={ctx} />
      {(ctx.selected === "crust" || ctx.selected === "height") && (
        <ImportCard ctx={ctx} stage={ctx.selected} />
      )}
      <ImportHost ctx={ctx} />
      <SeedBrowser session={ctx.session} state={ctx.state} />
    </>
  ),
});

export { useMapPaint } from "./paint.ts";
export { QuickStart } from "./QuickStartUi.tsx";
export { openImport, setTools, useTools } from "./toolsStore.ts";
