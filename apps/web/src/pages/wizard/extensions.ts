/**
 * Where other parts of the wizard plug in (brushes, the quick start gallery, import, features and
 * encyclopedia links, export to a map) without editing the screen. A part registers once, at
 * module load, and gets a slot in the map's toolbar and/or the side panel. Both get the same
 * context: the session (inputs, history, engine calls) and what the map is showing.
 *
 *   registerWizardExtension({
 *     id: "brushes",
 *     toolbar: (ctx) => <BrushButton session={ctx.session} />,
 *     sidePanel: (ctx) => <BrushPanel state={ctx.state} />,
 *   });
 */
import type { ReactNode } from "react";
import type { StageId, ViewId } from "../../wizard/index.ts";
import type { SessionState, WizardSession } from "./session.ts";

export interface ExtensionContext {
  session: WizardSession;
  state: SessionState;
  view: ViewId;
  month: number;
  /** The stage whose controls are open ("planet" for the planet card). */
  selected: StageId | "planet";
  /** The screen is phone-sized: tools that need room show as a sheet at the bottom instead. */
  phone: boolean;
  /** Changes the map's layer. */
  setView: (view: ViewId) => void;
  /** Opens a place as a site (the level below a region). Absent where the screen cannot. */
  openSite?: (placeId: string) => void;
}

export interface WizardExtension {
  id: string;
  /** Buttons for the strip above the map. */
  toolbar?: (ctx: ExtensionContext) => ReactNode;
  /** On a phone: a sheet that takes the place of the Run bar while it has something to show. */
  sheet?: (ctx: ExtensionContext) => ReactNode;
  /** A section under the selected stage's controls. */
  sidePanel?: (ctx: ExtensionContext) => ReactNode;
}

const registered = new Map<string, WizardExtension>();

export function registerWizardExtension(ext: WizardExtension): void {
  registered.set(ext.id, ext);
}

export const wizardExtensions = (): WizardExtension[] => [...registered.values()];
