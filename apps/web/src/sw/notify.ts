/**
 * Stage 69: what the worker does with a notification, as pure functions it calls.
 */

export interface Shown {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** The message a push carried, or a plain one when it cannot be read (a push must always show). */
export function shownOf(text: string | null): Shown {
  const plain: Shown = { title: "Frontier", body: "", url: "/", tag: "frontier" };
  if (!text) return plain;
  try {
    const o = JSON.parse(text) as Partial<Record<keyof Shown, unknown>>;
    const str = (v: unknown, or: string) => (typeof v === "string" && v ? v : or);
    const url = str(o.url, "/");
    return {
      title: str(o.title, plain.title),
      body: str(o.body, ""),
      // Only an address on this server; the worker opens it.
      url: url.startsWith("/") && !url.startsWith("//") ? url : "/",
      tag: str(o.tag, plain.tag),
    };
  } catch {
    return plain;
  }
}

/** The window to show the page in: one already there if any, the focused one first. */
export function windowFor<C extends { url: string; focused: boolean }>(
  clients: readonly C[],
  origin: string,
): C | null {
  const ours = clients.filter((c) => c.url.startsWith(origin));
  return ours.find((c) => c.focused) ?? ours[0] ?? null;
}
