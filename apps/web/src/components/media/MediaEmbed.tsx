/**
 * A film, a sound, a 3D model, an interactive page or a playlist of the Media library in an entry (stage 73):
 * `![[Ships leaving.mp4]]`, `![[Tide song.mp3]]`, `![[Tide clock.html]]`, `![[Playlist: Sea
 * shanties]]`. A plain link to one (`[[Tide song.mp3]]`) plays it in the bar or opens the page.
 */
import { ListMusic, Maximize2, Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import { mediaUrl } from "../../api.ts";
import { kindOfPath, KIND_WORDS, usePlaylists } from "./mediaFiles.ts";
import { ModelInEntry, ModelView } from "./ModelStage.tsx";
import { type QueueItem, usePlayer } from "./Player.tsx";
import { WebPageFrame, WebPageView } from "./WebPage.tsx";
import "./media.css";
import "./MediaEmbed.css";

const nameOf = (path: string) => path.split("/").pop() ?? path;
/** A bundle's page is called by its folder's name, without ".html". */
const shownName = (path: string) =>
  /\.site\/[^/]+\.html?$/i.test(path) ? nameOf(path).replace(/\.html?$/i, "") : nameOf(path);

const asQueued = (path: string): QueueItem | null => {
  const kind = kindOfPath(path);
  return kind ? { path, kind, name: shownName(path) } : null;
};

export function MediaEmbed({
  target,
  inline,
  width,
  children,
}: {
  /** The file's path, or `playlist:<name>`. */
  target: string;
  /** A link in the text, not a thing shown in the page. */
  inline: boolean;
  width: number | null;
  children: ReactNode;
}) {
  if (target.startsWith("playlist:"))
    return <PlaylistEmbed name={target.slice("playlist:".length)} />;
  const kind = kindOfPath(target);
  if (inline) return <MediaLink path={target}>{children}</MediaLink>;
  const style = width ? { maxWidth: `${width}px` } : undefined;
  if (kind === "video") {
    return (
      <span className="media-embed media-embed-video" style={style}>
        <video src={mediaUrl(target)} controls playsInline preload="metadata" />
      </span>
    );
  }
  if (kind === "audio") return <SoundEmbed path={target} />;
  if (kind === "model") {
    return <ModelInEntry key={target} path={target} name={shownName(target)} width={width} />;
  }
  if (kind === "web") return <PageEmbed path={target} width={width} />;
  return <span className="link link-unresolved">{children}</span>;
}

function MediaLink({ path, children }: { path: string; children: ReactNode }) {
  const player = usePlayer();
  const [open, setOpen] = useState(false);
  const item = asQueued(path);
  if (!item) return <span className="link link-unresolved">{children}</span>;
  const opens = item.kind === "web" || item.kind === "model";
  const Full = item.kind === "model" ? ModelView : WebPageView;
  return (
    <>
      <button
        type="button"
        className="link link-resolved link-media"
        title={
          item.kind === "web" ? "Open the page" : opens ? "Open the 3D model" : "Play it in the bar"
        }
        onClick={() => (opens ? setOpen(true) : player.play([item]))}
      >
        {children}
      </button>
      {open && <Full path={path} name={item.name} onClose={() => setOpen(false)} />}
    </>
  );
}

function SoundEmbed({ path }: { path: string }) {
  const player = usePlayer();
  const item = asQueued(path)!;
  return (
    <span className="media-embed media-embed-audio">
      <span className="media-embed-head">
        <ListMusic size={16} aria-hidden="true" />
        <b>{item.name}</b>
        <button
          type="button"
          className="pill-outline media-small"
          onClick={() => player.play([item])}
        >
          <Play size={13} aria-hidden="true" /> Play in the bar
        </button>
      </span>
      <audio src={mediaUrl(path)} controls preload="metadata" />
    </span>
  );
}

function PageEmbed({ path, width }: { path: string; width: number | null }) {
  const [open, setOpen] = useState(false);
  const name = shownName(path);
  return (
    <span
      className="media-embed media-embed-web"
      style={width ? { maxWidth: `${width}px` } : undefined}
    >
      <span className="media-embed-head">
        <span className="media-embed-code" aria-hidden="true">
          &lt;/&gt;
        </span>
        <b>{name}</b>
        <button type="button" className="pill-outline media-small" onClick={() => setOpen(true)}>
          <Maximize2 size={13} aria-hidden="true" /> Open full
        </button>
      </span>
      <WebPageFrame path={path} title={name} />
      {open && <WebPageView path={path} name={name} onClose={() => setOpen(false)} />}
    </span>
  );
}

function PlaylistEmbed({ name }: { name: string }) {
  const lists = usePlaylists();
  const player = usePlayer();
  const list = lists.lists.find((l) => l.name.toLowerCase() === name.trim().toLowerCase());
  if (!lists.ready) return <span className="media-embed media-embed-list muted">♫ {name}</span>;
  if (!list) {
    return (
      <span className="media-embed media-embed-list">
        <span className="muted">There is no playlist called “{name}”.</span>
      </span>
    );
  }
  const queue = list.items.map(asQueued).filter((q): q is QueueItem => q !== null);
  const play = (at: number) => player.play(queue, at, { id: list.id, name: list.name });
  return (
    <span className="media-embed media-embed-list">
      <span className="media-embed-head">
        <ListMusic size={16} aria-hidden="true" />
        <b>{list.name}</b>
        <button
          type="button"
          className="pill-outline media-small"
          disabled={!queue.length}
          onClick={() => play(0)}
        >
          <Play size={13} aria-hidden="true" /> Play all
        </button>
      </span>
      <span className="media-embed-rows">
        {queue.map((q, i) => (
          <button key={`${i}:${q.path}`} type="button" onClick={() => play(i)}>
            <span className="muted">{i + 1}</span> {q.name}
            <span className="muted">{KIND_WORDS[q.kind][0]}</span>
          </button>
        ))}
        {queue.length === 0 && <span className="muted">This playlist is empty.</span>}
      </span>
    </span>
  );
}
