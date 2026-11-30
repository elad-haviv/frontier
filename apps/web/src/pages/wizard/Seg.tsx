/**
 * A row of toggle buttons that is one Tab stop: Tab lands on the pressed button (or the first),
 * and the arrow keys, Home and End move between the buttons. Without this a screen with five
 * rows of buttons takes thirty Tab presses to cross.
 */
import type { KeyboardEvent as ReactKey, ReactNode } from "react";

/** Arrow keys move the focus between the `data-roving` buttons inside the element. */
export function onRovingKey(e: ReactKey<HTMLElement>): void {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-roving]")].filter(
    (el) => !(el as HTMLButtonElement).disabled,
  );
  const at = items.indexOf(document.activeElement as HTMLElement);
  if (at < 0 || items.length < 2) return;
  let next: number;
  if (e.key === "Home") next = 0;
  else if (e.key === "End") next = items.length - 1;
  else if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (at + 1) % items.length;
  else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
    next = (at - 1 + items.length) % items.length;
  else return;
  e.preventDefault();
  items[next]!.focus();
}

export interface SegItem {
  id: string;
  text: ReactNode;
  on: boolean;
  onClick: () => void;
  title?: string | undefined;
  /** Looks and reads as unavailable but stays focusable, so its reason can be read. */
  ariaDisabled?: boolean | undefined;
  className?: string | undefined;
  describedBy?: string | undefined;
  /** A longer description for a screen reader (`aria-description`). */
  description?: string | undefined;
}

/** The index to land on: the first pressed button, or the first. */
export const landing = (items: readonly { on: boolean }[]): number =>
  Math.max(
    0,
    items.findIndex((i) => i.on),
  );

export function Seg({
  label,
  items,
  className = "ww-seg",
}: {
  label: string;
  items: readonly SegItem[];
  className?: string;
}) {
  const stop = landing(items);
  return (
    <div className={className} role="group" aria-label={label} onKeyDown={onRovingKey}>
      {items.map((it, i) => (
        <button
          key={it.id}
          type="button"
          data-roving=""
          tabIndex={i === stop ? 0 : -1}
          aria-pressed={it.on}
          aria-disabled={it.ariaDisabled ? true : undefined}
          aria-describedby={it.describedBy}
          {...(it.description ? { "aria-description": it.description } : {})}
          title={it.title}
          className={it.className}
          onClick={it.onClick}
        >
          {it.text}
        </button>
      ))}
    </div>
  );
}
