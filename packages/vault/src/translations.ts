/**
 * Stage 89: what an entry is called in other languages. The names live in the frontmatter as a
 * `translations` list, each with the language it is in: a link to the language's own entry, or a
 * plain word for a language with none.
 */
import {
  readFrontmatter,
  removeFrontmatterKey,
  setFrontmatterKey,
  splitFrontmatter,
} from "./frontmatter.js";
import { linkOf } from "./properties.js";

export const TRANSLATIONS_KEY = "translations";

/** The type that says an entry is a language; entries of it are offered as the language of a name. */
export const LANGUAGE_TYPE = "language";

export interface Translation {
  /** The language: "[[Common Nirani]]" for an entry, or a word such as "Hebrew". */
  in: string;
  name: string;
  /** What the name means, or how it is said. */
  means?: string;
  /** Other keys the item carries. They are kept as they are and not read. */
  extra?: Record<string, unknown>;
}

export interface TranslationsRead {
  items: Translation[];
  /** Items that are present and cannot be read, in words for the author. */
  problems: string[];
}

/** A value as one line of text; null when it is not text or a number, or is empty. */
function textOf(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

/** The language as written. `[[Name]]` without quotes is a list in a list to YAML; it is read as the link it looks like. */
function languageOf(value: unknown): string | null {
  if (Array.isArray(value) && value.length === 1) {
    const inner: unknown = value[0];
    if (Array.isArray(inner) && inner.length === 1) {
      const name = textOf(inner[0]);
      return name && `[[${name}]]`;
    }
  }
  return textOf(value);
}

/** Reads the names an entry has in other languages. Never throws. */
export function readTranslations(text: string): TranslationsRead {
  const out: TranslationsRead = { items: [], problems: [] };
  const raw = readFrontmatter(text).data?.[TRANSLATIONS_KEY];
  if (raw === undefined || raw === null) return out;
  if (!Array.isArray(raw)) {
    out.problems.push("`translations` is not a list.");
    return out;
  }
  raw.forEach((item: unknown, i) => {
    const record =
      typeof item === "object" && item !== null && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : {};
    const { in: language, name, means, ...extra } = record;
    const inLanguage = languageOf(language);
    const called = textOf(name);
    if (inLanguage === null || called === null) {
      const lacks = inLanguage === null ? "in" : "name";
      out.problems.push(`Item ${i + 1} of \`translations\` has no \`${lacks}\`.`);
      return;
    }
    const said = textOf(means);
    // A meaning that is not text is kept with the item's other keys, so a save does not lose it.
    if (said === null && means !== undefined && means !== null && means !== "")
      extra["means"] = means;
    out.items.push({
      in: inLanguage,
      name: called,
      ...(said ? { means: said } : {}),
      ...(Object.keys(extra).length > 0 ? { extra } : {}),
    });
  });
  return out;
}

/**
 * Writes the names in other languages, changing no other key; an empty list removes the key.
 * Items the reader could not read are not written back, so callers refuse to write while
 * `readTranslations` reports a problem.
 */
export function setTranslations(text: string, items: Translation[]): string {
  if (items.length === 0) return removeFrontmatterKey(text, TRANSLATIONS_KEY);
  return setFrontmatterKey(
    text,
    TRANSLATIONS_KEY,
    items.map((t) => ({
      in: t.in,
      name: t.name,
      ...(t.means ? { means: t.means } : {}),
      ...t.extra,
    })),
  );
}

/** What a language shows as: the words of its link, or the word itself. */
export function languageName(language: string): string {
  const link = linkOf(language);
  if (link === null) return language;
  const bar = link.indexOf("|");
  return bar === -1 ? (link.split("/").pop() ?? link) : link.slice(bar + 1);
}

/** An entry's other names and its names in other languages, each once. */
export function withTranslatedNames(
  aliases: readonly string[],
  translations: readonly Translation[],
): string[] {
  const out = [...aliases];
  const seen = new Set(out.map((a) => a.toLowerCase()));
  for (const { name } of translations) {
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

/** The languages of an entry's names, by the name in lower case, for a list that says which matched. */
export function languagesByName(translations: readonly Translation[]): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const t of translations) out[t.name.toLowerCase()] ??= languageName(t.in);
  return out;
}

/** Whether a link starting at `offset` is the language of a translation, not a link of the author's prose. */
export function isLanguageLink(
  text: string,
  link: { start: number; raw: string },
  translations: readonly Translation[],
): boolean {
  if (translations.length === 0) return false;
  const { frontmatter } = splitFrontmatter(text);
  if (frontmatter === null || link.start >= frontmatter.length) return false;
  if (!translations.some((t) => t.in === link.raw)) return false;
  // The last key above the link that starts its line says which property the link is in.
  const keys = [...frontmatter.slice(0, link.start).matchAll(/^([^\s#:-][^:\n]*):/gm)];
  return keys.at(-1)?.[1]?.replace(/^["']|["']$/g, "") === TRANSLATIONS_KEY;
}
