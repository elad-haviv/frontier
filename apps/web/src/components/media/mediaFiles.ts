/**
 * The Media library's own files (stage 73), the tags and the playlists, as the pages read and
 * change them: each a library file, so a change is shown at once, saved through the queue and
 * published like any other change.
 */
import {
  MEDIA_TAGS,
  type MediaTagsFile,
  PLAYLISTS,
  type Playlist,
  type PlaylistsFile,
  withTagOn,
  withTags,
} from "@frontier/schema";
import { mediaKind } from "@frontier/vault";
import { useMemo } from "react";
import type { MediaKind } from "../../api.ts";
import { useLibraryFile } from "../../sync/libraryFile.ts";

const EMPTY_TAGS: MediaTagsFile = { version: 1, files: [] };
const EMPTY_LISTS: PlaylistsFile = { version: 1, playlists: [] };

export function useMediaTags() {
  const file = useLibraryFile(MEDIA_TAGS);
  const value = file.value ?? EMPTY_TAGS;
  const byPath = useMemo(() => new Map(value.files.map((f) => [f.path, f.tags])), [value]);
  return {
    ready: file.state === "ready",
    error: file.error,
    tagsOf: (path: string): string[] => byPath.get(path) ?? [],
    /** Every tag, with how many files have it, by name. */
    all: useMemo(() => {
      const counts = new Map<string, number>();
      for (const f of value.files) for (const t of f.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
      return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
    }, [value]),
    set: (path: string, tags: string[]) => file.client.change((f) => withTags(f, path, tags)),
    /** Puts a tag on every file given, or takes it off them, as one change. */
    setOn: (paths: string[], tag: string, on: boolean) =>
      file.client.change((f) => withTagOn(f, paths, tag, on)),
    /** After a file was renamed at once (an unpublished upload): its tags go with it. */
    move: (from: string, to: string) =>
      file.client.change((f) => {
        const had = f.files.find((x) => x.path === from);
        return had ? withTags(withTags(f, from, []), to, had.tags) : f;
      }),
  };
}

/** A new playlist's id: 12 lower-case letters and digits. */
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
    "abcdefghijklmnopqrstuvwxyz0123456789".charAt(b % 36),
  ).join("");

export function usePlaylists() {
  const file = useLibraryFile(PLAYLISTS);
  const value = file.value ?? EMPTY_LISTS;
  const change = (fn: (lists: Playlist[]) => Playlist[]) =>
    file.client.change((f) => ({ ...f, playlists: fn(f.playlists) }));
  const update = (id: string, fn: (p: Playlist) => Playlist) =>
    change((lists) => lists.map((p) => (p.id === id ? fn(p) : p)));
  return {
    ready: file.state === "ready",
    error: file.error,
    lists: value.playlists,
    /** Makes a playlist and answers its id. */
    make: (name: string, items: string[] = []): string => {
      const id = newId();
      void change((lists) => [...lists, { id, name, items }]);
      return id;
    },
    rename: (id: string, name: string) => update(id, (p) => ({ ...p, name })),
    remove: (id: string) => change((lists) => lists.filter((p) => p.id !== id)),
    add: (id: string, paths: string[]) =>
      update(id, (p) => ({ ...p, items: [...p.items, ...paths] })),
    /** Adds the files that are not in the playlist yet, at its end, in the order given. */
    addMissing: (id: string, paths: string[]) =>
      update(id, (p) => ({
        ...p,
        items: [...p.items, ...paths.filter((path) => !p.items.includes(path))],
      })),
    /** Takes every place of these files out of the playlist. */
    takeOutPaths: (id: string, paths: string[]) =>
      update(id, (p) => ({ ...p, items: p.items.filter((i) => !paths.includes(i)) })),
    /** Takes the item at `index` out of the playlist (not out of the library). */
    takeOut: (id: string, index: number) =>
      update(id, (p) => ({ ...p, items: p.items.filter((_, i) => i !== index) })),
    /** Takes every place of `path` out of the playlist. */
    takeOutPath: (id: string, path: string) =>
      update(id, (p) => ({ ...p, items: p.items.filter((i) => i !== path) })),
    move: (id: string, from: number, to: number) =>
      update(id, (p) => {
        const items = [...p.items];
        const [moved] = items.splice(from, 1);
        if (moved === undefined) return p;
        items.splice(Math.max(0, Math.min(to, items.length)), 0, moved);
        return { ...p, items };
      }),
    order: (id: string, items: string[]) => update(id, (p) => ({ ...p, items })),
    /** After a file was renamed at once: every playlist follows it. */
    follow: (from: string, to: string) =>
      change((lists) =>
        lists.some((p) => p.items.includes(from))
          ? lists.map((p) => ({ ...p, items: p.items.map((i) => (i === from ? to : i)) }))
          : lists,
      ),
  };
}

/** The kind a path is, as the page shows it. */
export const kindOfPath = (path: string): MediaKind | null => mediaKind(path);

/** What a kind is called, one and many. */
export const KIND_WORDS: Record<MediaKind, [string, string]> = {
  image: ["Image", "Images"],
  video: ["Video", "Videos"],
  audio: ["Audio", "Audio"],
  model: ["3D model", "3D models"],
  web: ["Interactive", "Interactive"],
};

/** A size in bytes in words: "38 MB". */
export function bytesInWords(n: number | null | undefined): string {
  if (n === null || n === undefined) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  const mb = n / 1024 / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** A length in seconds as "1:42" or "1:02:05". */
export function lengthInWords(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
