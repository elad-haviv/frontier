import { ClipboardPaste, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, type GalleryImage } from "../api.ts";
import { useDialogs } from "../components/Dialogs.tsx";
import { type ImageActions, LibraryView } from "../components/images/LibraryView.tsx";
import { LightboxProvider } from "../components/Lightbox.tsx";
import { useCanWrite } from "../components/projectContext.ts";
import { Icon } from "../components/ui/Icon.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { projectWork } from "../projectWork.ts";
import { failureOf, useAsync } from "../useAsync.ts";
import "./Gallery.css";
import { Loading } from "../components/ui/Loading.tsx";

const isImageFile = (f: File) => f.type.startsWith("image/");
const nameOf = (path: string) => path.split("/").pop() ?? path;
/** The name without its ending, as the rename box shows it. */
const stemOf = (name: string) => name.replace(/\.[^.]+$/, "");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Whether a drag carries files, as far as the browser tells before the drop. */
const carriesFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");

/**
 * Every image of the library, by folder, each with the entries that use it. Writers add images
 * here too: with the Upload button, by dropping files anywhere on the page, or by pasting. New
 * images are unpublished uploads, like those added in the image dialog, and are shown first.
 * Each image can be renamed (the entries' embeds follow it) or deleted, even under 99 Appendices:
 * an unpublished upload at once, a published image when the change is published.
 */
export function GalleryPage() {
  const gallery = useAsync(() => api.gallery(), "gallery");
  const canWrite = useCanWrite();
  const files = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  // Read through refs, so the page's drop and paste listeners are not set up again on every render.
  const busyNow = useRef(false);
  const reload = useRef(gallery.retry);
  reload.current = gallery.retry;
  const dialogs = useDialogs();
  const toast = useToast();

  const failed = (err: unknown, fallback: string) =>
    setProblem(err instanceof ApiFailure ? err.message : fallback);

  const actions: ImageActions = {
    async rename(image: GalleryImage) {
      const name = nameOf(image.path);
      const ending = name.slice(stemOf(name).length);
      const uses = image.usedBy.length;
      const wanted = await dialogs.prompt({
        title: `Rename ${name}`,
        body: image.unpublished
          ? "It is renamed at once; it is not published yet."
          : uses
            ? `The ${plural(uses, "entry")} showing it will point at the new name when you publish.`
            : "The new name is used when you publish.",
        label: `New name (it stays ${ending || "the same kind"})`,
        initial: stemOf(name),
        action: "Rename",
      });
      if (wanted === null || !wanted.trim() || wanted.trim() === stemOf(name)) return;
      setProblem(null);
      setDone(null);
      try {
        const made = await projectWork().api.renameImage(image.path, wanted.trim());
        reload.current();
        const now = nameOf(made.to);
        if (made.id === null) setFresh(new Set([made.to]));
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
        failed(err, "Could not rename the image.");
      }
    },
    async remove(image: GalleryImage) {
      const name = nameOf(image.path);
      const uses = image.usedBy;
      const shown = uses
        .slice(0, 5)
        .map((e) => e.title)
        .join(", ");
      const ok = await dialogs.confirm({
        title: `Delete ${name}?`,
        body: image.unpublished
          ? "It was never published, so it is gone at once."
          : (uses.length
              ? `It is shown in ${shown}${uses.length > 5 ? ` and ${uses.length - 5} more` : ""}. Those places will show it as missing.\n\n`
              : "") + "It goes when you publish, and stays in the history.",
        action: "Delete",
        danger: true,
      });
      if (!ok) return;
      setProblem(null);
      setDone(null);
      try {
        const gone = await projectWork().api.deleteImage(image.path);
        reload.current();
        toast({
          message: gone.gone === "now" ? `${name} deleted.` : `${name} goes when you publish.`,
          ...(gone.id
            ? {
                action: {
                  label: "Undo",
                  run: () =>
                    void api
                      .discardDraft(gone.id!)
                      .then(() => reload.current())
                      .catch((err: unknown) => failed(err, "Could not undo the delete.")),
                },
              }
            : {}),
        });
      } catch (err) {
        failed(err, "Could not delete the image.");
      }
    },
    async undo(image: GalleryImage) {
      const p = image.pending;
      if (!p) return;
      try {
        if (p.kind === "rename") await api.cancelRename(p.id);
        else await api.discardDraft(p.id);
        reload.current();
      } catch (err) {
        failed(err, "Could not undo that.");
      }
    },
  };

  /** Uploads each image in turn; one that fails is named, and the rest still go. */
  const upload = useCallback(async (given: File[]) => {
    if (busyNow.current) return;
    const list = given.filter(isImageFile);
    const skipped = given.length - list.length;
    setProblem(null);
    setDone(null);
    if (!list.length) {
      setProblem(skipped === 1 ? "That file is not an image." : "Those files are not images.");
      return;
    }
    // Every file goes to the project the page was opened in, even if another is opened meanwhile.
    const work = projectWork();
    busyNow.current = true;
    const added: string[] = [];
    const failed: string[] = [];
    for (const [i, file] of list.entries()) {
      setBusy(list.length === 1 ? `Adding ${file.name}…` : `Adding ${i + 1} of ${list.length}…`);
      try {
        added.push((await work.api.upload(file)).path);
      } catch (err) {
        failed.push(
          `${file.name}: ${err instanceof ApiFailure ? err.message : "could not be added."}`,
        );
      }
    }
    busyNow.current = false;
    setBusy(null);
    if (added.length) {
      setFresh(new Set(added));
      setDone(
        `Added ${plural(added.length, "image")}. ${added.length === 1 ? "It stays" : "They stay"} unpublished until you publish ${added.length === 1 ? "it" : "them"}.`,
      );
      reload.current();
    }
    if (failed.length || skipped) {
      setProblem(
        [...failed, ...(skipped ? [`${plural(skipped, "file")} skipped: not an image.`] : [])].join(
          " ",
        ),
      );
    }
  }, []);

  async function pasteButton() {
    setProblem(null);
    try {
      const found: File[] = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        found.push(new File([blob], `Pasted image.${type.split("/")[1] ?? "png"}`, { type }));
      }
      if (found.length) void upload(found);
      else setProblem("There is no image on the clipboard.");
    } catch {
      setProblem("The browser did not let Frontier read the clipboard. Press Ctrl+V instead.");
    }
  }

  // Files dropped anywhere on the page, and images pasted while it is open, are added.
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
    const paste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      const found = [...(e.clipboardData?.files ?? [])].filter(isImageFile);
      if (!found.length) return;
      e.preventDefault();
      void upload(found);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    document.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      document.removeEventListener("paste", paste);
    };
  }, [canWrite, upload]);

  return (
    <article className="entry wide gallery">
      <header className="entry-head">
        <h1>Gallery</h1>
        <p className="muted lede">The images of the library, by folder.</p>
      </header>

      {canWrite && (
        <div className="gallery-add">
          <button
            type="button"
            className="pill-soft"
            disabled={busy !== null}
            onClick={() => files.current?.click()}
          >
            <Upload size={15} aria-hidden="true" />
            Upload images…
          </button>
          <input
            ref={files}
            className="gallery-files"
            type="file"
            accept="image/*"
            multiple
            tabIndex={-1}
            aria-hidden="true"
            data-testid="gallery-files"
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = "";
              if (picked.length) void upload(picked);
            }}
          />
          <button
            type="button"
            className="pill-outline"
            disabled={busy !== null}
            onClick={() => void pasteButton()}
          >
            <ClipboardPaste size={13} aria-hidden="true" />
            Paste image
          </button>
          <span className="gallery-add-hint muted">or drop images anywhere on this page</span>
        </div>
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

      {gallery.state === "loading" && (
        <Loading kind="tiles" label="Loading the pictures" rows={12} />
      )}
      {gallery.reloading && <Progress />}
      {failureOf(gallery) && (
        <Problem reason={failureOf(gallery)!.message} onRetry={gallery.retry} />
      )}
      {gallery.state === "ready" && (
        <LightboxProvider scope=".gallery">
          <LibraryView
            images={gallery.value.images}
            mode="browse"
            fresh={fresh}
            {...(canWrite ? { actions } : {})}
          />
        </LightboxProvider>
      )}

      {dragging && (
        <div className="gallery-drop" aria-hidden="true">
          <p>
            <Icon icon={Upload} /> Drop images to add them to the library
          </p>
        </div>
      )}
    </article>
  );
}
