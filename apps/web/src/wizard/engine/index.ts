/** The World Wizard's engine: a pipeline in a worker (or on the main thread) behind a typed client. */
export * from "./protocol.ts";
export * from "./client.ts";
export {
  describePreview,
  erosionLines,
  erosionSentence,
  erosionSummary,
  layerWords,
  stageLine,
  type ErosionSummary,
  type PreviewWords,
} from "./words.ts";
export { explainStale, changedKeys } from "./reasons.ts";
export { applyPatch, diffPatch, trimPatch, EMPTY_RAN, type Patch } from "./ran.ts";
