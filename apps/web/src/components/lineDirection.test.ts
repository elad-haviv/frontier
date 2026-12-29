import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { lineDirections } from "./lineDirection.ts";

it("each line goes the way of its words, and a line without any the way of the one above", () => {
  const state = EditorState.create({ doc: "Fish\n- דג שעיר\n- \n\nFur" });
  const dirs: string[] = [];
  lineDirections(state).between(0, state.doc.length, (_f, _t, d) => {
    dirs.push((d.spec as { attributes: { dir: string } }).attributes.dir);
  });
  expect(dirs).toEqual(["ltr", "rtl", "rtl", "rtl", "ltr"]);
});
