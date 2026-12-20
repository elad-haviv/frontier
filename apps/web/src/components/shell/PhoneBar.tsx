import { Menu as MenuIcon, Search } from "lucide-react";
import { type Ref, useCallback } from "react";
import { ConnectionMark } from "../ConnectionMark.tsx";
import { Unsent } from "../Unsent.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { useCounts } from "./LeftBar.tsx";
import { useShellStore } from "./panels.tsx";
import { useProject } from "../projectContext.ts";
import { useConnection } from "../../sync/connection.ts";
import "./PhoneBar.css";

/**
 * The phone's one slim line: the menu button, the page's title, and its main action. Search
 * stays in reach, and only what needs the author now (no connection, unsent changes) joins the
 * line; everything else is in the drawer. What waits there, texts to compare included, shows as
 * a dot on the menu button (stage 76). A page may put a way back before its title.
 */
export function PhoneBar({
  title,
  open,
  onMenu,
  onSearch,
  menuRef,
}: {
  /** The page's usual name, when the page set none of its own. */
  title: string;
  open: boolean;
  onMenu: () => void;
  onSearch: () => void;
  menuRef: Ref<HTMLButtonElement>;
}) {
  const project = useProject();
  const store = useShellStore();
  const counts = useCounts();
  const { state } = useConnection();
  const shown = store.title;
  const slot = useCallback((el: HTMLSpanElement | null) => store.setActionSlot(el), [store]);
  const waiting = counts.waiting + counts.inbox + counts.compare > 0;
  // Texts to compare are said in the tooltip, and the button keeps its name.
  const compareNote =
    counts.compare > 0
      ? `${counts.compare} ${counts.compare === 1 ? "text" : "texts"} to compare`
      : undefined;
  return (
    <header className="phone-bar">
      <span className="phone-menu">
        <IconButton
          ref={menuRef}
          className="menu"
          label="Open the side bar"
          {...(compareNote ? { note: compareNote, "aria-description": compareNote } : {})}
          icon={MenuIcon}
          tipSide="bottom"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={onMenu}
        />
        {waiting && <span className="phone-dot" aria-hidden="true" />}
      </span>
      {shown?.lead}
      <span className="phone-title">
        <span className="phone-title-text">{shown ? shown.title : title}</span>
        {shown?.extra}
      </span>
      <span className="phone-marks">
        {state !== "online" && <ConnectionMark />}
        <Unsent />
      </span>
      <IconButton
        className="find"
        label={`Search ${project.name}`}
        icon={Search}
        shortcut="app.switcher"
        tipSide="bottom"
        onClick={onSearch}
      />
      <span className="phone-action" ref={slot} />
    </header>
  );
}
