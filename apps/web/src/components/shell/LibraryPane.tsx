import type { TreeResponse } from "@frontier/schema";
import { X } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Async } from "../../useAsync.ts";
import { LEAVE, useLeave } from "../../motion.ts";
import { IconButton } from "../ui/IconButton.tsx";
import { isEmptyTree, LibraryBody, LibraryTools } from "./LibraryBody.tsx";
import {
  clampLibraryWidth,
  LIBRARY_WIDTH,
  readLibraryWidth,
  writeLibraryWidth,
} from "./libraryState.ts";
import "./DrawerLibrary.css";
import "./LibraryPane.css";

/**
 * Stage 28: the library as a pane beside the side bar on a desktop. Its top bar has the title, the
 * new entry and new folder buttons and a close button; the folders fill the rest and scroll
 * inside it. Docked, it pushes the page; floating (a narrow window), it lies over the page and
 * the shell closes it as an entry is picked. `focus` moves the focus into it as it opens.
 */
export function LibraryPane({
  tree,
  current,
  floating,
  focus,
  onFocusTaken,
  onClose,
  onRetry,
  onNewEntryIn,
  paneRef,
}: {
  tree: Async<TreeResponse>;
  current: string;
  floating: boolean;
  focus: boolean;
  /** The focus went in: the shell spends the ask, so nothing later takes the focus again. */
  onFocusTaken: () => void;
  /** Closes the pane: the × button. */
  onClose: () => void;
  onRetry: () => void;
  onNewEntryIn: (folder: string) => void;
  /** The shell reads the pane through it, to see whether the focus is inside. */
  paneRef: RefObject<HTMLElement | null>;
}) {
  const [asked, setAsked] = useState(0);
  const [width, setWidth] = useState(readLibraryWidth);

  // Opened by the author (a click or a key), the focus goes in: the tree takes it on the entry in
  // view; a library with no rows to take it (empty, or not read) gives it to its first button.
  const noRows = tree.state === "failed" || isEmptyTree(tree);
  useEffect(() => {
    if (!focus || !noRows) return;
    const frame = requestAnimationFrame(() => {
      paneRef.current?.querySelector<HTMLElement>(".library-body button")?.focus();
      onFocusTaken();
    });
    return () => cancelAnimationFrame(frame);
  }, [focus, noRows, paneRef, onFocusTaken]);

  // Only the pane that floats over the page slid in, so only that one slides out.
  const floats = useRef(floating);
  floats.current = floating;
  useLeave(paneRef, LEAVE.aside, () => floats.current);

  return (
    <section
      ref={paneRef}
      className={`library-pane${floating ? " is-floating" : ""}`}
      aria-label="Library"
      style={{ width }}
    >
      <div className="library-head">
        <h2 className="library-title">Library</h2>
        <LibraryTools
          tree={tree}
          onNewEntryIn={onNewEntryIn}
          onNewFolder={() => setAsked((n) => n + 1)}
          tipSide="bottom"
        />
        <IconButton label="Close Library" icon={X} tipSide="bottom" onClick={onClose} />
      </div>
      <LibraryBody
        tree={tree}
        current={current}
        active
        focusCurrent={focus}
        onFocusTaken={onFocusTaken}
        asked={asked}
        onRetry={onRetry}
        onNewEntryIn={onNewEntryIn}
        {...(floating ? { onOpenCurrent: onClose } : {})}
      />
      <LibrarySplitter pane={paneRef} width={width} onWidth={setWidth} />
    </section>
  );
}

/** The arrow keys move the splitter by this many pixels; with Shift, by four times as many. */
const STEP = 16;

/**
 * The pane's right edge, to drag it wider or narrower, like the side bars' splitters: a hairline
 * with a wider grip, reached with Tab and moved with the arrow keys (Home and End for the least and
 * the most). The width is kept on the device as the drag or the key ends. The pane may be drawn
 * narrower than asked where the page has no room (`LibraryPane.css`), so a drag starts from the
 * width it shows.
 */
function LibrarySplitter({
  pane,
  width,
  onWidth,
}: {
  pane: RefObject<HTMLElement | null>;
  width: number;
  onWidth: (px: number) => void;
}) {
  const drag = useRef<{ x: number; width: number; last: number } | null>(null);
  const [active, setActive] = useState(false);
  const shown = () => pane.current?.getBoundingClientRect().width ?? width;

  const end = () => {
    const at = drag.current;
    drag.current = null;
    setActive(false);
    document.body.classList.remove("is-resizing-library");
    // A click that did not move leaves the kept width as it was.
    if (at && at.last !== at.width) writeLibraryWidth(at.last);
  };
  useEffect(() => () => document.body.classList.remove("is-resizing-library"), []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = clampLibraryWidth(shown());
    drag.current = { x: e.clientX, width: from, last: from };
    setActive(true);
    document.body.classList.add("is-resizing-library");
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const at = drag.current;
    if (!at) return;
    at.last = clampLibraryWidth(at.width + e.clientX - at.x);
    onWidth(at.last);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? STEP * 4 : STEP;
    const from = clampLibraryWidth(shown());
    const to =
      e.key === "ArrowLeft"
        ? from - step
        : e.key === "ArrowRight"
          ? from + step
          : e.key === "Home"
            ? LIBRARY_WIDTH.min
            : e.key === "End"
              ? LIBRARY_WIDTH.max
              : null;
    if (to === null) return;
    e.preventDefault();
    const next = clampLibraryWidth(to);
    onWidth(next);
    writeLibraryWidth(next);
  };

  return (
    <div
      className="splitter library-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Library width"
      aria-valuenow={width}
      aria-valuemin={LIBRARY_WIDTH.min}
      aria-valuemax={LIBRARY_WIDTH.max}
      tabIndex={0}
      {...(active ? { "data-separator": "active" } : {})}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => {
        onWidth(LIBRARY_WIDTH.fallback);
        writeLibraryWidth(LIBRARY_WIDTH.fallback);
      }}
      onKeyDown={onKeyDown}
    />
  );
}
