import type { KeyboardEvent } from "react";

/** A selection bar is a toolbar: the arrows move between its buttons. */
export function toolbarArrows(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  const at = items.indexOf(e.target as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  items[(at + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length]?.focus();
}
