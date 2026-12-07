/**
 * In live preview, `![[Name]]` that names a map, chronicle or tree (stage 44) is shown away from
 * the cursor as a one-line chip with its kind and name; anything else stays as written. The text
 * under the chip is the same `![[…]]` the reader draws as a card.
 */
import { WidgetType } from "@codemirror/view";
import { findThing, loadThings, THING_WORD } from "../render/things.ts";

export class ThingWidget extends WidgetType {
  constructor(
    readonly raw: string,
    /** What is written between the brackets, without the width. */
    readonly target: string,
  ) {
    super();
  }

  override eq(other: ThingWidget): boolean {
    return other.raw === this.raw;
  }

  override toDOM(): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-lp-embed";
    wrap.textContent = this.raw;
    void loadThings().then(
      (things) => {
        const thing = findThing(things, this.target);
        if (!thing) return;
        wrap.className = "cm-lp-thing";
        wrap.textContent = "";
        const kind = document.createElement("span");
        kind.className = "cm-lp-thing-kind";
        kind.textContent = THING_WORD[thing.kind];
        wrap.append(kind, ` ${thing.title}`);
        wrap.title = this.raw;
      },
      () => undefined,
    );
    return wrap;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}
