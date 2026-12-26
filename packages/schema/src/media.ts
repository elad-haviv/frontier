/**
 * The Media library's own files (stage 73): the tags given to its files and its playlists. Each is
 * a library item file, so a change is an unsaved change like any other, published with history,
 * merged item by item with someone else's, and carried along when a file is renamed.
 *
 * - `.frontier/media-tags.json`: one item per file that has tags, by its path.
 * - `.frontier/playlists.json`: one item per playlist, by its id, with the paths in order.
 *
 * A file that is deleted keeps its line until someone changes its tags or the playlist; the pages
 * show only the files that are there.
 */
import { z } from "zod";
import {
  type LibraryFileKind,
  mergeLibraryFile,
  type ParsedLibraryFile,
  parseLibraryFile,
  serialiseLibraryFile,
} from "./libraryFiles.js";

export const MEDIA_TAGS_FILE = ".frontier/media-tags.json";
export const PLAYLISTS_FILE = ".frontier/playlists.json";

/** A tag: a few words in lower case, as "harbour" or "session 12". */
export const MediaTag = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((t) => t.toLowerCase().replace(/^#+/, "").replace(/\s+/g, " "))
  .refine((t) => t.length > 0, "A tag needs a letter or a number.");

/** Cleans a tag as typed, or null when nothing of it is left. */
export function cleanTag(typed: string): string | null {
  const parsed = MediaTag.safeParse(typed);
  return parsed.success ? parsed.data : null;
}

const Path = z.string().min(1).max(400);

export const MediaTagsItem = z
  .object({
    path: Path,
    tags: z.array(MediaTag).max(40),
  })
  .passthrough();
export type MediaTagsItem = z.infer<typeof MediaTagsItem>;

export const MediaTagsFile = z
  .object({
    version: z.literal(1),
    files: z.array(MediaTagsItem).max(20000),
  })
  .passthrough();
export type MediaTagsFile = z.infer<typeof MediaTagsFile>;

/** A file renamed (or a folder: then every file under it) keeps its tags. */
function followPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  if (path.startsWith(from + "/")) return to + path.slice(from.length);
  return path;
}

export const MEDIA_TAGS: LibraryFileKind<MediaTagsFile> = {
  name: "media-tags",
  path: MEDIA_TAGS_FILE,
  label: "Media tags",
  noun: "tags",
  schema: MediaTagsFile,
  list: "files",
  topKeys: ["version", "files"],
  itemKeys: ["path", "tags"],
  key: (item) => (item as MediaTagsItem).path,
  conflict: "media_tags_changed_on_both",
  empty: () => ({ version: 1, files: [] }),
  follow: (file, from, to) => ({
    ...file,
    files: file.files.map((f) => ({ ...f, path: followPath(f.path, from, to) })),
  }),
};

export const Playlist = z
  .object({
    id: z.string().min(1).max(40),
    name: z.string().trim().min(1).max(120),
    /** The files in the order they play; a path may come more than once. */
    items: z.array(Path).max(2000),
  })
  .passthrough();
export type Playlist = z.infer<typeof Playlist>;

export const PlaylistsFile = z
  .object({
    version: z.literal(1),
    playlists: z.array(Playlist).max(1000),
  })
  .passthrough();
export type PlaylistsFile = z.infer<typeof PlaylistsFile>;

export const PLAYLISTS: LibraryFileKind<PlaylistsFile> = {
  name: "playlists",
  path: PLAYLISTS_FILE,
  label: "Playlists",
  noun: "playlists",
  schema: PlaylistsFile,
  list: "playlists",
  topKeys: ["version", "playlists"],
  itemKeys: ["id", "name", "items"],
  key: (item) => (item as Playlist).id,
  conflict: "playlists_changed_on_both",
  empty: () => ({ version: 1, playlists: [] }),
  follow: (file, from, to) => ({
    ...file,
    playlists: file.playlists.map((p) => ({
      ...p,
      items: p.items.map((path) => followPath(path, from, to)),
    })),
  }),
};

/** The tags of each path, for looking up. */
export function tagsByPath(file: MediaTagsFile | null | undefined): Map<string, string[]> {
  return new Map((file?.files ?? []).map((f) => [f.path, f.tags]));
}

/** The file with `path`'s tags set to `tags`; a file left with none loses its line. */
export function withTags(file: MediaTagsFile, path: string, tags: string[]): MediaTagsFile {
  const clean = [...new Set(tags.map(cleanTag).filter((t): t is string => t !== null))];
  const rest = file.files.filter((f) => f.path !== path);
  return {
    ...file,
    files: clean.length
      ? [...rest, { path, tags: clean }].sort((a, b) => a.path.localeCompare(b.path))
      : rest,
  };
}

/** The file with one tag put on, or taken off, every path given, in one pass. */
export function withTagOn(
  file: MediaTagsFile,
  paths: readonly string[],
  tag: string,
  on: boolean,
): MediaTagsFile {
  const clean = cleanTag(tag);
  if (clean === null) return file;
  const left = new Set(paths);
  const files = file.files.flatMap((f) => {
    if (!left.delete(f.path) || f.tags.includes(clean) === on) return [f];
    const tags = on ? [...f.tags, clean] : f.tags.filter((t) => t !== clean);
    return tags.length ? [{ ...f, tags }] : [];
  });
  if (!on) return { ...file, files };
  const added = [...left].map((path) => ({ path, tags: [clean] }));
  return { ...file, files: [...files, ...added].sort((a, b) => a.path.localeCompare(b.path)) };
}

export const parseMediaTags = (text: string): ParsedLibraryFile<MediaTagsFile> =>
  parseLibraryFile(MEDIA_TAGS, text);
export const serialiseMediaTags = (file: MediaTagsFile): string =>
  serialiseLibraryFile(MEDIA_TAGS, file);
export const mergeMediaTags = (base: MediaTagsFile, mine: MediaTagsFile, theirs: MediaTagsFile) =>
  mergeLibraryFile(MEDIA_TAGS, base, mine, theirs);
export const parsePlaylists = (text: string): ParsedLibraryFile<PlaylistsFile> =>
  parseLibraryFile(PLAYLISTS, text);
export const serialisePlaylists = (file: PlaylistsFile): string =>
  serialiseLibraryFile(PLAYLISTS, file);
export const mergePlaylists = (base: PlaylistsFile, mine: PlaylistsFile, theirs: PlaylistsFile) =>
  mergeLibraryFile(PLAYLISTS, base, mine, theirs);
