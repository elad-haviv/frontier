/**
 * The player (stage 73, decision 4): one bar at the foot of the page that keeps playing while the
 * person moves around Frontier, so a soundtrack can run while they read. It plays a queue (a
 * playlist, or one file): films and sounds one after another; a picture or an interactive page in
 * the queue waits for Next. The phone's lock screen shows what plays (Media Session).
 */
import { Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { imageUrl, type MediaKind, mediaUrl, stillUrl } from "../../api.ts";
import { IconButton } from "../ui/IconButton.tsx";
import { lengthInWords } from "./mediaFiles.ts";
import "./Player.css";

export interface QueueItem {
  path: string;
  kind: MediaKind;
  name: string;
}

interface PlayerState {
  queue: QueueItem[];
  at: number;
  playing: boolean;
  /** The playlist the queue came from, if any. */
  list: { id: string; name: string } | null;
}

interface PlayerApi {
  state: PlayerState;
  /** The item playing or waiting now, or null when the bar is closed. */
  current: QueueItem | null;
  play: (queue: QueueItem[], at?: number, list?: { id: string; name: string } | null) => void;
  toggle: () => void;
  next: () => void;
  previous: () => void;
  stop: () => void;
}

const Ctx = createContext<PlayerApi | null>(null);

const EMPTY: PlayerState = { queue: [], at: 0, playing: false, list: null };
const playable = (item: QueueItem | undefined) =>
  item !== undefined && (item.kind === "audio" || item.kind === "video");

/** The player, from anywhere under the shell; a stand-in that does nothing outside it. */
export function usePlayer(): PlayerApi {
  return (
    useContext(Ctx) ?? {
      state: EMPTY,
      current: null,
      play: () => undefined,
      toggle: () => undefined,
      next: () => undefined,
      previous: () => undefined,
      stop: () => undefined,
    }
  );
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PlayerState>(EMPTY);
  const current = state.queue[state.at] ?? null;

  const play = useCallback(
    (queue: QueueItem[], at = 0, list: { id: string; name: string } | null = null) => {
      if (!queue.length) return;
      setState({ queue, at, playing: playable(queue[at]), list });
    },
    [],
  );
  const step = useCallback(
    (by: number) =>
      setState((s) => {
        if (!s.queue.length) return s;
        const at = (s.at + by + s.queue.length) % s.queue.length;
        return { ...s, at, playing: playable(s.queue[at]) };
      }),
    [],
  );
  const api = useMemo<PlayerApi>(
    () => ({
      state,
      current,
      play,
      toggle: () => setState((s) => (playable(s.queue[s.at]) ? { ...s, playing: !s.playing } : s)),
      next: () => step(1),
      previous: () => step(-1),
      stop: () => setState(EMPTY),
    }),
    [state, current, play, step],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

/** The bar itself: drawn under the page, only while something is in the queue. */
export function PlayerBar() {
  const player = usePlayer();
  const { state, current } = player;
  const media = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const isMedia = playable(current ?? undefined);
  const src = current && isMedia ? mediaUrl(current.path) : null;

  // The element follows the state: play, pause, a new file.
  useEffect(() => {
    const el = media.current;
    if (!el || !src) return;
    if (state.playing) {
      el.play().catch(() => {
        // A browser that wants a tap first: show the play button, nothing more.
      });
    } else el.pause();
  }, [state.playing, src]);

  useEffect(() => {
    setTime(0);
    setLength(null);
    setProblem(null);
  }, [src, current?.path]);

  // The phone's lock screen and the keyboard's media keys.
  useEffect(() => {
    if (!("mediaSession" in navigator) || !current) return;
    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({
      title: current.name,
      ...(state.list ? { album: state.list.name } : {}),
      artist: "Frontier",
    });
    const actions: [MediaSessionAction, () => void][] = [
      ["play", () => (state.playing ? undefined : player.toggle())],
      ["pause", () => (state.playing ? player.toggle() : undefined)],
      ["nexttrack", player.next],
      ["previoustrack", player.previous],
    ];
    for (const [a, run] of actions) {
      try {
        ms.setActionHandler(a, run);
      } catch {
        /* not offered by this browser */
      }
    }
    return () => {
      for (const [a] of actions) {
        try {
          ms.setActionHandler(a, null);
        } catch {
          /* as above */
        }
      }
    };
  }, [current, state.playing, state.list, player]);

  if (!current) return null;

  const seek = (by: number) => {
    const el = media.current;
    if (el) el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + by));
  };
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("button") && (e.key === " " || e.key === "Enter")) return;
    if (e.key === " ") {
      e.preventDefault();
      player.toggle();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seek(-5);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seek(5);
    } else if (e.shiftKey && e.key.toLowerCase() === "n") player.next();
    else if (e.shiftKey && e.key.toLowerCase() === "p") player.previous();
    else if (e.key.toLowerCase() === "m" && media.current)
      media.current.muted = !media.current.muted;
  };

  const many = state.queue.length > 1;
  const share = length ? Math.min(1, time / length) : 0;
  return (
    <div className="player-bar" role="region" aria-label="Player" onKeyDown={keys}>
      <div className="player-progress" aria-hidden="true">
        <i style={{ width: `${share * 100}%` }} />
      </div>
      <div className={`player-thumb player-thumb-${current.kind}`}>
        {isMedia ? (
          <video
            ref={media}
            key={src}
            src={src ?? undefined}
            playsInline
            preload="auto"
            aria-label={current.name}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
            onEnded={() => {
              const nextOne = state.queue[state.at + 1];
              if (nextOne) player.next();
              else player.toggle();
            }}
            onError={() => setProblem("This file could not be played here.")}
          />
        ) : current.kind === "image" ? (
          <img src={imageUrl(current.path, 320)} alt="" />
        ) : current.kind === "model" ? (
          <img src={stillUrl(current.path)} alt="" />
        ) : (
          <span className="player-web-mark" aria-hidden="true">
            &lt;/&gt;
          </span>
        )}
      </div>
      <div className="player-text">
        <b title={current.name}>{current.name}</b>
        <span className="muted">
          {problem ??
            [
              state.list ? `♫ ${state.list.name}` : null,
              many ? `${state.at + 1} of ${state.queue.length}` : null,
              !isMedia ? "Waits for Next" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
        </span>
      </div>
      {isMedia && (
        <span className="player-time muted">
          {lengthInWords(time)} / {length ? lengthInWords(length) : "…"}
        </span>
      )}
      <div className="player-buttons">
        {many && (
          <IconButton
            label="Previous"
            icon={SkipBack}
            onClick={player.previous}
            className="plain"
          />
        )}
        {isMedia && (
          <IconButton
            label={state.playing ? "Pause" : "Play"}
            icon={state.playing ? Pause : Play}
            onClick={player.toggle}
            className="player-play"
          />
        )}
        {many && (
          <IconButton label="Next" icon={SkipForward} onClick={player.next} className="plain" />
        )}
        <IconButton label="Close the player" icon={X} onClick={player.stop} className="plain" />
      </div>
    </div>
  );
}
