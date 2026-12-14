/**
 * A file's tags as chips, with a field that finds a tag or makes one (stage 73). Type, ↑/↓ to
 * choose, Enter to add; Backspace in an empty field takes off the last tag.
 */
import { cleanTag } from "@frontier/schema";
import { X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import "./media.css";

export function TagEditor({
  tags,
  all,
  onChange,
  readOnly = false,
}: {
  tags: string[];
  /** Every tag in the library, with its count, to choose from. */
  all: [string, number][];
  onChange: (tags: string[]) => void;
  readOnly?: boolean;
}) {
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const clean = cleanTag(typed);
  const options = useMemo(() => {
    const found = all
      .filter(([t]) => !tags.includes(t) && (!clean || t.includes(clean)))
      .slice(0, 8)
      .map(([t, n]) => ({ tag: t, label: `#${t}`, count: n as number | null }));
    if (clean && !tags.includes(clean) && !all.some(([t]) => t === clean)) {
      found.push({ tag: clean, label: `Make tag “${clean}”`, count: null });
    }
    return found;
  }, [all, tags, clean]);

  const add = (tag: string) => {
    if (!tags.includes(tag)) onChange([...tags, tag]);
    setTyped("");
    setActive(0);
  };

  if (readOnly) {
    return tags.length ? (
      <ul className="media-chips">
        {tags.map((t) => (
          <li key={t} className="media-chip">
            #{t}
          </li>
        ))}
      </ul>
    ) : (
      <p className="muted">No tags.</p>
    );
  }

  return (
    <div className="tag-editor">
      <ul className="media-chips">
        {tags.map((t) => (
          <li key={t} className="media-chip is-on">
            #{t}
            <button
              type="button"
              aria-label={`Take off the tag ${t}`}
              onClick={() => onChange(tags.filter((x) => x !== t))}
            >
              <X size={12} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <input
        type="text"
        role="combobox"
        aria-label="Add a tag"
        aria-expanded={open && options.length > 0}
        aria-controls={list}
        aria-activedescendant={open && options[active] ? `${list}-${active}` : undefined}
        aria-autocomplete="list"
        placeholder={tags.length ? "Add a tag" : "Add tags, such as harbour"}
        value={typed}
        maxLength={40}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setTyped(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            const pick = options[active]?.tag ?? clean;
            if (pick) add(pick);
          } else if (e.key === "Backspace" && typed === "" && tags.length) {
            onChange(tags.slice(0, -1));
          } else if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open && options.length > 0 && (
        <ul className="tag-options" role="listbox" id={list}>
          {options.map((o, i) => (
            <li
              key={o.tag + (o.count === null ? "+" : "")}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : ""}
              // Chosen before the field loses the focus.
              onMouseDown={(e) => {
                e.preventDefault();
                add(o.tag);
              }}
            >
              {o.label}
              {o.count !== null && <span className="muted">{o.count}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
