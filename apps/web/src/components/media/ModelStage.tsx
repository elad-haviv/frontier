/**
 * A 3D model of the Media library (stage 78). `ModelPlayer` is the viewer's: turn, zoom, and a bar
 * with the model's own animations. `ModelInEntry` is only the model, standing on the page: it is
 * turned with the mouse or a finger and has no controls. three.js comes with `modelScene.ts`,
 * loaded when the first model is shown.
 */
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {
  Box,
  Check,
  ChevronUp,
  Focus,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCw,
  X,
} from "lucide-react";
import { type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";
import { api, mediaUrl, stillUrl } from "../../api.ts";
import { useCanWrite } from "../projectContext.ts";
import { IconButton } from "../ui/IconButton.tsx";
import type { ModelScene } from "./modelScene.ts";
import "./media.css";
import "./ModelStage.css";

/** This many animations get a button each; more go in a menu. */
const MOST_BUTTONS = 4;
/** An entry's model is made ready this far before it scrolls into view. */
const AHEAD = "400px";

const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

class Unreadable extends Error {}

/** The model's bytes, telling the share that has arrived when the size is known. */
async function fetchModel(
  path: string,
  signal: AbortSignal,
  onShare?: (share: number) => void,
): Promise<ArrayBuffer> {
  const res = await fetch(mediaUrl(path), { credentials: "same-origin", signal });
  if (!res.ok) throw new Unreadable("The model could not be loaded.");
  const total = Number(res.headers.get("content-length"));
  if (!res.body || !total || !onShare) return res.arrayBuffer();
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let had = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    had += value.length;
    onShare(Math.min(1, had / total));
  }
  const whole = new Uint8Array(had);
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole.buffer;
}

function hasWebGl(): boolean {
  try {
    const context = document.createElement("canvas").getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
}

type Stage =
  | { state: "loading"; share: number | null }
  | { state: "ready"; scene: ModelScene }
  | { state: "failed"; reason: string };

/** Loads and shows the model at `path` in `box` while `wanted`, and gives everything back after. */
function useModel(
  box: RefObject<HTMLElement | null>,
  path: string,
  { wanted, turnOnly, keepStill }: { wanted: boolean; turnOnly: boolean; keepStill: boolean },
  onStill?: () => void,
): Stage {
  const [stage, setStage] = useState<Stage>({ state: "loading", share: null });
  const told = useRef(onStill);
  told.current = onStill;
  const keep = useRef(keepStill);
  keep.current = keepStill;
  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    let scene: ModelScene | null = null;
    setStage({ state: "loading", share: null });
    const open = async () => {
      if (!hasWebGl()) throw new Unreadable("This browser cannot show 3D here.");
      const [bytes, { openModel }] = await Promise.all([
        fetchModel(path, stop.signal, (share) => setStage({ state: "loading", share })),
        import("./modelScene.ts"),
      ]);
      if (stop.signal.aborted || !box.current) return;
      const opened = await openModel(box.current, bytes, {
        turnOnly,
        playing: !prefersStill(),
        onDraw: () => {
          if (!keep.current) return;
          void opened
            .still()
            .then((picture) => (picture ? api.keepStill(path, picture) : null))
            .then((kept) => kept && told.current?.())
            // The tile keeps its cube; the next time the model is opened tries again.
            .catch(() => undefined);
        },
      });
      if (stop.signal.aborted) return opened.close();
      scene = opened;
      setStage({ state: "ready", scene });
    };
    open().catch((err: unknown) => {
      if (stop.signal.aborted) return;
      setStage({
        state: "failed",
        reason: err instanceof Unreadable ? err.message : "The model could not be opened.",
      });
    });
    return () => {
      stop.abort();
      scene?.close();
    };
  }, [box, path, wanted, turnOnly]);
  return stage;
}

/**
 * Takes a still picture of a model just added, off the page, and gives it to the server. Answers
 * whether it did: a browser without 3D leaves the tile its cube.
 */
export async function takeStill(file: File, path: string): Promise<boolean> {
  if (!hasWebGl()) return false;
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-200px;top:0;width:64px;height:64px;visibility:hidden";
  document.body.append(box);
  let scene: ModelScene | null = null;
  try {
    const { openModel } = await import("./modelScene.ts");
    scene = await openModel(box, await file.arrayBuffer(), { turnOnly: true, playing: false });
    const picture = await scene.still();
    if (!picture) return false;
    await api.keepStill(path, picture);
    return true;
  } catch {
    return false;
  } finally {
    scene?.close();
    box.remove();
  }
}

/** Whether a key was pressed in the open menu of animations, whose Escape closes only the menu. */
export const inClipMenu = (target: EventTarget) =>
  target instanceof Element && target.closest(".model-clips") !== null;

/** Turning and zooming from the keyboard. Answers whether the key was one of these. */
function moveByKey(scene: ModelScene, key: string, zooms: boolean): boolean {
  const step = Math.PI / 12;
  if (key === "ArrowLeft") scene.nudge(-step, 0);
  else if (key === "ArrowRight") scene.nudge(step, 0);
  else if (key === "ArrowUp") scene.nudge(0, -step);
  else if (key === "ArrowDown") scene.nudge(0, step);
  else if (zooms && (key === "+" || key === "=")) scene.nudge(0, 0, 0.85);
  else if (zooms && key === "-") scene.nudge(0, 0, 1 / 0.85);
  else if (zooms && key === "0") scene.home();
  else return false;
  return true;
}

export function ModelPlayer({
  path,
  name,
  needsStill = false,
  onStill,
}: {
  path: string;
  name: string;
  /** The server has no still picture of it yet: one is taken, if the person may write. */
  needsStill?: boolean;
  onStill?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const canWrite = useCanWrite();
  const stage = useModel(
    canvas,
    path,
    { wanted: true, turnOnly: false, keepStill: needsStill && canWrite },
    onStill,
  );
  const scene = stage.state === "ready" ? stage.scene : null;
  const [clip, setClip] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersStill());
  const [turning, setTurning] = useState(false);
  const [full, setFull] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    setClip(0);
    setPlaying(!prefersStill());
    setTurning(false);
  }, [path]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    const changed = () => setFull(document.fullscreenElement === el);
    document.addEventListener("fullscreenchange", changed);
    return () => {
      watch.disconnect();
      document.removeEventListener("fullscreenchange", changed);
    };
  }, []);

  const play = (value: boolean) => {
    scene?.play(value);
    setPlaying(value);
  };
  const pick = (at: number) => {
    // Playing first, so the new animation blends in.
    play(true);
    scene?.pick(at);
    setClip(at);
  };
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (full) setFull(false);
    else {
      // An iPhone gives the whole screen to films only: there the player fills the app.
      const asked = box.current?.requestFullscreen?.();
      if (asked) asked.catch(() => setFull(true));
      else setFull(true);
    }
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape" && full && !inClipMenu(e.target)) {
      e.stopPropagation();
      if (!document.fullscreenElement) setFull(false);
      return;
    }
    if (!scene || e.target !== canvas.current) return;
    if (e.key === " " && scene.clips.length) play(!playing);
    else if (!moveByKey(scene, e.key, true)) return;
    e.preventDefault();
  };

  const clips = scene?.clips ?? [];
  // About what the buttons take: 8 px a letter and their padding, beside the four round ones.
  const asButtons =
    clips.length <= MOST_BUTTONS &&
    clips.reduce((sum, c) => sum + c.length * 8 + 28, 0) + 190 <= width;
  return (
    <div className={`model-player${full ? " is-full" : ""}`} ref={box} onKeyDown={keys}>
      <div
        className="model-canvas"
        ref={canvas}
        tabIndex={0}
        role="img"
        aria-label={`${name}, a 3D model. Drag or use the arrow keys to turn it, + and - to zoom.`}
      />
      {stage.state === "loading" && (
        <p className="model-note" role="status">
          Loading the model…{stage.share !== null && ` ${Math.round(stage.share * 100)}%`}
        </p>
      )}
      {stage.state === "failed" && (
        <p className="model-note" role="alert">
          {stage.reason}
        </p>
      )}
      {scene && (
        <div className="model-bar" role="toolbar" aria-label="3D model">
          {clips.length > 0 && (
            <IconButton
              label={playing ? "Pause" : "Play"}
              icon={playing ? Pause : Play}
              onClick={() => play(!playing)}
            />
          )}
          {asButtons
            ? clips.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  className="model-clip"
                  aria-pressed={i === clip}
                  onClick={() => pick(i)}
                >
                  {c}
                </button>
              ))
            : clips.length > 0 && (
                <ClipMenu clips={clips} clip={clip} onPick={pick} inside={box.current} />
              )}
          {clips.length > 0 && <span className="model-bar-rule" aria-hidden="true" />}
          <IconButton
            label="Turn slowly"
            icon={RotateCw}
            aria-pressed={turning}
            onClick={() => {
              scene.turn(!turning);
              setTurning(!turning);
            }}
          />
          <IconButton label="Reset the view" icon={Focus} onClick={scene.home} />
          <IconButton
            label={full ? "Leave full screen" : "Full screen"}
            icon={full ? Minimize : Maximize}
            onClick={toggleFull}
          />
        </div>
      )}
    </div>
  );
}

/** The animations as a menu that opens upward, inside the player so full screen shows it too. */
function ClipMenu({
  clips,
  clip,
  onPick,
  inside,
}: {
  clips: string[];
  clip: number;
  onPick: (at: number) => void;
  inside: HTMLElement | null;
}) {
  return (
    <Dropdown.Root modal={false}>
      <Dropdown.Trigger asChild>
        <button type="button" className="model-clip" aria-label={`Animation: ${clips[clip]}`}>
          <span>{clips[clip]}</span> <ChevronUp size={14} aria-hidden="true" />
        </button>
      </Dropdown.Trigger>
      <Dropdown.Portal container={inside}>
        <Dropdown.Content
          className="model-clips"
          side="top"
          align="start"
          sideOffset={8}
          collisionBoundary={inside}
          collisionPadding={8}
        >
          <Dropdown.RadioGroup value={String(clip)} onValueChange={(v) => onPick(Number(v))}>
            {clips.map((c, i) => (
              <Dropdown.RadioItem key={i} value={String(i)} className="model-clips-item">
                <span>{c}</span>
                <Dropdown.ItemIndicator>
                  <Check size={14} aria-hidden="true" />
                </Dropdown.ItemIndicator>
              </Dropdown.RadioItem>
            ))}
          </Dropdown.RadioGroup>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

/**
 * A model in an entry: nothing but the model, on the page. Its still picture stands in until the
 * model is ready, which happens as the reader scrolls near; far from view it is put away again.
 */
export function ModelInEntry({
  path,
  name,
  width,
}: {
  path: string;
  name: string;
  width: number | null;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const canWrite = useCanWrite();
  const [near, setNear] = useState(false);
  const [still, setStill] = useState<"asked" | "shown" | "none">("asked");
  const stage = useModel(box, path, {
    wanted: near,
    turnOnly: true,
    keepStill: still === "none" && canWrite,
  });
  const scene = near && stage.state === "ready" ? stage.scene : null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new IntersectionObserver((seen) => setNear(seen.some((s) => s.isIntersecting)), {
      rootMargin: AHEAD,
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Near but not seen: ready, and not drawn.
  useEffect(() => {
    const el = box.current;
    if (!el || !scene) return;
    const watch = new IntersectionObserver((seen) =>
      scene.sleep(!seen.some((s) => s.isIntersecting)),
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, [scene]);

  const failed = near && stage.state === "failed" ? stage.reason : null;
  return (
    <span
      className={`model-in-entry${still === "shown" ? " has-still" : ""}${scene ? " is-ready" : ""}`}
      style={width ? { maxWidth: `${width}px` } : undefined}
      ref={box}
      tabIndex={0}
      role="img"
      aria-label={`${name}, a 3D model. Drag or use the arrow keys to turn it.`}
      onKeyDown={(e) => {
        if (scene && moveByKey(scene, e.key, false)) e.preventDefault();
      }}
    >
      {still !== "none" && (
        <img
          src={stillUrl(path)}
          alt=""
          draggable={false}
          onLoad={() => setStill("shown")}
          onError={() => setStill("none")}
        />
      )}
      {still === "none" && !scene && !failed && <Box size={40} aria-hidden="true" />}
      {failed && still !== "shown" && (
        <span className="muted">
          {name}: {failed}
        </span>
      )}
    </span>
  );
}

/** A model over the whole page, as a link to one in an entry opens it. */
export function ModelView({
  path,
  name,
  onClose,
}: {
  path: string;
  name: string;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const leave = useRef(onClose);
  leave.current = onClose;
  useEffect(() => {
    const opener = document.activeElement;
    close.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  return (
    <div
      className="web-page-view"
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !inClipMenu(e.target)) leave.current();
      }}
    >
      <div className="web-page-bar">
        <b>{name}</b>
        <IconButton ref={close} label="Close" icon={X} onClick={onClose} />
      </div>
      <ModelPlayer path={path} name={name} />
    </div>
  );
}
