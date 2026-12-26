/**
 * The Media library (stage 73, was the Gallery): every picture, film, sound and interactive page
 * of the library. Kinds in tabs; on the left (a sheet on a phone) the playlists, the tags and the
 * folders; a grid of tiles, or a playlist's ordered list. Writers add files (Add ▾, a drop
 * anywhere, a paste), tag them, keep playlists, rename and delete. A film or a sound opens in a
 * viewer or plays in the bar at the foot of the page, which keeps playing as the person moves on.
 *
 * Stage 79: Select ticks many files, kept while the tab, the search or a filter changes, to tag
 * them, put them in playlists, play them, copy their links or delete them together. In a playlist
 * it takes them out of that playlist instead.
 */
import * as Popover from "@radix-ui/react-popover";
import {
  ChevronDown,
  Box,
  Check,
  ClipboardPaste,
  Globe,
  GripVertical,
  Info,
  ListChecks,
  ListMusic,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  api,
  ApiFailure,
  entryUrl,
  imageUrl,
  type MediaItem,
  type MediaKind,
  mediaUrl,
  stillUrl,
  uploadMedia,
} from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { LightboxProvider, useLightbox } from "../components/Lightbox.tsx";
import { MediaViewer } from "../components/media/MediaViewer.tsx";
import {
  bytesInWords,
  KIND_WORDS,
  lengthInWords,
  useMediaTags,
  usePlaylists,
} from "../components/media/mediaFiles.ts";
import { canDelete, deleteQuestion, filesInWords } from "../components/media/mediaSelect.ts";
import { takeStill } from "../components/media/ModelStage.tsx";
import { type QueueItem, usePlayer } from "../components/media/Player.tsx";
import { SelectionBar } from "../components/media/SelectionBar.tsx";
import { SelectionPanel } from "../components/media/SelectionPanel.tsx";
import { WebPageView } from "../components/media/WebPage.tsx";
import { useCanWrite } from "../components/projectContext.ts";
import { usePhone } from "../components/Shell.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Loading } from "../components/ui/Loading.tsx";
import { Menu, MenuItem, MenuSeparator } from "../components/ui/Menu.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { useLongPress } from "../components/ui/useLongPress.ts";
import { useScope, useShortcut } from "../keys.ts";
import { clickSelect } from "../map/mapsList.ts";
import { Link } from "../nav.tsx";
import { projectWork } from "../projectWork.ts";
import { useNeedsConnection } from "../sync/connection.ts";
import { failureOf, useAsync } from "../useAsync.ts";
import "../components/images/LibraryView.css";
import "./Gallery.css";
import "../components/media/media.css";

type Kind = "all" | MediaKind;
type Show = "all" | "used" | "unused" | "icons";
type Pane =
  | { type: "all" }
  | { type: "playlist"; id: string }
  | { type: "tag"; tag: string }
  | { type: "folder"; folder: string };

const KINDS: Kind[] = ["all", "image", "video", "audio", "model", "web"];
const SHOW_WORDS: Record<Show, string> = {
  all: "Everything",
  used: "In entries",
  unused: "Not used",
  icons: "Icons",
};
const nameOf = (path: string) => path.split("/").pop() ?? path;
const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");
const stemOf = (name: string) => name.replace(/\.[^.]+$/, "");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MOST_LINKS = 3;
const ACCEPT =
  "image/*,video/*,audio/*,.html,.htm,.zip,.mp4,.webm,.mov,.m4v,.mp3,.m4a,.ogg,.oga,.opus,.wav,.flac,.glb";
const carriesFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
/** The drag of a tile, or of every selected one, onto a playlist, inside the page: their paths. */
const TILE_DRAG = "application/x-frontier-media";

/** The words that go with the pointer when many files are dragged at once. */
function dragWords(e: ReactDragEvent, words: string) {
  const el = document.createElement("div");
  el.className = "media-drag-words";
  el.textContent = words;
  document.body.append(el);
  e.dataTransfer.setDragImage(el, 0, 0);
  window.setTimeout(() => el.remove());
}

/** What a tile or a row needs to know of the selection. */
interface Picking {
  selecting: boolean;
  has: (path: string) => boolean;
  pick: (path: string, shift: boolean) => void;
}

/**
 * While selecting, a click anywhere on a file ticks it and does nothing else; so does the click
 * that ends a long press, which has ticked it already.
 */
function pickClick(picking: Picking, path: string) {
  return (e: ReactMouseEvent<HTMLElement>) => {
    const pressed = e.currentTarget.dataset.pressed !== undefined;
    delete e.currentTarget.dataset.pressed;
    if (!pressed && !picking.selecting) return;
    if ((e.target as Element).closest(".library-undo")) return;
    // The tick is a checkbox of its own: it hears its own click.
    if (!pressed && (e.target as Element).closest(".media-tick")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!pressed) picking.pick(path, e.shiftKey);
  };
}

function Tick({ picking, path, label }: { picking: Picking; path: string; label: string }) {
  return (
    <span className="map-tick media-tick">
      <input
        type="checkbox"
        aria-label={`Select ${label}`}
        checked={picking.has(path)}
        onChange={(e) => picking.pick(path, (e.nativeEvent as globalThis.MouseEvent).shiftKey)}
      />
      <Icon icon={Check} size="sm" />
    </span>
  );
}

const queueItem = (i: MediaItem): QueueItem => ({ path: i.path, kind: i.kind, name: i.name });

export function MediaPage() {
  const media = useAsync(() => api.media(), "media");
  const canWrite = useCanWrite();
  const tags = useMediaTags();
  const lists = usePlaylists();
  const player = usePlayer();
  const dialogs = useDialogs();
  const toast = useToast();

  const [kind, setKind] = useState<Kind>("all");
  const [show, setShow] = useState<Show>("all");
  const [find, setFind] = useState("");
  const [chosenTags, setChosenTags] = useState<string[]>([]);
  const [pane, setPane] = useState<Pane>({ type: "all" });
  const [browse, setBrowse] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [web, setWeb] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const phone = usePhone();
  const offline = useNeedsConnection();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [panel, setPanel] = useState<{
    what: "tags" | "playlists";
    near: HTMLElement | null;
  } | null>(null);
  const asking = useRef(false);
  const files = useRef<HTMLInputElement>(null);
  const busyNow = useRef(false);
  const reload = useRef(media.retry);
  reload.current = media.retry;

  const items = useMemo(() => (media.state === "ready" ? media.value.items : []), [media]);
  const byPath = useMemo(() => new Map(items.map((i) => [i.path, i])), [items]);
  const failed = (err: unknown, fallback: string) =>
    setProblem(err instanceof ApiFailure ? err.message : fallback);

  // A file just added is shown, whatever was chosen.
  useEffect(() => {
    if (!fresh.size) return;
    setKind("all");
    setShow("all");
    setFind("");
    setChosenTags([]);
    setPane({ type: "all" });
  }, [fresh]);

  const counts = useMemo(() => {
    const c: Record<Kind, number> = { all: 0, image: 0, video: 0, audio: 0, model: 0, web: 0 };
    for (const i of items) {
      c.all++;
      c[i.kind]++;
    }
    return c;
  }, [items]);
  const folders = useMemo(() => {
    const by = new Map<string, number>();
    for (const i of items) by.set(folderOf(i.path), (by.get(folderOf(i.path)) ?? 0) + 1);
    return [...by.entries()].sort(([x], [y]) => x.localeCompare(y, undefined, { numeric: true }));
  }, [items]);

  // Every file in the page's order, which is also the order a selection acts in.
  const sorted = useMemo(
    () =>
      [...items].sort(
        (x, y) =>
          Number(fresh.has(y.path)) - Number(fresh.has(x.path)) ||
          Number(y.usedBy.length > 0) - Number(x.usedBy.length > 0) ||
          x.name.localeCompare(y.name, undefined, { numeric: true }),
      ),
    [items, fresh],
  );
  const shown = useMemo(() => {
    const words = find.trim().toLowerCase().replace(/^#/, "");
    return sorted.filter((i) => {
      if (kind !== "all" && i.kind !== kind) return false;
      if (show === "used" && i.usedBy.length === 0) return false;
      if (show === "unused" && (i.usedBy.length > 0 || i.icon)) return false;
      if (show === "icons" && !i.icon) return false;
      if (pane.type === "folder" && folderOf(i.path) !== pane.folder) return false;
      const t = tags.tagsOf(i.path);
      if (pane.type === "tag" && !t.includes(pane.tag)) return false;
      if (chosenTags.some((c) => !t.includes(c))) return false;
      if (!words) return true;
      return (
        i.name.toLowerCase().includes(words) ||
        i.usedBy.some((e) => e.title.toLowerCase().includes(words)) ||
        t.some((x) => x.includes(words))
      );
    });
    // `tags.tagsOf` changes with the tags file.
  }, [sorted, kind, show, pane, chosenTags, find, tags]);

  // ---- Adding ------------------------------------------------------------------------------------

  const upload = useCallback(async (given: File[]) => {
    if (busyNow.current || !given.length) return;
    busyNow.current = true;
    setProblem(null);
    setDone(null);
    const added: string[] = [];
    const refused: string[] = [];
    for (const [i, file] of given.entries()) {
      const which = given.length === 1 ? file.name : `${i + 1} of ${given.length}`;
      setBusy(`Adding ${which}…`);
      try {
        const saved = await uploadMedia(file, (sent, total) => {
          if (total > 2 * 1024 * 1024) {
            setBusy(`Adding ${which}… ${Math.round((sent / total) * 100)}%`);
          }
        });
        added.push(saved.path);
        if (saved.kind === "model") {
          setBusy(`Taking a picture of ${file.name}…`);
          await takeStill(file, saved.path);
        }
      } catch (err) {
        refused.push(err instanceof ApiFailure ? err.message : `${file.name} could not be added.`);
      }
    }
    busyNow.current = false;
    setBusy(null);
    if (added.length) {
      setFresh(new Set(added));
      setDone(
        `Added ${plural(added.length, "file")}. ${added.length === 1 ? "It stays" : "They stay"} unpublished until you publish ${added.length === 1 ? "it" : "them"}.`,
      );
      reload.current();
    }
    if (refused.length) setProblem(refused.join(" "));
  }, []);

  async function paste() {
    setProblem(null);
    try {
      const found: File[] = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => /^(image|video|audio)\//.test(t));
        if (!type) continue;
        const blob = await item.getType(type);
        found.push(new File([blob], `Pasted.${type.split("/")[1] ?? "png"}`, { type }));
      }
      if (found.length) void upload(found);
      else setProblem("There is no picture, film or sound on the clipboard.");
    } catch {
      setProblem("The browser did not let Frontier read the clipboard. Press Ctrl+V instead.");
    }
  }

  async function fromAddress() {
    const url = await dialogs.prompt({
      title: "Add a picture from a web address",
      label: "Web address",
      placeholder: "https://…",
      action: "Add",
    });
    if (!url?.trim()) return;
    setProblem(null);
    setBusy("Getting the picture…");
    try {
      const saved = await projectWork().api.imageFromUrl(url.trim());
      setFresh(new Set([saved.path]));
      setDone("Added 1 file. It stays unpublished until you publish it.");
      reload.current();
    } catch (err) {
      failed(err, "Frontier could not get a picture from that address.");
    } finally {
      setBusy(null);
    }
  }

  // Files dropped anywhere on the page, and files pasted while it is open, are added.
  useEffect(() => {
    if (!canWrite) return;
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const leave = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const dropped = [...(e.dataTransfer?.files ?? [])];
      if (dropped.length) void upload(dropped);
    };
    const pasted = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      const found = [...(e.clipboardData?.files ?? [])];
      if (!found.length) return;
      e.preventDefault();
      void upload(found);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    document.addEventListener("paste", pasted);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      document.removeEventListener("paste", pasted);
    };
  }, [canWrite, upload]);

  // ---- Renaming, deleting, undoing ----------------------------------------------------------------

  async function rename(item: MediaItem) {
    const name = nameOf(item.path);
    const ending = name.slice(stemOf(name).length);
    const uses = item.usedBy.length;
    const wanted = await dialogs.prompt({
      title: `Rename ${name}`,
      body: item.unpublished
        ? "It is renamed at once; it is not published yet."
        : uses
          ? `The ${plural(uses, "entry", "entries")} showing it will point at the new name when you publish.`
          : "The new name is used when you publish.",
      label: `New name (it stays ${ending || "the same kind"})`,
      initial: stemOf(name),
      action: "Rename",
    });
    if (wanted === null || !wanted.trim() || wanted.trim() === stemOf(name)) return;
    setProblem(null);
    setDone(null);
    try {
      const made = await projectWork().api.renameImage(item.path, wanted.trim());
      if (made.id === null) {
        // Renamed at once: its tags and playlists go with it. A published file's follow it when
        // the rename is published.
        void tags.move(item.path, made.to);
        void lists.follow(item.path, made.to);
        setFresh(new Set([made.to]));
      }
      if (open === item.path) setOpen(made.id === null ? made.to : null);
      reload.current();
      const now = nameOf(made.to);
      toast({
        message: made.id === null ? `Renamed to ${now}.` : `${now} once you publish.`,
        ...(made.id !== null
          ? {
              action: {
                label: "Undo",
                run: () =>
                  void api
                    .cancelRename(made.id!)
                    .then(() => reload.current())
                    .catch((err: unknown) => failed(err, "Could not undo the rename.")),
              },
            }
          : {}),
      });
    } catch (err) {
      failed(err, "Could not rename it.");
    }
  }

  async function remove(item: MediaItem) {
    const uses = item.usedBy;
    const named = uses
      .slice(0, 5)
      .map((e) => e.title)
      .join(", ");
    const ok = await dialogs.confirm({
      title: `Delete ${item.bundle ? item.name : nameOf(item.path)}?`,
      body:
        (item.bundle ? "The page goes with every file of its folder. " : "") +
        (item.unpublished
          ? "It was never published, so it is gone at once."
          : (uses.length
              ? `It is shown in ${named}${uses.length > 5 ? ` and ${uses.length - 5} more` : ""}. Those places will show it as missing.\n\n`
              : "") + "It goes when you publish, and stays in the history."),
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    setProblem(null);
    setDone(null);
    try {
      const gone = await projectWork().api.deleteImage(item.path);
      if (open === item.path) setOpen(null);
      reload.current();
      toast({
        message:
          gone.gone === "now" ? `${item.name} deleted.` : `${item.name} goes when you publish.`,
        ...(gone.gone === "on_publish"
          ? {
              action: {
                label: "Undo",
                run: () =>
                  void api
                    .restoreMedia(item.path)
                    .then(() => reload.current())
                    .catch((err: unknown) => failed(err, "Could not undo the delete.")),
              },
            }
          : {}),
      });
    } catch (err) {
      failed(err, "Could not delete it.");
    }
  }

  async function undo(item: MediaItem) {
    const p = item.pending;
    if (!p) return;
    try {
      if (p.kind === "rename") await api.cancelRename(p.id);
      else await api.restoreMedia(item.path);
      reload.current();
    } catch (err) {
      failed(err, "Could not undo that.");
    }
  }

  // ---- Playlists ----------------------------------------------------------------------------------

  async function newPlaylist(paths: string[] = []) {
    const name = await dialogs.prompt({
      title: "New playlist",
      label: "Name",
      placeholder: "Sea shanties",
      action: "Make it",
    });
    if (!name?.trim()) return;
    const id = lists.make(name.trim().slice(0, 120), paths);
    if (!paths.length) setPane({ type: "playlist", id });
    setBrowse(false);
  }

  async function renamePlaylist(id: string, now: string) {
    const name = await dialogs.prompt({
      title: `Rename ${now}`,
      label: "Name",
      initial: now,
      action: "Rename",
    });
    if (name?.trim()) void lists.rename(id, name.trim().slice(0, 120));
  }

  async function deletePlaylist(id: string, name: string) {
    const ok = await dialogs.confirm({
      title: `Delete the playlist ${name}?`,
      body: "Its files stay in the library.",
      action: "Delete",
      danger: true,
    });
    if (!ok) return;
    void lists.remove(id);
    setPane({ type: "all" });
  }

  const openItem = (item: MediaItem) => {
    if (item.kind === "web") setWeb(item.path);
    else setOpen(item.path);
  };

  // ---- Selecting ---------------------------------------------------------------------------------

  const playlist = pane.type === "playlist" ? lists.lists.find((l) => l.id === pane.id) : undefined;
  const inPlaylist = pane.type === "playlist";
  // What the page shows, in its order; a file that is in a playlist twice is one file.
  const order = playlist
    ? [...new Set(playlist.items)].filter((p) => byPath.has(p))
    : inPlaylist
      ? []
      : shown.map((i) => i.path);
  const chosen = inPlaylist
    ? order.filter((p) => selected.has(p)).map((p) => byPath.get(p)!)
    : sorted.filter((i) => selected.has(i.path));
  const paths = chosen.map((i) => i.path);
  const inSight = new Set(order);
  const outOfSight = new Set(paths.filter((p) => !inSight.has(p)));

  function endSelect() {
    setSelecting(false);
    setSelected(new Set());
    setAnchor(null);
    setPanel(null);
  }
  const picking: Picking = {
    selecting,
    has: (path) => selected.has(path),
    pick: (path, shift) => {
      const next = clickSelect(selected, order, anchor, path, shift);
      setSelected(next.selected);
      setAnchor(next.anchor);
      setSelecting(true);
    },
  };
  const selectAll = () => setSelected(new Set([...selected, ...order]));
  const press = useLongPress(
    (el) => {
      const path = el.dataset.path;
      if (!path || selecting) return;
      setSelected(new Set([path]));
      setAnchor(path);
      setSelecting(true);
    },
    phone && !selecting,
    "[data-path]",
    ".gallery-more, .media-row-out, .library-undo",
  );

  // A playlist's selection is of its own: opening one, or leaving it, ends the selection.
  const openList = pane.type === "playlist" ? pane.id : null;
  useEffect(endSelect, [openList]);
  // Files that are gone are no longer selected.
  useEffect(() => {
    if (media.state !== "ready") return;
    setSelected((now) => {
      const left = [...now].filter((p) => byPath.has(p));
      return left.length === now.size ? now : new Set(left);
    });
  }, [media.state, byPath]);

  const openPanel = (what: "tags" | "playlists", near: HTMLElement | null) => {
    if (!canWrite || !chosen.length) return;
    setPanel((p) => (p?.what === what ? null : { what, near }));
  };

  function playChosen() {
    const queue = chosen.filter((i) => i.kind === "audio" || i.kind === "video").map(queueItem);
    if (!queue.length) return;
    player.play(queue);
    endSelect();
  }

  async function copyLinks() {
    try {
      await navigator.clipboard.writeText(paths.map((p) => `![[${nameOf(p)}]]`).join("\n"));
      toast({
        message:
          paths.length === 1
            ? "Copied a link. Paste it into an entry to show the file."
            : `Copied ${paths.length} links. Paste them into an entry to show the files.`,
      });
    } catch {
      toast({ message: "The browser did not let Frontier copy the links." });
    }
  }

  function takeOutChosen() {
    if (!playlist || !paths.length) return;
    const { id, name, items: before } = playlist;
    void lists.takeOutPaths(id, paths);
    const n = paths.length;
    endSelect();
    toast({
      message: `Took ${filesInWords(n)} out of ${name}. ${n === 1 ? "It stays" : "They stay"} in the library.`,
      action: { label: "Undo", run: () => void lists.order(id, before) },
    });
  }

  async function removeChosen() {
    const going = chosen.filter(canDelete);
    if (!going.length || offline || busy || asking.current) return;
    setPanel(null);
    asking.current = true;
    const ok = await dialogs.confirm({ ...deleteQuestion(chosen, outOfSight), danger: true });
    asking.current = false;
    if (!ok) return;
    setProblem(null);
    setDone(null);
    endSelect();
    const work = projectWork();
    const later: string[] = [];
    let now = 0;
    const kept: string[] = [];
    let reason = "";
    for (const [i, item] of going.entries()) {
      if (going.length > 1) setBusy(`Deleting ${i + 1} of ${going.length}…`);
      try {
        const gone = await work.api.deleteImage(item.path);
        if (gone.gone === "on_publish") later.push(item.path);
        else now++;
      } catch (err) {
        kept.push(item.name);
        reason = err instanceof ApiFailure ? ` ${err.message}` : "";
      }
    }
    setBusy(null);
    if (!work.open()) return;
    reload.current();
    if (kept.length) setProblem(`Could not delete ${kept.join(", ")}.${reason}`);
    if (!later.length && !now) return;
    toast({
      message: later.length
        ? `${filesInWords(later.length)} ${later.length === 1 ? "goes" : "go"} when you publish${now ? `, ${now} deleted now` : ""}.`
        : `${filesInWords(now)} deleted.`,
      ...(later.length
        ? {
            action: {
              label: "Undo",
              run: () =>
                void (async () => {
                  try {
                    for (const path of later) await work.api.restoreMedia(path);
                  } catch (err) {
                    failed(err, "Could not undo the delete.");
                  }
                  reload.current();
                })(),
            },
          }
        : {}),
    });
  }

  useScope("media");
  // Behind a question box, or with nothing selected, the keys are not the selection's.
  const acts = () => selecting && !asking.current && chosen.length > 0;
  const buttonOf = (label: string) =>
    document.querySelector<HTMLElement>(`.media-selbar [aria-label="${label}"]`);
  useShortcut("media.selectAll", () => (selecting && !asking.current ? selectAll() : false));
  useShortcut("media.tags", () =>
    acts() && canWrite ? openPanel("tags", buttonOf("Tags…")) : false,
  );
  useShortcut("media.playlists", () =>
    acts() && canWrite ? openPanel("playlists", buttonOf("Playlists…")) : false,
  );
  useShortcut("media.delete", () => {
    if (!acts() || !canWrite) return false;
    if (inPlaylist) takeOutChosen();
    else void removeChosen();
  });
  useShortcut("media.endSelect", () => {
    if (asking.current || !selecting) return false;
    if (panel) setPanel(null);
    else endSelect();
  });

  const selectButton = (
    <button
      type="button"
      className="pill-outline media-select"
      aria-pressed={selecting}
      aria-label="Select"
      onClick={() => (selecting ? endSelect() : setSelecting(true))}
    >
      <ListChecks size={16} aria-hidden="true" />
      <span>Select</span>
    </button>
  );

  // ---- Drawing -----------------------------------------------------------------------------------

  const opened = open ? byPath.get(open) : undefined;
  const webItem = web ? byPath.get(web) : undefined;

  const column = (
    <nav
      className={`media-col${browse ? " is-open" : ""}`}
      aria-label="Playlists, tags and folders"
    >
      <div className="media-col-head">
        <b>Browse</b>
        <button type="button" className="plain" aria-label="Close" onClick={() => setBrowse(false)}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        className="media-row"
        aria-pressed={pane.type === "all"}
        onClick={() => {
          setPane({ type: "all" });
          setBrowse(false);
        }}
      >
        Everything <span className="muted">{items.length}</span>
      </button>
      <h3>
        Playlists
        {canWrite && (
          <button type="button" className="media-col-add" onClick={() => void newPlaylist()}>
            <Plus size={12} aria-hidden="true" /> New
          </button>
        )}
      </h3>
      {lists.lists.length === 0 && (
        <p className="media-col-note muted">Make a playlist to keep music or scenes in order.</p>
      )}
      {lists.lists.map((l) => (
        <button
          key={l.id}
          type="button"
          className="media-row"
          aria-pressed={pane.type === "playlist" && pane.id === l.id}
          onClick={() => {
            setPane({ type: "playlist", id: l.id });
            setBrowse(false);
          }}
          onDragOver={(e) => {
            if (!canWrite || !e.dataTransfer.types.includes(TILE_DRAG)) return;
            e.preventDefault();
            e.currentTarget.classList.add("is-drop");
          }}
          onDragLeave={(e) => e.currentTarget.classList.remove("is-drop")}
          onDrop={(e) => {
            const data = e.dataTransfer.getData(TILE_DRAG);
            e.currentTarget.classList.remove("is-drop");
            if (!data) return;
            e.preventDefault();
            const paths = (JSON.parse(data) as string[]).filter((p) => !l.items.includes(p));
            if (paths.length) void lists.addMissing(l.id, paths);
            toast({
              message: paths.length
                ? `Added ${filesInWords(paths.length)} to ${l.name}.`
                : `Already in ${l.name}.`,
            });
          }}
        >
          <ListMusic size={14} aria-hidden="true" /> {l.name}
          <span className="muted">{l.items.filter((p) => byPath.has(p)).length}</span>
        </button>
      ))}
      <h3>Tags</h3>
      {tags.all.length === 0 && (
        <p className="media-col-note muted">Tags you give files show here.</p>
      )}
      {tags.all.map(([t, n]) => (
        <button
          key={t}
          type="button"
          className="media-row"
          aria-pressed={pane.type === "tag" && pane.tag === t}
          onClick={() => {
            setPane({ type: "tag", tag: t });
            setBrowse(false);
          }}
        >
          #{t} <span className="muted">{n}</span>
        </button>
      ))}
      <h3>Folders</h3>
      {folders.map(([f, n]) => (
        <button
          key={f}
          type="button"
          className="media-row"
          title={f || "(top folder)"}
          aria-pressed={pane.type === "folder" && pane.folder === f}
          onClick={() => {
            setPane({ type: "folder", folder: f });
            setBrowse(false);
          }}
        >
          {nameOf(f) || "(top folder)"} <span className="muted">{n}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <article className={`entry wide gallery media-page${selecting ? " selecting" : ""}`}>
      <header className="entry-head media-head">
        <div>
          <h1>Media library</h1>
          <p className="muted lede">
            The pictures, films, sounds, 3D models and interactive pages of your world.
          </p>
        </div>
        {!inPlaylist && items.length > 0 && selectButton}
        {canWrite && (
          <Menu
            label="Add files"
            text="Add"
            icon={Plus}
            className="pill-soft media-add"
            align="end"
          >
            <MenuItem icon={Upload} onSelect={() => files.current?.click()}>
              Upload files…
            </MenuItem>
            <MenuItem icon={ClipboardPaste} onSelect={() => void paste()}>
              Paste
            </MenuItem>
            <MenuItem icon={Globe} onSelect={() => void fromAddress()}>
              A picture from a web address…
            </MenuItem>
          </Menu>
        )}
        <input
          ref={files}
          className="gallery-files"
          type="file"
          accept={ACCEPT}
          multiple
          tabIndex={-1}
          aria-hidden="true"
          data-testid="media-files"
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            e.target.value = "";
            if (picked.length) void upload(picked);
          }}
        />
      </header>
      {canWrite && (
        <p className="gallery-add-hint muted media-hint">
          Drop pictures, films, sounds, .glb models, .html pages or a .zip of a page anywhere on
          this page.
        </p>
      )}
      {busy && (
        <p className="gallery-add-status muted" role="status">
          {busy}
        </p>
      )}
      {done && !busy && (
        <p className="gallery-add-status" role="status">
          {done}
        </p>
      )}
      {problem && (
        <p className="gallery-add-problem" role="alert">
          {problem}
        </p>
      )}

      {media.state === "loading" && <Loading kind="tiles" label="Loading the media" rows={12} />}
      {media.reloading && <Progress />}
      {failureOf(media) && <Problem reason={failureOf(media)!.message} onRetry={media.retry} />}

      {media.state === "ready" && (
        <LightboxProvider scope=".media-grid">
          {pane.type !== "playlist" && (
            <>
              <div className="ch-tabs media-kinds" role="tablist" aria-label="Which kind">
                {KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={kind === k}
                    className={kind === k ? "is-on" : ""}
                    onClick={() => setKind(k)}
                  >
                    {k === "all" ? "All" : KIND_WORDS[k][1]} ({counts[k]})
                  </button>
                ))}
              </div>
              <div className="media-tools">
                <input
                  type="search"
                  aria-label="Find by name, entry or tag"
                  placeholder="Find by name, entry or tag"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                />
                <button
                  type="button"
                  className="pill-outline media-browse"
                  onClick={() => setBrowse(true)}
                >
                  Browse <ChevronDown size={13} aria-hidden="true" />
                </button>
                <TagFilter all={tags.all} chosen={chosenTags} onChange={setChosenTags} />
                <Menu
                  label="Show"
                  text={`Show: ${SHOW_WORDS[show].toLowerCase()}`}
                  className="pill-outline"
                  align="start"
                >
                  {(Object.keys(SHOW_WORDS) as Show[]).map((s) => (
                    <MenuItem key={s} checked={show === s} onSelect={() => setShow(s)}>
                      {SHOW_WORDS[s]}
                    </MenuItem>
                  ))}
                </Menu>
              </div>
              {chosenTags.length > 0 && (
                <ul className="media-chips media-chosen">
                  {chosenTags.map((t) => (
                    <li key={t} className="media-chip is-on">
                      #{t}
                      <button
                        type="button"
                        aria-label={`Stop filtering by ${t}`}
                        onClick={() => setChosenTags(chosenTags.filter((c) => c !== t))}
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="media-body">
            {column}
            {browse && <div className="media-col-scrim" onClick={() => setBrowse(false)} />}
            <div className="media-main" {...press}>
              {pane.type === "playlist" ? (
                playlist ? (
                  <PlaylistView
                    playlist={playlist}
                    byPath={byPath}
                    canWrite={canWrite}
                    picking={picking}
                    selectButton={selectButton}
                    onBack={() => setPane({ type: "all" })}
                    onBrowse={() => setBrowse(true)}
                    onOpen={openItem}
                    onRename={() => void renamePlaylist(playlist.id, playlist.name)}
                    onDelete={() => void deletePlaylist(playlist.id, playlist.name)}
                  />
                ) : (
                  <p className="empty">This playlist is gone.</p>
                )
              ) : items.length === 0 ? (
                <div className="media-empty">
                  <p className="media-empty-big">
                    {canWrite
                      ? "Add pictures, films, sounds, 3D models or interactive pages."
                      : "Nothing has been added yet."}
                  </p>
                  {canWrite && (
                    <>
                      <p className="muted">Drop them anywhere on this page, or choose Add.</p>
                      <button
                        type="button"
                        className="pill-soft"
                        onClick={() => files.current?.click()}
                      >
                        <Upload size={15} aria-hidden="true" /> Upload files…
                      </button>
                    </>
                  )}
                </div>
              ) : shown.length === 0 ? (
                <div className="media-empty">
                  {chosenTags.length ? (
                    <>
                      <p>
                        Nothing is tagged {chosenTags.map((t) => `#${t}`).join(" and ")}
                        {chosenTags.length > 1 ? " together" : ""}.
                      </p>
                      <button
                        type="button"
                        className="pill-outline"
                        onClick={() => setChosenTags([])}
                      >
                        Clear tags
                      </button>
                    </>
                  ) : kind !== "all" && counts[kind] === 0 ? (
                    <p>
                      No {kind === "model" ? "3D models" : KIND_WORDS[kind][1].toLowerCase()} yet.
                    </p>
                  ) : (
                    <p>Nothing here.</p>
                  )}
                </div>
              ) : (
                <ul className="gallery-grid media-grid">
                  {shown.map((item) => (
                    <Tile
                      key={item.path}
                      item={item}
                      tags={tags.tagsOf(item.path)}
                      fresh={fresh.has(item.path)}
                      canWrite={canWrite}
                      picking={picking}
                      draggable={canWrite && !phone}
                      onDrag={(e) => {
                        const many = selected.has(item.path) ? paths : [item.path];
                        e.dataTransfer.setData(TILE_DRAG, JSON.stringify(many));
                        e.dataTransfer.effectAllowed = "copy";
                        if (many.length > 1) dragWords(e, filesInWords(many.length));
                      }}
                      onOpen={() => openItem(item)}
                      onDetails={() => setOpen(item.path)}
                      onPlay={() => player.play([queueItem(item)])}
                      onRename={() => void rename(item)}
                      onDelete={() => void remove(item)}
                      onUndo={() => void undo(item)}
                    />
                  ))}
                </ul>
              )}
            </div>
          </div>
          {selecting && (
            <SelectionBar
              count={chosen.length}
              hidden={outOfSight.size}
              shown={order.length}
              allShown={order.length > 0 && order.every((p) => selected.has(p))}
              phone={phone}
              panel={panel?.what ?? null}
              canPlay={chosen.some((i) => i.kind === "audio" || i.kind === "video")}
              canWrite={canWrite}
              canDelete={chosen.some(canDelete)}
              inPlaylist={inPlaylist}
              offline={offline}
              onAll={selectAll}
              onNone={() => setSelected(new Set(paths.filter((p) => !inSight.has(p))))}
              onEnd={endSelect}
              onPanel={openPanel}
              onPlay={playChosen}
              onCopy={() => void copyLinks()}
              onTakeOut={takeOutChosen}
              onDelete={() => void removeChosen()}
            />
          )}
          {panel && chosen.length > 0 && (
            <SelectionPanel
              key={panel.what}
              what={panel.what}
              count={chosen.length}
              lines={
                panel.what === "tags"
                  ? tags.all.map(([t]) => ({
                      id: t,
                      name: t,
                      has: paths.filter((p) => tags.tagsOf(p).includes(t)).length,
                    }))
                  : lists.lists.map((l) => ({
                      id: l.id,
                      name: l.name,
                      has: paths.filter((p) => l.items.includes(p)).length,
                    }))
              }
              near={panel.near}
              sheet={phone}
              onToggle={(id, on) => {
                if (panel.what === "tags") void tags.setOn(paths, id, on);
                else if (on) void lists.addMissing(id, paths);
                else void lists.takeOutPaths(id, paths);
              }}
              onMake={(name) => {
                if (panel.what === "tags") void tags.setOn(paths, name, true);
                else lists.make(name.slice(0, 120), paths);
              }}
              onClose={() => setPanel(null)}
            />
          )}
        </LightboxProvider>
      )}

      {opened && (
        <MediaViewer
          item={opened}
          canWrite={canWrite}
          onClose={() => setOpen(null)}
          onRename={(i) => void rename(i)}
          onDelete={(i) => void remove(i)}
          onNewPlaylist={(paths) => void newPlaylist(paths)}
          onStill={() => reload.current()}
        />
      )}
      {webItem && (
        <WebPageView path={webItem.path} name={webItem.name} onClose={() => setWeb(null)} />
      )}
      {dragging && (
        <div className="gallery-drop" aria-hidden="true">
          <p>
            <Icon icon={Upload} /> Drop files to add them to the library
          </p>
        </div>
      )}
    </article>
  );
}

/** The Tags ▾ filter: a list of every tag with a tick, narrowed by typing. */
function TagFilter({
  all,
  chosen,
  onChange,
}: {
  all: [string, number][];
  chosen: string[];
  onChange: (tags: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const words = typed.trim().toLowerCase().replace(/^#/, "");
  const found = all.filter(([t]) => !words || t.includes(words));
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="pill-outline">
          Tags{chosen.length ? ` (${chosen.length})` : ""}{" "}
          <ChevronDown size={13} aria-hidden="true" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="media-tag-filter"
          align="start"
          sideOffset={4}
          collisionPadding={8}
        >
          <input
            type="search"
            aria-label="Find a tag"
            placeholder="Find a tag"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          {all.length === 0 && (
            <p className="muted">No tags yet. Give a file tags in its ⋯ menu.</p>
          )}
          <ul>
            {found.map(([t, n]) => (
              <li key={t}>
                <label>
                  <input
                    type="checkbox"
                    checked={chosen.includes(t)}
                    onChange={() =>
                      onChange(chosen.includes(t) ? chosen.filter((c) => c !== t) : [...chosen, t])
                    }
                  />
                  #{t} <span className="muted">{n}</span>
                </label>
              </li>
            ))}
          </ul>
          {chosen.length > 0 && (
            <button type="button" className="pill-outline media-small" onClick={() => onChange([])}>
              Clear tags
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Tile({
  item,
  tags,
  fresh,
  canWrite,
  picking,
  draggable,
  onDrag,
  onOpen,
  onDetails,
  onPlay,
  onRename,
  onDelete,
  onUndo,
}: {
  item: MediaItem;
  tags: string[];
  fresh: boolean;
  canWrite: boolean;
  picking: Picking;
  draggable: boolean;
  onDrag: (e: ReactDragEvent) => void;
  onOpen: () => void;
  onDetails: () => void;
  onPlay: () => void;
  onRename: () => void;
  onDelete: () => void;
  onUndo: () => void;
}) {
  const lightbox = useLightbox();
  const [length, setLength] = useState<number | null>(null);
  const src = item.kind === "image" ? imageUrl(item.path, 320) : null;
  const size =
    item.width && item.height ? `${item.width} × ${item.height}` : bytesInWords(item.bytes);
  const label = item.bundle ? item.name : nameOf(item.path);
  const ticked = picking.has(item.path);
  return (
    <li
      className={`gallery-tile media-tile is-${item.kind}${fresh ? " is-fresh" : ""}${ticked ? " is-ticked" : ""}`}
      data-path={item.path}
      draggable={draggable}
      onDragStart={onDrag}
      onClickCapture={pickClick(picking, item.path)}
    >
      <Tick picking={picking} path={item.path} label={label} />
      <button
        type="button"
        className={`media-face${item.still ? " has-still" : ""}`}
        aria-label={`Open ${label}`}
        tabIndex={picking.selecting ? -1 : 0}
        onClick={() => (item.kind === "image" && src ? lightbox(src) : onOpen())}
      >
        {item.kind === "image" && src && (
          <img
            src={src}
            alt={label}
            loading="lazy"
            decoding="async"
            data-size={item.width && item.height ? `${item.width} × ${item.height}` : undefined}
          />
        )}
        {item.kind === "video" && (
          <video
            src={`${mediaUrl(item.path)}#t=0.1`}
            muted
            playsInline
            preload="metadata"
            tabIndex={-1}
            aria-hidden="true"
            onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
          />
        )}
        {item.kind === "audio" && (
          <>
            <span className="media-wave" aria-hidden="true" />
            <audio
              src={mediaUrl(item.path)}
              preload="metadata"
              aria-hidden="true"
              onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
            />
          </>
        )}
        {item.kind === "model" &&
          (item.still ? (
            <img src={stillUrl(item.path, item.still)} alt="" loading="lazy" decoding="async" />
          ) : (
            <span className="media-cube" aria-hidden="true">
              <Box size={48} strokeWidth={1.3} />
            </span>
          ))}
        {item.kind === "web" && (
          <span className="media-webcard" aria-hidden="true">
            <span className="media-code">&lt;/&gt;</span>
            <span className="media-open">Open</span>
          </span>
        )}
        {item.kind !== "image" && <span className="media-kind">{KIND_WORDS[item.kind][0]}</span>}
        {(item.kind === "video" || item.kind === "audio") && (
          <span className="media-play" aria-hidden="true">
            <Play size={18} />
          </span>
        )}
        {length !== null && <span className="media-length">{lengthInWords(length)}</span>}
      </button>
      <div className="gallery-name-row">
        <p className="gallery-name" title={item.path}>
          {label}
        </p>
        {!item.pending && (
          <Menu label={`More for ${label}`} className="plain gallery-more">
            {(item.kind === "video" || item.kind === "audio") && (
              <MenuItem icon={Play} onSelect={onPlay}>
                Play in the bar
              </MenuItem>
            )}
            <MenuItem icon={Info} onSelect={onDetails}>
              {canWrite ? "Tags and playlists…" : "Details…"}
            </MenuItem>
            {canWrite && (
              <>
                <MenuSeparator />
                {!item.bundle && (
                  <MenuItem icon={Pencil} onSelect={onRename}>
                    Rename…
                  </MenuItem>
                )}
                <MenuItem icon={Trash2} danger onSelect={onDelete}>
                  Delete…
                </MenuItem>
              </>
            )}
          </Menu>
        )}
      </div>
      {size && <p className="gallery-size muted">{size}</p>}
      {item.pending && (
        <p className="library-mark library-pending">
          {item.pending.kind === "delete"
            ? "Deleted when you publish"
            : `Renamed to ${nameOf(item.pending.to ?? "")} when you publish`}
          {canWrite && (
            <>
              {" · "}
              <button type="button" className="library-undo" onClick={onUndo}>
                Undo
              </button>
            </>
          )}
        </p>
      )}
      {item.unpublished && (
        <p className="library-mark">{fresh ? "Just added · unpublished" : "Unpublished"}</p>
      )}
      {item.usedBy.length > 0 && (
        <p className="gallery-used muted">
          In{" "}
          {item.usedBy.slice(0, MOST_LINKS).map((e, i) => (
            <span key={e.path}>
              {i > 0 && ", "}
              <Link to={entryUrl(e.path)}>{e.title}</Link>
            </span>
          ))}
          {item.usedBy.length > MOST_LINKS && ` and ${item.usedBy.length - MOST_LINKS} more`}
        </p>
      )}
      {tags.length > 0 && (
        <ul className="media-chips">
          {tags.map((t) => (
            <li key={t} className="media-chip">
              #{t}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function PlaylistView({
  playlist,
  byPath,
  canWrite,
  picking,
  selectButton,
  onBack,
  onBrowse,
  onOpen,
  onRename,
  onDelete,
}: {
  playlist: { id: string; name: string; items: string[] };
  byPath: Map<string, MediaItem>;
  canWrite: boolean;
  picking: Picking;
  selectButton: ReactNode;
  onBack: () => void;
  onBrowse: () => void;
  onOpen: (item: MediaItem) => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const lists = usePlaylists();
  const player = usePlayer();
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const rows = useRef<HTMLOListElement>(null);
  // The places of files that are there, in order, with where each is in the playlist file.
  const present = playlist.items
    .map((path, at) => ({ at, item: byPath.get(path) }))
    .filter((r): r is { at: number; item: MediaItem } => r.item !== undefined);
  const queue = present.map((r) => queueItem(r.item));
  const nowPath = player.state.list?.id === playlist.id ? (player.current?.path ?? null) : null;
  const nowIndex = player.state.list?.id === playlist.id ? player.state.at : -1;

  const play = (from: number, shuffle = false) => {
    let q = queue;
    if (shuffle) {
      q = [...queue];
      for (let i = q.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [q[i], q[j]] = [q[j]!, q[i]!];
      }
    }
    player.play(q, from, { id: playlist.id, name: playlist.name });
  };

  return (
    <section className="media-playlist" aria-label={`Playlist ${playlist.name}`}>
      <p className="media-back">
        <button type="button" className="pill-outline media-small" onClick={onBack}>
          ‹ Everything
        </button>
        <button type="button" className="pill-outline media-small media-browse" onClick={onBrowse}>
          Browse <ChevronDown size={13} aria-hidden="true" />
        </button>
      </p>
      <div className="media-playlist-head">
        <h2>
          <ListMusic size={20} aria-hidden="true" /> {playlist.name}
        </h2>
        <button
          type="button"
          className="pill-solid"
          disabled={!queue.length}
          onClick={() => play(0)}
        >
          <Play size={14} aria-hidden="true" /> Play all
        </button>
        <button
          type="button"
          className="pill-outline"
          disabled={queue.length < 2}
          onClick={() => play(0, true)}
        >
          <Shuffle size={14} aria-hidden="true" /> Shuffle
        </button>
        {present.length > 0 && selectButton}
        {canWrite && (
          <Menu label={`More for the playlist ${playlist.name}`} className="plain">
            <MenuItem icon={Pencil} onSelect={onRename}>
              Rename…
            </MenuItem>
            <MenuItem icon={Trash2} danger onSelect={onDelete}>
              Delete the playlist…
            </MenuItem>
          </Menu>
        )}
      </div>
      <p className="muted media-playlist-note">
        {plural(present.length, "item")}
        {canWrite && present.length > 1 && !picking.selecting
          ? ". Drag the rows (or Alt+↑ and Alt+↓) to change the order."
          : "."}
      </p>
      {present.length === 0 ? (
        <div className="media-empty">
          <p>This playlist is empty.</p>
          {canWrite && (
            <p className="muted">
              Select files in the library and choose Playlists, or drag them onto the playlist’s
              name.
            </p>
          )}
        </div>
      ) : (
        <ol className="media-rows" ref={rows}>
          {present.map(({ at, item }, k) => {
            const now = nowIndex === k && nowPath === item.path;
            return (
              <li
                key={`${at}:${item.path}`}
                className={`${now ? "is-now" : ""}${over === k ? " is-over" : ""}${picking.has(item.path) ? " is-ticked" : ""}`}
                data-path={item.path}
                draggable={canWrite && !picking.selecting}
                tabIndex={canWrite && !picking.selecting ? 0 : -1}
                onClickCapture={pickClick(picking, item.path)}
                aria-label={`${k + 1}. ${item.name}`}
                onDragStart={(e) => {
                  setDragFrom(at);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", item.name);
                }}
                onDragOver={(e) => {
                  if (dragFrom === null) return;
                  e.preventDefault();
                  setOver(k);
                }}
                onDragLeave={() => setOver(null)}
                onDragEnd={() => {
                  setDragFrom(null);
                  setOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragFrom !== null && dragFrom !== at)
                    void lists.move(playlist.id, dragFrom, at);
                  setDragFrom(null);
                  setOver(null);
                }}
                onKeyDown={(e) => {
                  if (!canWrite || picking.selecting) return;
                  if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
                    e.preventDefault();
                    const to = present[k + (e.key === "ArrowUp" ? -1 : 1)];
                    if (!to) return;
                    void lists.move(playlist.id, at, to.at);
                    const next = k + (e.key === "ArrowUp" ? -1 : 1);
                    requestAnimationFrame(() =>
                      rows.current?.querySelectorAll<HTMLElement>("li")[next]?.focus(),
                    );
                  } else if (e.key === "Delete") {
                    e.preventDefault();
                    void lists.takeOut(playlist.id, at);
                  }
                }}
              >
                {picking.selecting && <Tick picking={picking} path={item.path} label={item.name} />}
                {canWrite && !picking.selecting && (
                  <span className="media-grip" aria-hidden="true">
                    <GripVertical size={16} />
                  </span>
                )}
                <span className={`media-thumb is-${item.kind}`} aria-hidden="true">
                  {item.kind === "image" ? (
                    <img src={imageUrl(item.path, 320)} alt="" loading="lazy" />
                  ) : item.kind === "web" ? (
                    "</>"
                  ) : (
                    <Play size={14} />
                  )}
                </span>
                <button
                  type="button"
                  className="media-row-name"
                  onClick={() =>
                    item.kind === "audio" || item.kind === "video" ? play(k) : onOpen(item)
                  }
                >
                  <b>
                    {now && "▶ "}
                    {item.name}
                  </b>
                  <span className="muted">
                    {KIND_WORDS[item.kind][0]}
                    {item.kind === "image" || item.kind === "web" ? " · waits for Next" : ""}
                  </span>
                </button>
                {canWrite && !picking.selecting && (
                  <button
                    type="button"
                    className="plain media-row-out"
                    aria-label={`Take ${item.name} out of this playlist`}
                    onClick={() => void lists.takeOut(playlist.id, at)}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
