import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { RelationsResponse, TreesFile } from "@frontier/schema";
import { api, ApiFailure } from "../../api.ts";
import { makeEntry, newEntryText } from "../../map/featureEntry.ts";
import { addTie, type AddWhere, addTitle, wordFor } from "../../trees/data.ts";
import { above, below, type Graph, kindNamed, partners, title } from "../../trees/model.ts";
import { useToast } from "../ui/Toast.tsx";

interface Option {
  kind: "entry" | "new" | "name";
  label: string;
  note: string;
  path?: string;
}

const folderOf = (path: string) => path.split("/").slice(0, -1).join("/");

/**
 * Adds a tie to the selected card: a parent, a child or a partner (or, in other trees, what is
 * above or below). Pick an entry, make a new one, or keep just a name. The tie is kept in this
 * tree only (stage 63); no entry is changed by it.
 */
export function AddPicker({
  g,
  response,
  treeId,
  treeName,
  change,
  kindName,
  where,
  from,
  anchor,
  phone,
  onDone,
  onClose,
}: {
  g: Graph;
  response: Pick<RelationsResponse, "kinds">;
  treeId: string;
  treeName: string;
  change: (fn: (file: TreesFile) => TreesFile) => Promise<void>;
  kindName: string;
  where: AddWhere;
  from: string;
  anchor: DOMRect | null;
  phone: boolean;
  onDone: (key: string) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ path: string; title: string }[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kind = kindNamed(g, kindName);
  const k = kind?.name ?? kindName;
  const ps = where === "down" && kind?.family ? partners(g, from) : [];
  const [withWho, setWith] = useState<string | null>(ps.length ? ps[ps.length - 1]! : null);
  const name = title(g, from);
  const heading = addTitle(g, k, where, name);

  // Whatever would make a loop is left out: the card itself, those above it and those below.
  const near = useMemo(() => {
    const s = new Set<string>([from, ...above(g, from, k).keys(), ...below(g, from, k)]);
    if (where === "pair") partners(g, from).forEach((p) => s.add(p));
    return s;
  }, [g, from, k, where]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    let live = true;
    const wanted = q.trim();
    const wait = window.setTimeout(
      () =>
        api.names(wanted).then(
          (r) => {
            if (!live) return;
            const seen = new Set<string>();
            const rows: { path: string; title: string }[] = [];
            for (const row of r.results) {
              if (seen.has(row.path) || near.has(row.path)) continue;
              seen.add(row.path);
              rows.push({ path: row.path, title: row.title });
              if (rows.length >= 8) break;
            }
            setFound(rows);
          },
          () => undefined,
        ),
      wanted ? 150 : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(wait);
    };
  }, [q, near]);

  const typed = q.trim();
  const options: Option[] = found.map((f) => ({
    kind: "entry" as const,
    label: f.title,
    note: folderOf(f.path),
    path: f.path,
  }));
  if (typed && !found.some((f) => f.title.toLowerCase() === typed.toLowerCase())) {
    options.push({
      kind: "new",
      label: `New entry “${typed}”`,
      note: `in ${folderOf(from) || "the library"}`,
    });
    options.push({ kind: "name", label: "Just the name, no entry yet", note: "a dashed card" });
  }

  async function choose(o: Option | undefined) {
    if (!o || busy) return;
    setBusy(true);
    setError(null);
    const what = wordFor(g, k, where);
    try {
      let key = o.kind === "entry" ? o.path! : `?${typed}`;
      if (o.kind === "new") {
        const folder = folderOf(from.startsWith("?") ? "" : from);
        const clean = typed.replace(/[[\]|#^\\/:"*?<>]/g, "").trim();
        if (!clean) throw new Error("The new entry needs a name.");
        key = folder ? `${folder}/${clean}.md` : `${clean}.md`;
        await makeEntry(key, newEntryText(key, "", null));
      }
      await addTie(change, response, treeId, what, from, key, { with: withWho });
      const shown = o.kind === "entry" ? o.label : typed;
      const also = withWho ? `, with ${title(g, withWho)}` : "";
      const after =
        o.kind === "name"
          ? " The name has no entry yet."
          : o.kind === "new"
            ? ` New entry “${typed}” made.`
            : "";
      toast({
        message: `Added to ${treeName}: ${name}, ${what} ${shown}${also}.${after} No entry was changed.`,
      });
      onDone(key);
    } catch (err) {
      setError(
        err instanceof ApiFailure || err instanceof Error ? err.message : "It could not be saved.",
      );
      setBusy(false);
    }
  }

  const style =
    phone || !anchor
      ? undefined
      : {
          left: Math.min(
            Math.max(anchor.left + anchor.width / 2 - 160, 8),
            window.innerWidth - 330,
          ),
          ...(where === "up"
            ? { bottom: Math.max(window.innerHeight - anchor.top + 8, 8) }
            : { top: Math.min(anchor.bottom + 8, window.innerHeight - 340) }),
        };

  return (
    <>
      {phone && <div className="tr-scrim" onClick={onClose} />}
      <div
        className={`tr-pop${phone ? " is-sheet" : ""}`}
        role="dialog"
        aria-labelledby={`${id}-t`}
        style={style}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <h3 id={`${id}-t`}>{heading}</h3>
        {ps.length > 0 && (
          <div className="tr-with" role="group" aria-label="The other parent">
            <span>With:</span>
            {ps.map((p) => (
              <button
                key={p}
                type="button"
                className="tr-chip-btn"
                aria-pressed={withWho === p}
                onClick={() => setWith(p)}
              >
                {title(g, p)}
              </button>
            ))}
            <button
              type="button"
              className="tr-chip-btn"
              aria-pressed={withWho === null}
              onClick={() => setWith(null)}
            >
              no one shown
            </button>
          </div>
        )}
        <input
          ref={input}
          type="text"
          value={q}
          placeholder="Type a name, or pick an entry"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={options[active] ? `${id}-o${active}` : undefined}
          autoComplete="off"
          disabled={busy}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(options.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              void choose(options[active]);
            }
          }}
        />
        <ul className="tr-options" role="listbox" id={`${id}-list`} aria-label="Choices">
          {options.map((o, i) => (
            <li
              key={`${o.kind}${o.path ?? i}`}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={i === active}
              className={`${i === active ? "is-active" : ""}${o.kind === "new" ? " is-first-new" : ""}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => void choose(o)}
            >
              <span>{o.label}</span>
              <small>{o.note}</small>
            </li>
          ))}
          {options.length === 0 && (
            <li className="tr-none">{typed ? "No entry has that name." : "Type a name."}</li>
          )}
        </ul>
        {error && (
          <p className="tr-error" role="alert">
            {error}
          </p>
        )}
        <p className="tr-hint">Kept in this tree only. ↑↓ to choose, Enter to add, Esc to close.</p>
      </div>
    </>
  );
}
