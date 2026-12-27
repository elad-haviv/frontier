// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TipProvider } from "./Tip.tsx";
import { ToastProvider, type ToastOptions, useToast } from "./Toast.tsx";

let show: (options: ToastOptions) => void;
let root: Root;
const Grab = () => {
  show = useToast();
  return null;
};
const words = () =>
  document.querySelector(".ui-toast:not([inert]) .ui-toast-message")?.textContent ?? null;
const pass = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const put = (options: ToastOptions) => act(async () => show(options));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      createElement(TipProvider, null, createElement(ToastProvider, null, createElement(Grab))),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("the toast", () => {
  it("keeps Undo when a plain message comes, and shows that one after it", async () => {
    await put({ message: "Deleted.", action: { label: "Undo", run: () => undefined } });
    await put({ message: "Copied." });
    expect(words()).toBe("Deleted.");
    await pass(8000);
    expect(words()).toBe("Copied.");
    await pass(4000);
    expect(words()).toBeNull();
  });

  it("gives way to a newer action, and a plain message to anything", async () => {
    await put({ message: "One." });
    await put({ message: "Two." });
    expect(words()).toBe("Two.");
    await put({ message: "Deleted A.", action: { label: "Undo", run: () => undefined } });
    await put({ message: "Deleted B.", action: { label: "Undo", run: () => undefined } });
    expect(words()).toBe("Deleted B.");
  });

  it("waits while it has the focus", async () => {
    const run = vi.fn();
    await put({ message: "Deleted.", action: { label: "Undo", run } });
    const undo = document.querySelector<HTMLButtonElement>(".ui-toast-action")!;
    await act(async () => undo.focus());
    await pass(60_000);
    expect(words()).toBe("Deleted.");
    await act(async () => undo.click());
    expect(run).toHaveBeenCalledOnce();
    expect(words()).toBeNull();
  });
});
