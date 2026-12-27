import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useShortcut } from "../keys.ts";
import { animate, byKey, LEAVE, leave, MOTION } from "../motion.ts";
import { IconButton } from "./ui/IconButton.tsx";

interface Shot {
  /** The address the page shows (scaled). */
  src: string;
  /** The address of the original file. */
  full: string;
  alt: string;
  /** Its size in pixels, such as "1024 × 576", when the page knows it (`data-size`). */
  size?: string;
}

const Open = createContext<(src: string) => void>(() => undefined);

/** Opens the lightbox on the image with this address. */
export const useLightbox = () => useContext(Open);

const original = (src: string) => src.replace(/&w=\d+$/, "");

/** The change that puts a picture shown at `is` where, and as large as, it is at `was`. */
function placed(was: DOMRect, is: DOMRect): string {
  const scale = Math.max(was.width / is.width, was.height / is.height);
  const x = was.left + was.width / 2 - (is.left + is.width / 2);
  const y = was.top + was.height / 2 - (is.top + is.height / 2);
  return `translate(${x}px, ${y}px) scale(${scale})`;
}

const onScreen = (r: DOMRect) =>
  r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;

/** The picture grows from its place on the page. */
function flyIn(img: HTMLImageElement, home: HTMLImageElement): void {
  const was = home.getBoundingClientRect();
  const is = img.getBoundingClientRect();
  if (byKey() || is.width === 0 || !onScreen(was)) return;
  animate(img, [{ transform: placed(was, is) }, { transform: "none" }], MOTION.slow);
}

/** The picture goes back to its place, over the lightbox as that fades. */
function flyHome(
  img: HTMLImageElement,
  from: DOMRect,
  home: HTMLImageElement,
  fading: HTMLElement,
): void {
  const to = home.getBoundingClientRect();
  if (byKey() || from.width === 0 || !home.isConnected || !onScreen(to)) return;
  const inside = fading.querySelector<HTMLElement>(".lightbox-stage img");
  if (inside) inside.style.visibility = "hidden";
  const ghost = img.cloneNode() as HTMLImageElement;
  ghost.className = "lightbox-ghost";
  ghost.alt = "";
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
  });
  document.body.append(ghost);
  const back = animate(
    ghost,
    [{ transform: "none" }, { transform: placed(to, from) }],
    MOTION.base,
  );
  if (!back) return ghost.remove();
  back.onfinish = back.oncancel = () => ghost.remove();
}

/**
 * Shows an entry's images large, over the page. The images are the ones inside `scope` at the
 * moment one is opened, in reading order.
 */
export function LightboxProvider({ scope, children }: { scope: string; children: ReactNode }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [at, setAt] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** The picture on the page that was opened, and which of the pictures it is. */
  const home = useRef<HTMLImageElement | null>(null);
  const openedAt = useRef<number | null>(null);
  const arrived = useRef(false);
  const shownAt = useRef(at);
  shownAt.current = at;
  const big = useRef(zoomed);
  big.current = zoomed;
  const opener = useRef<Element | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const open = useCallback(
    (src: string) => {
      const images = [...document.querySelectorAll<HTMLImageElement>(`${scope} img`)].filter(
        (img) => img.naturalWidth > 0,
      );
      const found = images.map((img) => ({
        src: img.currentSrc || img.src,
        full: original(img.currentSrc || img.src),
        alt: img.alt,
        ...(img.dataset.size ? { size: img.dataset.size } : {}),
      }));
      const index = found.findIndex((s) => s.src.endsWith(src) || s.src === src);
      if (found.length === 0 || index === -1) return;
      opener.current = document.activeElement;
      home.current = images[index]!;
      openedAt.current = index;
      arrived.current = false;
      setShots(found);
      setZoomed(false);
      setAt(index);
    },
    [scope],
  );

  // Opened, the picture comes from its place on the page.
  useLayoutEffect(() => {
    if (at === null || at !== openedAt.current || arrived.current) return;
    arrived.current = true;
    const img = box.current?.querySelector<HTMLImageElement>(".lightbox-stage img");
    const from = home.current;
    if (!img || !from) return;
    // Until the picture is there it has no size to grow to.
    if (img.getBoundingClientRect().width > 0) return flyIn(img, from);
    const loaded = () => flyIn(img, from);
    img.addEventListener("load", loaded, { once: true });
    return () => img.removeEventListener("load", loaded);
  }, [at]);

  const close = useCallback(() => {
    const el = box.current;
    const img = el?.querySelector<HTMLImageElement>(".lightbox-stage img");
    const from = img?.getBoundingClientRect();
    const copy = el && leave(el, LEAVE.fade);
    // It goes back to its place, unless another picture was stepped to or it is shown full size.
    if (img && from && copy && home.current && shownAt.current === openedAt.current && !big.current)
      flyHome(img, from, home.current, copy);
    setAt(null);
    if (opener.current instanceof HTMLElement) opener.current.focus();
  }, []);

  const step = useCallback(
    (by: number) => {
      setZoomed(false);
      setAt((i) => (i === null ? i : (i + by + shots.length) % shots.length));
    },
    [shots.length],
  );

  const showing = at !== null;
  useShortcut("lightbox.close", close, showing);
  useShortcut("lightbox.next", () => step(1), showing);
  useShortcut("lightbox.previous", () => step(-1), showing);

  useEffect(() => {
    if (!showing) return;
    // The page behind must not scroll while the image is open.
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [showing]);

  const shot = at === null ? null : shots[at];
  const many = shots.length > 1;

  return (
    <Open.Provider value={open}>
      {children}
      {shot && (
        <div
          ref={box}
          className={`lightbox${zoomed ? " is-zoomed" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label={shot.alt ? `Image: ${shot.alt}` : "Image"}
          onClick={(e) => {
            if (e.target === e.currentTarget) close();
          }}
          onTouchStart={(e) => {
            const t = e.touches[0];
            touch.current = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchEnd={(e) => {
            const start = touch.current;
            const t = e.changedTouches[0];
            touch.current = null;
            if (!start || !t || zoomed) return;
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;
            // A sideways swipe moves between images; a swipe down closes.
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && many)
              step(dx < 0 ? 1 : -1);
            else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) close();
          }}
        >
          <div className="lightbox-bar">
            <span className="lightbox-caption">
              {shot.alt}
              {shot.size && <span className="lightbox-count"> · {shot.size}</span>}
              {many && (
                <span className="lightbox-count">
                  {" "}
                  {at! + 1} / {shots.length}
                </span>
              )}
            </span>
            <a href={shot.full} target="_blank" rel="noopener noreferrer" className="lightbox-link">
              Original
            </a>
            <IconButton
              ref={closeButton}
              className="lightbox-button"
              label="Close"
              icon={X}
              shortcut="lightbox.close"
              tipSide="bottom"
              onClick={close}
            />
          </div>

          <div
            className="lightbox-stage"
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <img
              key={shot.src}
              src={zoomed ? shot.full : shot.src}
              alt={shot.alt}
              onClick={() => setZoomed(!zoomed)}
              title={zoomed ? "Tap to fit the screen" : "Tap to see it full size"}
            />
          </div>

          {many && !zoomed && (
            <>
              <IconButton
                className="lightbox-button lightbox-prev"
                label="Previous image"
                icon={ChevronLeft}
                size="lg"
                shortcut="lightbox.previous"
                onClick={() => step(-1)}
              />
              <IconButton
                className="lightbox-button lightbox-next"
                label="Next image"
                icon={ChevronRight}
                size="lg"
                shortcut="lightbox.next"
                onClick={() => step(1)}
              />
            </>
          )}
        </div>
      )}
    </Open.Provider>
  );
}
