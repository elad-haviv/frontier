import { chronicleIdOf, libraryFileOf, mapIdOf, type UnpublishedResponse } from "@frontier/schema";

type Draft = Pick<UnpublishedResponse["drafts"][number], "path" | "text" | "mainText">;

/** The title a map or a chronicle carries in its file, or null. */
function titleIn(text: string | null): string | null {
  try {
    const { title } = JSON.parse(text ?? "") as { title?: unknown };
    return typeof title === "string" && title.trim() ? title.trim() : null;
  } catch {
    return null;
  }
}

/**
 * What a change is called, and where it is, for a heading and for the line of its version: the
 * entry's name and its folder, a map's or a chronicle's title, or what a library file holds.
 */
export function changeName(d: Draft): { name: string; where: string } {
  const library = libraryFileOf(d.path);
  if (library) return { name: library.label, where: "" };
  const kind = mapIdOf(d.path) ? "Map" : chronicleIdOf(d.path) ? "Chronicle" : null;
  const title = kind && (titleIn(d.text) ?? titleIn(d.mainText));
  if (kind && title) return { name: title, where: kind };
  const cut = d.path.lastIndexOf("/");
  return {
    name: d.path.slice(cut + 1).replace(/\.md$/i, ""),
    where: cut < 0 ? "" : d.path.slice(0, cut),
  };
}
