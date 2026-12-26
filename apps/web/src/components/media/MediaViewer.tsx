/**
 * One file of the Media library, open (stage 73): the film, sound or picture on the left, and
 * beside it (under it on a phone) its tags, the playlists it is in, the entries that show it, and
 * what can be done with it.
 */
import { Download, ListMusic, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { entryUrl, imageUrl, type MediaItem, mediaUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { bytesInWords, KIND_WORDS, useMediaTags, usePlaylists } from "./mediaFiles.ts";
import { inClipMenu, ModelPlayer } from "./ModelStage.tsx";
import { usePlayer } from "./Player.tsx";
import { TagEditor } from "./TagEditor.tsx";
import { WebPageFrame } from "./WebPage.tsx";
import "./media.css";

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");

export function MediaViewer({
  item,
  canWrite,
  onClose,
  onRename,
  onDelete,
  onNewPlaylist,
  onStill,
}: {
  item: MediaItem;
  canWrite: boolean;
  onClose: () => void;
  onRename?: (item: MediaItem) => void;
  onDelete?: (item: MediaItem) => void;
  onNewPlaylist: (paths: string[]) => void;
  /** A 3D model's still picture was taken: the page can show it. */
  onStill?: () => void;
}) {
  const tags = useMediaTags();
  const lists = usePlaylists();
  const player = usePlayer();
  const close = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const playable = item.kind === "video" || item.kind === "audio";

  useEffect(() => {
    const opener = document.activeElement;
    close.current?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // The bar's file stops while this one is open, so two never play at once.
    if (playable && player.state.playing) player.toggle();
    return () => {
      document.body.style.overflow = previous;
      if (opener instanceof HTMLElement) opener.focus();
    };
    // Once, as it opens.
  }, []);

  const meta = [
    KIND_WORDS[item.kind][0],
    item.width && item.height ? `${item.width} × ${item.height}` : null,
    bytesInWords(item.bytes),
    folderOf(item.path),
    item.unpublished ? "Unpublished" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      className="media-viewer-scrim"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" &&
          !inClipMenu(e.target) &&
          !(e.target as HTMLElement).closest(".tag-editor")
        )
          onClose();
        // Tab stays inside.
        if (e.key === "Tab" && box.current) {
          const all = [
            ...box.current.querySelectorAll<HTMLElement>(
              "button, a[href], input, video, audio, iframe, [tabindex]:not([tabindex='-1'])",
            ),
          ].filter((el) => !el.hasAttribute("disabled"));
          const first = all[0];
          const last = all[all.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }
      }}
    >
      <div
        className="media-viewer"
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        ref={box}
      >
        <div className={`media-viewer-stage is-${item.kind}`}>
          {item.kind === "video" && (
            <video src={mediaUrl(item.path)} controls playsInline preload="metadata" autoPlay />
          )}
          {item.kind === "audio" && (
            <div className="media-viewer-sound">
              <ListMusic size={56} aria-hidden="true" />
              <audio src={mediaUrl(item.path)} controls preload="metadata" autoPlay />
            </div>
          )}
          {item.kind === "image" && <img src={imageUrl(item.path, 1280)} alt={item.name} />}
          {item.kind === "model" && (
            <ModelPlayer
              path={item.path}
              name={item.name}
              needsStill={!item.still}
              {...(onStill ? { onStill } : {})}
            />
          )}
          {item.kind === "web" && <WebPageFrame path={item.path} title={item.name} />}
          <IconButton
            ref={close}
            label="Close"
            icon={X}
            className="media-viewer-close"
            onClick={onClose}
          />
        </div>
        <div className="media-viewer-info">
          <h2>{item.name}</h2>
          <p className="muted media-viewer-meta">{meta}</p>

          <h3>Tags</h3>
          <TagEditor
            tags={tags.tagsOf(item.path)}
            all={tags.all}
            readOnly={!canWrite}
            onChange={(next) => void tags.set(item.path, next)}
          />

          <h3>Playlists</h3>
          {lists.lists.length === 0 && <p className="muted">No playlists yet.</p>}
          {lists.lists.map((p) => {
            const inIt = p.items.includes(item.path);
            return (
              <label key={p.id} className="media-check">
                <input
                  type="checkbox"
                  checked={inIt}
                  disabled={!canWrite}
                  onChange={() =>
                    void (inIt ? lists.takeOutPath(p.id, item.path) : lists.add(p.id, [item.path]))
                  }
                />{" "}
                {p.name}
              </label>
            );
          })}
          {canWrite && (
            <button
              type="button"
              className="pill-outline media-small"
              onClick={() => onNewPlaylist([item.path])}
            >
              <Plus size={13} aria-hidden="true" /> New playlist…
            </button>
          )}

          <h3>Used by</h3>
          {item.usedBy.length ? (
            <p className="media-used">
              {item.usedBy.map((e, i) => (
                <span key={e.path}>
                  {i > 0 && ", "}
                  <Link to={entryUrl(e.path)} onClick={onClose}>
                    {e.title}
                  </Link>
                </span>
              ))}
            </p>
          ) : (
            <p className="muted">
              No entry shows it yet. Show it in one with{" "}
              <code>![[{item.path.split("/").pop()}]]</code>.
            </p>
          )}

          <div className="media-viewer-actions">
            {playable && (
              <button
                type="button"
                className="pill-outline media-small"
                onClick={() => {
                  player.play([{ path: item.path, kind: item.kind, name: item.name }]);
                  onClose();
                }}
              >
                <Play size={13} aria-hidden="true" /> Play in the bar
              </button>
            )}
            {item.kind === "model" && (
              <a
                className="pill-outline media-small"
                href={mediaUrl(item.path)}
                download={item.name}
              >
                <Download size={13} aria-hidden="true" /> Download
              </a>
            )}
            {canWrite && onRename && !item.bundle && !item.pending && (
              <button
                type="button"
                className="pill-outline media-small"
                onClick={() => onRename(item)}
              >
                <Pencil size={13} aria-hidden="true" /> Rename…
              </button>
            )}
            {canWrite && onDelete && !item.pending && (
              <button
                type="button"
                className="pill-outline media-small is-danger"
                onClick={() => onDelete(item)}
              >
                <Trash2 size={13} aria-hidden="true" /> Delete…
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
