import {
  languageName,
  linkOf,
  readTranslations,
  setTranslations,
  type Translation,
} from "@frontier/vault";
import { Plus, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { linkTarget } from "./linkComplete.ts";
import { Combobox, type ComboboxOption } from "./ui/Combobox.tsx";
import { IconButton } from "./ui/IconButton.tsx";
import "./Translations.css";

/** A row of the panel: a name being written may lack its language or itself for now. */
interface Row extends Translation {
  key: number;
}

/**
 * What the entry is called in other languages (stage 89): a language, a name and an optional line
 * for each. A row is written to the note once it has both a language and a name.
 */
export function Translations({
  read,
  write,
}: {
  /** The editor's text as it is now. */
  read: () => string;
  /** Changes the editor's text; false when the change could not be made. */
  write: (change: (text: string) => string) => boolean;
}) {
  const start = useMemo(() => readTranslations(read()), []);
  const next = useRef(start.items.length);
  const [rows, show] = useState<Row[]>(() => start.items.map((t, key) => ({ ...t, key })));
  // The rows as they are now, for a language whose link is worked out while a name is typed.
  const latest = useRef(rows);
  const setRows = (list: Row[]) => {
    latest.current = list;
    show(list);
  };
  const [used, setUsed] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();

  useEffect(() => {
    let live = true;
    api.languages().then(
      (r) => live && setUsed(r.languages),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);

  /** Shows the rows, and writes those that are whole when they differ from what the note has. */
  function keep(list: Row[]) {
    setRows(list);
    const whole = list.flatMap((r): Translation[] => {
      const name = r.name.trim();
      const means = r.means?.trim();
      if (!r.in || !name) return [];
      return [
        {
          in: r.in,
          name,
          ...(means ? { means } : {}),
          ...(r.extra ? { extra: r.extra } : {}),
        },
      ];
    });
    write((text) =>
      JSON.stringify(readTranslations(text).items.map(ordered)) ===
      JSON.stringify(whole.map(ordered))
        ? text
        : setTranslations(text, whole),
    );
  }
  const change = (key: number, part: Partial<Translation>) =>
    latest.current.map((r) => (r.key === key ? { ...r, ...part } : r));
  /** Focuses a part of a row once it is drawn. */
  const focus = (selector: string) =>
    window.setTimeout(() => box.current?.querySelector<HTMLElement>(selector)?.focus());

  function add() {
    const key = next.current++;
    setRows([...latest.current, { key, in: "", name: "" }]);
    focus(`[data-row="${key}"] [role="combobox"]`);
  }
  function remove(key: number) {
    keep(latest.current.filter((r) => r.key !== key));
    focus(".translations-add");
  }

  return (
    <div className="translations" role="group" aria-labelledby={heading} ref={box}>
      <span id={heading} className="translations-title">
        In other languages
      </span>
      {start.problems.length > 0 ? (
        <p className="error">
          The names in other languages cannot be read. Correct `translations` in the text first.
        </p>
      ) : (
        <>
          {rows.length === 0 && (
            <p className="muted translations-none">
              What this is called in the languages of your world, or in any other.
            </p>
          )}
          {rows.map((r) => (
            <div className="translation" data-row={r.key} key={r.key}>
              <LanguageCombobox
                value={r.in}
                used={used}
                onChange={(language) => keep(change(r.key, { in: language }))}
                focusAfterChoice={() => focus(`[data-row="${r.key}"] .translation-name`)}
              />
              <input
                type="text"
                dir="auto"
                className="translation-name"
                aria-label="Name in this language"
                placeholder="Name"
                value={r.name}
                onChange={(e) => setRows(change(r.key, { name: e.target.value }))}
                onBlur={() => keep(latest.current)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") keep(latest.current);
                }}
              />
              <IconButton icon={X} label="Remove this name" onClick={() => remove(r.key)} />
              <input
                type="text"
                dir="auto"
                className="translation-means"
                aria-label="Meaning, or how it is said"
                placeholder="Meaning, or how it is said (optional)"
                value={r.means ?? ""}
                onChange={(e) => setRows(change(r.key, { means: e.target.value }))}
                onBlur={() => keep(latest.current)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") keep(latest.current);
                }}
              />
            </div>
          ))}
          <button type="button" className="quiet translations-add" onClick={add}>
            <Plus size={14} aria-hidden="true" /> Add a name
          </button>
        </>
      )}
    </div>
  );
}

const ordered = (t: Translation) => [t.in, t.name, t.means ?? "", t.extra ?? {}];

/**
 * Chooses a language by typing: the languages names are in already, then entries, then the typed
 * word as it is, for a language with no entry.
 */
function LanguageCombobox({
  value,
  used,
  onChange,
  focusAfterChoice,
}: {
  value: string;
  used: string[];
  onChange: (language: string) => void;
  focusAfterChoice: () => void;
}) {
  const label = useId();
  const [query, setQuery] = useState("");
  /** The entries found, and the words they were found for: an older answer is not offered on. */
  const [found, setFound] = useState<{
    query: string;
    entries: { path: string; title: string; folder: string | null }[];
  }>({ query: "", entries: [] });
  const wanted = query.trim();

  useEffect(() => {
    if (!wanted) {
      setFound({ query: "", entries: [] });
      return;
    }
    let live = true;
    const wait = window.setTimeout(() => {
      api.names(wanted).then(
        ({ results }) => {
          if (!live) return;
          const byPath = new Map(results.map((r) => [r.path, r]));
          setFound({
            query: wanted,
            entries: [...byPath.values()].slice(0, 30).map((r) => ({
              path: r.path,
              title: r.title,
              folder: r.shared ? r.path.split("/").slice(0, -1).join("/") : null,
            })),
          });
        },
        // With no answer the typed word can still be used.
        () => live && setFound({ query: wanted, entries: [] }),
      );
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(wait);
    };
  }, [wanted]);

  const options = useMemo<ComboboxOption[]>(() => {
    const languages = value && !used.includes(value) ? [value, ...used] : used;
    const out = languages
      .map((l) => ({ value: l, label: languageName(l), group: "Languages in use" }))
      .filter((o) => o.label.toLowerCase().includes(wanted.toLowerCase()));
    const taken = new Set(
      out.filter((o) => linkOf(o.value) !== null).map((o) => o.label.toLowerCase()),
    );
    for (const e of found.entries) {
      if (taken.has(e.title.toLowerCase()) && !e.folder) continue;
      out.push({
        value: `entry:${e.path}`,
        label: e.folder ? `${e.title} (${e.folder})` : e.title,
        group: "Entries",
      });
    }
    return out;
  }, [used, value, found, wanted]);

  return (
    <div className="translation-language">
      <span id={label} hidden>
        Language
      </span>
      <Combobox
        labelledBy={label}
        options={options}
        value={value}
        placeholder="Language"
        findLabel="Find or type a language"
        empty={wanted ? "Looking…" : "Type a language."}
        onSearch={setQuery}
        focusAfterChoice={focusAfterChoice}
        onChange={(chosen) => {
          if (!chosen.startsWith("entry:")) return onChange(chosen);
          const entry = found.entries.find((e) => `entry:${e.path}` === chosen);
          if (entry) {
            void linkTarget(entry.path, entry.title).then((to) => onChange(`[[${to}]]`));
          }
        }}
        {...(found.query === wanted
          ? {
              create: {
                label: (typed: string) => `Use “${typed}”, with no entry`,
                onCreate: onChange,
                last: true,
              },
            }
          : {})}
      />
    </div>
  );
}
