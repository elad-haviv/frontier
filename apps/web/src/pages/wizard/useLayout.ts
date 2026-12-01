import { type RefObject, useLayoutEffect, useState } from "react";

export type Layout = "phone" | "tablet" | "wide";

const layoutOf = (px: number, rem: number): Layout =>
  px < 40 * rem ? "phone" : px < 52 * rem ? "tablet" : "wide";

/** Which of the screen's three layouts fits the room it has (not the window: a library pane may take some). */
export function useLayout(root: RefObject<HTMLDivElement | null>): Layout {
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const [layout, setLayout] = useState<Layout>(() => layoutOf(window.innerWidth, rem()));
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => setLayout(layoutOf(el.clientWidth, rem()));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [root]);
  return layout;
}
