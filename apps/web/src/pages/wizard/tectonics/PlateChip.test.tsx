// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlateChip } from "./PlateChip.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** An observer that reports what the test tells it, for the elements it watches. */
const watched = new Set<Element>();
let report: (el: Element, seen: boolean) => void = () => {};
class FakeObserver {
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {
    report = (el, seen) => {
      if (watched.has(el)) this.cb([{ isIntersecting: seen }]);
    };
  }
  observe(el: Element) {
    watched.add(el);
  }
  unobserve(el: Element) {
    watched.delete(el);
  }
  disconnect() {
    watched.clear();
  }
}

const row = (n: number): HTMLElement => {
  const li = document.createElement("li");
  li.className = "ww-plate";
  li.dataset["plate"] = String(n);
  li.innerHTML = "<details><summary>row</summary></details>";
  return li;
};
const settle = () => act(async () => new Promise((r) => requestAnimationFrame(() => r(undefined))));

describe("the plate button on the map", () => {
  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    document.body.innerHTML = "";
    watched.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows when the open plate's row is out of sight, follows the row if it is drawn again, and finds a row that comes late", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    // The row is not on the page yet when the button is: no button, and nothing to watch.
    await act(async () => root.render(<PlateChip plate={3} name="Plate 3" />));
    expect(host.querySelector("button")).toBeNull();
    // The row comes later: it is watched from then on.
    const list = document.createElement("ul");
    document.body.append(list);
    const first = row(3);
    await act(async () => list.append(first));
    await settle();
    const summary1 = first.querySelector("summary")!;
    expect(watched.has(summary1)).toBe(true);
    await act(async () => report(summary1, false));
    const button = host.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Plate 3 · see in list");
    // The row is drawn again as a new element: the old one is let go, the new one watched, and
    // the button goes when the new row is in sight.
    const second = row(3);
    await act(async () => first.replaceWith(second));
    await settle();
    const summary2 = second.querySelector("summary")!;
    expect(watched.has(summary1)).toBe(false);
    expect(watched.has(summary2)).toBe(true);
    await act(async () => report(summary2, true));
    expect(host.querySelector("button")).toBeNull();
    // No plate open: nothing.
    await act(async () => root.render(<PlateChip plate={null} name="Plate" />));
    expect(host.querySelector("button")).toBeNull();
    await act(async () => root.unmount());
  });
});
