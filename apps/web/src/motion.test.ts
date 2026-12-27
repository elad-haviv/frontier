// @vitest-environment happy-dom
import { createElement, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEAVE, useLeave } from "./motion.ts";

let root: Root;
const plain = Element.prototype.animate;
const Card = ({ kind, label }: { kind: string; label: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLeave(ref, LEAVE.fade);
  return createElement("div", { ref, className: kind }, createElement("input", { title: label }));
};
const draw = async (kind: string | null, label = "") => {
  const card = kind && createElement(Card, { key: label, kind, label });
  flushSync(() => root.render(createElement("section", null, card)));
  await Promise.resolve();
};
const labels = () => [...document.querySelectorAll("input")].map((i) => i.title);

beforeEach(() => {
  // An animation that has not ended.
  Element.prototype.animate = vi.fn(() => ({}) as Animation);
  document.body.replaceChildren(document.createElement("main"));
  root = createRoot(document.querySelector("main")!);
});
afterEach(() => {
  flushSync(() => root.unmount());
  Element.prototype.animate = plain;
});

describe("something leaving", () => {
  it("stays as a copy that cannot be used", async () => {
    await draw("sheet", "First");
    await draw(null);
    expect(labels()).toEqual(["First"]);
    expect(document.querySelector<HTMLElement>(".sheet")!.inert).toBe(true);
    expect(document.querySelector("input")!.readOnly).toBe(true);
  });

  it("makes way at once for the next of its kind, and not for another kind", async () => {
    await draw("sheet", "First");
    await draw(null);
    await draw("dialog", "Other");
    expect(labels().sort()).toEqual(["First", "Other"]);
    await draw("sheet", "Second");
    expect(labels()).not.toContain("First");
    expect(labels()).toContain("Second");
  });

  it("shows no copy when the next of its kind takes its place in the same step", async () => {
    await draw("sheet", "First");
    await draw("sheet", "Second");
    expect(labels()).toEqual(["Second"]);
  });
});
