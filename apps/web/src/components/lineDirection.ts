import { type EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { directionOf } from "../render/direction.ts";

const LINE = {
  rtl: Decoration.line({ attributes: { dir: "rtl" } }),
  ltr: Decoration.line({ attributes: { dir: "ltr" } }),
};

/**
 * Gives each line the direction of its own words. A line with none yet, such as a new bullet,
 * goes the way of the line above it, so the cursor does not jump as the first letter is typed.
 */
export function lineDirections(state: EditorState): DecorationSet {
  const made = new RangeSetBuilder<Decoration>();
  let last: "rtl" | "ltr" = "ltr";
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    last = directionOf(line.text) ?? last;
    made.add(line.from, line.from, LINE[last]);
  }
  return made.finish();
}

/** Text in Hebrew and in English, each line going its own way. For short texts such as notes. */
export const lineDirection = [
  EditorView.perLineTextDirection.of(true),
  EditorView.decorations.compute(["doc"], lineDirections),
];
