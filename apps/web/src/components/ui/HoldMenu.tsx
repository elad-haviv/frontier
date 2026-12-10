import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { type ReactElement, type ReactNode, useRef, useState } from "react";

/** How long a button is held down before its list opens. */
const HOLD_MS = 350;

/**
 * A button that does one thing when clicked, and lists more when held down, as drawing programs'
 * tool buttons do. A right-click or ArrowDown opens the list too; Enter and Space click. The
 * button is the child; give it no onClick of its own, as `onPress` is the click.
 */
export function HoldMenu({
  children,
  onPress,
  items,
  side = "right",
  align = "start",
}: {
  children: ReactElement;
  onPress: () => void;
  /** The list: MenuItem, MenuHeading, MenuSeparator, MenuSub. */
  items: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return (
    <Dropdown.Root open={open} onOpenChange={setOpen}>
      <Dropdown.Trigger
        asChild
        // The list opens on a hold, not a press: a press is a click, as before.
        onPointerDown={(e) => {
          e.preventDefault();
          if (e.button !== 0) return;
          held.current = false;
          stop();
          timer.current = window.setTimeout(() => {
            held.current = true;
            setOpen(true);
          }, HOLD_MS);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onClick={() => {
          if (!held.current) onPress();
          held.current = false;
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onPress();
          }
        }}
      >
        {children}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content
          className="ui-menu map-tool-list"
          side={side}
          align={align}
          sideOffset={8}
          collisionPadding={8}
        >
          {items}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
