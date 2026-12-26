/**
 * Live preview: on every line except the one being edited, Markdown marks are hidden and the text
 * is shown as it will read, in the reading font, and image embeds as their images. The
 * frontmatter folds into one line that opens the Properties panel. Showing never changes the
 * document; only dragging an image's edge does, and then only that embed's text (see
 * imageWidget.ts).
 */
import { syntaxTree } from "@codemirror/language";
import { type EditorState, Facet, type Line, type Range, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { readFrontmatter } from "@frontier/vault";
import { readImageEmbed } from "./embedWidth.ts";
import { ImageWidget, notePath } from "./imageWidget.ts";
import { ThingWidget } from "./thingWidget.ts";
import { type Block, blockOf, gapAcross, gapUnder } from "./readingGaps.ts";
import { isRow } from "./tableEdit.ts";

const hide = Decoration.replace({});
const mark = (cls: string) => Decoration.mark({ class: cls });
const paragraph = Decoration.line({ class: "cm-lp-p" });

/** A line with a space of its own, in ems of the reading size (styles.css). */
const spaced = (cls: string, gap: number) =>
  Decoration.line({ class: cls, attributes: { style: `--gap: ${gap.toFixed(3)}` } });

const HEADING = /^(#{1,6})[ \t]+/;
/** Lines that are not a plain paragraph: list items, quotes, rules and fences. */
const NOT_PARAGRAPH = /^\s*(?:[-*+][ \t]|\d+[.)][ \t]|>|(?:[-*_][ \t]*){3,}$|```|~~~)/;
const WIKI = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const STRONG = /(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g;
const EM = /(?<![*\w])(\*|_)(?=\S)([^*_\n]+?)(?<=\S)\1(?![*\w])/g;
const CODE = /(`+)[^`\n]+?\1/g;
const STRIKE = /(~~)(?=\S)(.+?)(?<=\S)~~/g;
/** Underline, written as Obsidian writes it; the closing tag is one longer than the opening. */
const UNDERLINE = /<u>(.+?)<\/u>/gi;

function inCode(view: EditorView, pos: number): boolean {
  for (
    let node: { name: string; parent: unknown } | null = syntaxTree(view.state).resolveInner(
      pos,
      1,
    );
    node;
  ) {
    if (/Code/.test(node.name)) return true;
    node = node.parent as { name: string; parent: unknown } | null;
  }
  return false;
}

/** How many list items hold a place: 0 outside lists, 2 in a list inside a list. */
function listDepth(state: EditorState, pos: number): number {
  let depth = 0;
  for (
    let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(
      state,
    ).resolveInner(pos, 1);
    node;
  ) {
    if (node.name === "ListItem") depth++;
    node = node.parent;
  }
  return depth;
}

/** A line of text as a block of the page, and how deep in lists it is. */
function lineBlock(view: EditorView, line: Line): { block: Block; depth: number } {
  if (inCode(view, line.from)) return { block: "code", depth: 0 };
  const start = line.from + line.text.search(/\S/);
  return { block: blockOf(line.text), depth: listDepth(view.state, start) };
}

/** The end of the frontmatter block, or 0 when the note has none. */
export function frontmatterEnd(state: EditorState): number {
  const doc = state.doc;
  if (doc.lines < 2 || doc.line(1).text.trim() !== "---") return 0;
  for (let n = 2; n <= Math.min(doc.lines, 200); n++) {
    if (doc.line(n).text.trim() === "---") return doc.line(n).to;
  }
  return 0;
}

function build(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  const { state } = view;
  const active = new Set<number>();
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number;
    const b = state.doc.lineAt(r.to).number;
    for (let n = a; n <= b; n++) active.add(n);
  }
  const skipUntil = frontmatterEnd(state);

  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (line.to <= skipUntil) continue;
      if (line.text.trim() === "") {
        if (inCode(view, line.from)) {
          out.push(Decoration.line({ class: "cm-lp-code" }).range(line.from));
          continue;
        }
        // The first blank line after a block takes the space the page leaves there. Any further
        // ones are the author's own, such as the one a new paragraph is about to be typed on.
        const above = line.number > 1 ? state.doc.line(line.number - 1) : null;
        if (!above || above.to <= skipUntil || above.text.trim() === "") continue;
        let next: Line | null = null;
        for (let n = line.number + 1; n <= state.doc.lines && !next; n++) {
          const l = state.doc.line(n);
          if (l.text.trim() !== "") next = l;
        }
        const gap = gapAcross(
          lineBlock(view, above).block,
          next ? lineBlock(view, next).block : null,
        );
        out.push(spaced("cm-lp-gap", gap).range(line.from));
        continue;
      }
      const here = lineBlock(view, line);
      const above = line.number > 1 ? state.doc.line(line.number - 1) : null;
      if (above && above.to > skipUntil && above.text.trim() !== "") {
        const gap = gapUnder(lineBlock(view, above), here);
        if (gap > 0) out.push(spaced("cm-lp-under", gap).range(line.from));
      }
      // Code and tables keep the fixed-width font, so code reads as code and columns line up.
      if (inCode(view, line.from)) {
        out.push(Decoration.line({ class: "cm-lp-code" }).range(line.from));
        continue;
      }
      if (isRow(line.text)) out.push(Decoration.line({ class: "cm-lp-table" }).range(line.from));

      // Lists and quotes are set in as on the page. What stands before the text keeps its place in
      // that space, so the text does not move when the cursor comes to the line.
      if (here.depth > 0) {
        const lead = /^\s*(?:(?:[-*+]|\d+[.)])(?:[ \t]+|$))?/.exec(line.text)![0].length;
        const attributes = { style: `--depth: ${here.depth}` };
        const cls = lead > 0 ? "cm-lp-li cm-lp-hung" : "cm-lp-li";
        out.push(Decoration.line({ class: cls, attributes }).range(line.from));
        if (lead > 0) out.push(mark("cm-lp-lead").range(line.from, line.from + lead));
      } else if (here.block === "quote") {
        const lead = /^\s*(?:>[ \t]?)+/.exec(line.text)![0].length;
        const cls = active.has(line.number) ? "cm-lp-quote is-active" : "cm-lp-quote";
        out.push(Decoration.line({ class: cls }).range(line.from));
        out.push(mark("cm-lp-lead").range(line.from, line.from + lead));
        // A ">" on its own parts two paragraphs of the quote, as a blank line does outside one.
        if (lead === line.length)
          out.push(spaced("cm-lp-gap", gapAcross("quote", "quote")).range(line.from));
      }

      const h = HEADING.exec(line.text);
      if (h) {
        out.push(Decoration.line({ class: `cm-lp-h cm-lp-h${h[1]!.length}` }).range(line.from));
        if (!active.has(line.number)) out.push(hide.range(line.from, line.from + h[0].length));
      }
      // A paragraph written straight above the next line (no blank line between) gets a small gap
      // under it on phones, so paragraphs and headings don't run together (see styles.css).
      else if (
        !isRow(line.text) &&
        !NOT_PARAGRAPH.test(line.text) &&
        line.number < state.doc.lines &&
        state.doc.line(line.number + 1).text.trim() !== "" &&
        blockOf(state.doc.line(line.number + 1).text) === "paragraph"
      ) {
        out.push(paragraph.range(line.from));
      }
      if (active.has(line.number)) continue;

      const taken: [number, number][] = [];
      const free = (a: number, b: number) => taken.every(([x, y]) => b <= x || a >= y);

      CODE.lastIndex = 0;
      for (let m: RegExpExecArray | null; (m = CODE.exec(line.text));) {
        const start = line.from + m.index;
        const end = start + m[0].length;
        taken.push([start, end]);
        out.push(mark("cm-lp-icode").range(start, end));
      }

      WIKI.lastIndex = 0;
      for (let m: RegExpExecArray | null; (m = WIKI.exec(line.text));) {
        const start = line.from + m.index;
        const end = start + m[0].length;
        if (inCode(view, start)) continue;
        taken.push([start, end]);
        const open = start + m[1]!.length + 2;
        const inner = m[2]!;
        const pipe = /\\?\|/.exec(inner);
        const shownFrom = pipe ? open + pipe.index + pipe[0].length : open;
        if (m[1] === "!") {
          const image = readImageEmbed(m[0]);
          const from = state.facet(notePath);
          if (image && from) {
            const widget = new ImageWidget(m[0], image, from, isRow(line.text));
            out.push(Decoration.replace({ widget }).range(start, end));
            continue;
          }
          if (!image) {
            const target = inner.split(/\\?\|/)[0]!;
            const widget = new ThingWidget(m[0], target);
            out.push(Decoration.replace({ widget }).range(start, end));
            continue;
          }
          out.push(mark("cm-lp-embed").range(start, end));
          continue;
        }
        if (shownFrom === end - 2) continue;
        out.push(hide.range(start, shownFrom));
        out.push(mark("cm-lp-link").range(shownFrom, end - 2));
        out.push(hide.range(end - 2, end));
      }

      for (const [re, cls] of [
        [UNDERLINE, "cm-lp-u"],
        [STRONG, "cm-lp-strong"],
        [EM, "cm-lp-em"],
        [STRIKE, "cm-lp-strike"],
      ] as const) {
        re.lastIndex = 0;
        for (let m: RegExpExecArray | null; (m = re.exec(line.text));) {
          const start = line.from + m.index;
          const end = start + m[0].length;
          // The marks' lengths at each end: "**" and "**", or "<u>" and "</u>".
          const open = re === UNDERLINE ? 3 : m[1]!.length;
          const close = re === UNDERLINE ? 4 : open;
          // Underline may hold bold and the rest, so only it may overlap them.
          if ((re !== UNDERLINE && !free(start, end)) || inCode(view, start)) continue;
          if (re !== UNDERLINE) taken.push([start, end]);
          out.push(hide.range(start, start + open));
          out.push(mark(cls).range(start + open, end - close));
          out.push(hide.range(end - close, end));
        }
      }
    }
  }
  return Decoration.set(out, true);
}

const marks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        // A long note is read in steps: lists and code further down are known a little later.
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = build(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/** Called when the folded frontmatter line is chosen, to open the Properties panel. */
export const openProperties = Facet.define<() => void, (() => void) | null>({
  combine: (values) => values[0] ?? null,
});

/** "Properties: 2 aliases, type", from the frontmatter's keys. */
export function propertiesSummary(data: Record<string, unknown>): string {
  const parts = Object.entries(data).map(([key, value]) =>
    Array.isArray(value) ? `${value.length} ${key}` : key,
  );
  return parts.length ? `Properties: ${parts.join(", ")}` : "Properties";
}

class PropertiesWidget extends WidgetType {
  constructor(readonly summary: string) {
    super();
  }
  override eq(other: PropertiesWidget) {
    return other.summary === this.summary;
  }
  toDOM(view: EditorView) {
    const line = document.createElement("div");
    line.className = "cm-lp-props";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = this.summary;
    button.title = "Open the Properties panel";
    // A press must not move the editor's cursor into the hidden lines, which would unfold them.
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => view.state.facet(openProperties)?.());
    line.append(button);
    return line;
  }
}

function frontmatterDecorations(state: EditorState): DecorationSet {
  const end = frontmatterEnd(state);
  if (end === 0) return Decoration.none;
  const touched = state.selection.ranges.some((r) => r.from <= end);
  const { data, error } = readFrontmatter(state.sliceDoc(0, end));
  // While the cursor is in it, or when it cannot be read, the frontmatter shows as written, in
  // the fixed-width font, so it can be corrected by hand.
  if (touched || error || !data) {
    const lines: Range<Decoration>[] = [];
    for (let n = 1; n <= state.doc.lineAt(end).number; n++) {
      lines.push(Decoration.line({ class: "cm-lp-fm" }).range(state.doc.line(n).from));
    }
    return Decoration.set(lines);
  }
  return Decoration.set([
    Decoration.replace({
      widget: new PropertiesWidget(propertiesSummary(data)),
      block: true,
    }).range(0, end),
  ]);
}

/** Folding lines away must be done from the state, not from a view plugin. */
const frontmatterFold = StateField.define<DecorationSet>({
  create: frontmatterDecorations,
  update: (decorations, tr) =>
    tr.docChanged || tr.selection ? frontmatterDecorations(tr.state) : decorations,
  provide: (field) => EditorView.decorations.from(field),
});

export const livePreview = [
  marks,
  frontmatterFold,
  EditorView.editorAttributes.of({ class: "cm-reading" }),
];
