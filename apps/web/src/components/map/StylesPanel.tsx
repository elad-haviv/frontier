import { type MapFeature, type MapStyle, PLAIN_LOOK, STARTER_STYLES } from "@frontier/schema";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  Pencil,
  Plus,
  TextCursorInput,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { freshName, stylesFor } from "../../map/mapStyles.ts";
import { useMapStyles } from "../../map/useMapStyles.ts";
import { newItemId } from "../../map/viewUrl.ts";
import { useDialogs } from "../Dialogs.tsx";
import { Icon } from "../ui/Icon.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { Tip } from "../ui/Tip.tsx";
import { Menu, MenuItem } from "../ui/Menu.tsx";
import { useToast } from "../ui/Toast.tsx";
import { BiomesSection } from "./BiomesSection.tsx";
import { nameProblem, StyleForm } from "./StyleForm.tsx";
import { StyleSample } from "./StyleSample.tsx";
import "./StylesPanel.css";

/** A new style of a kind, in the plain look and its layer's colour. */
function newStyle(styles: MapStyle[], kind: MapStyle["for"]): MapStyle {
  const plain = PLAIN_LOOK[kind];
  return {
    id: newItemId(),
    name: freshName(styles, kind),
    for: kind,
    color: null,
    width: plain.width,
    dash: plain.dash,
    ...(kind === "zone" ? { fill: PLAIN_LOOK.zone.fill } : {}),
  };
}

/** "2 paths" or "1 zone": how many of this map's features use a style. */
const usedBy = (n: number, kind: MapStyle["for"]) => `${n} ${kind}${n === 1 ? "" : "s"}`;

/**
 * The Styles tab, while editing a map (stage 53, docs/designs/stage-50-53-map-editor.md): the
 * library's path styles, then its zone styles, each a short row with a sample, its name and how
 * many of this map's features use it. A click on a row opens the style on its own page in the tab;
 * "⋯" keeps Edit, Rename, Duplicate and Delete. Pointing at a row lights up what uses the style on
 * the map. Every change goes into the save queue at once, so every open map shows it. There is no
 * undo of its own: a change is taken back by changing it again, a delete by the toast's Undo.
 */
export function StylesPanel({
  open: openGiven,
  onOpen,
  features = [],
  onPoint,
}: {
  /** The style whose page is open, as the page keeps it. */
  open?: string | null;
  onOpen?: (id: string | null) => void;
  /** This map's features, to count what uses each style. */
  features?: readonly MapFeature[];
  /** The style pointed at in the list, to light up on the map; null when none. */
  onPoint?: (id: string | null) => void;
}) {
  const { styles, ready, error, change } = useMapStyles();
  const toast = useToast();
  const dialogs = useDialogs();
  const [openHere, setOpenHere] = useState<string | null>(null);
  const open = openGiven === undefined ? openHere : openGiven;
  const setOpen = (id: string | null) => {
    setOpenHere(id);
    onOpen?.(id);
    onPoint?.(null);
  };
  const [problem, setProblem] = useState<string | null>(null);
  const [biomesOpen, setBiomesOpen] = useState(false);
  const uses = new Map<string, number>();
  for (const f of features) {
    const id = (f as { style?: string }).style;
    if (id) uses.set(id, (uses.get(id) ?? 0) + 1);
  }

  const replace = (next: MapStyle) =>
    void change((f) => ({ ...f, styles: f.styles.map((s) => (s.id === next.id ? next : s)) }));

  const add = (kind: MapStyle["for"]) => {
    const made = newStyle(styles, kind);
    void change((f) => ({ ...f, styles: [...f.styles, made] }));
    setOpen(made.id);
  };

  const duplicate = (style: MapStyle) => {
    const copy: MapStyle = { ...style, id: newItemId(), name: copyName(styles, style) };
    void change((f) => {
      const at = f.styles.findIndex((s) => s.id === style.id);
      const list = [...f.styles];
      list.splice(at + 1, 0, copy);
      return { ...f, styles: list };
    });
    setOpen(copy.id);
  };

  const remove = (style: MapStyle) => {
    const at = styles.findIndex((s) => s.id === style.id);
    void change((f) => ({ ...f, styles: f.styles.filter((s) => s.id !== style.id) }));
    if (open === style.id) setOpen(null);
    toast({
      message: `Deleted the style ${style.name}`,
      action: {
        label: "Undo",
        // Back where it was, as it was, unless it has come back some other way.
        run: () =>
          void change((f) => {
            if (f.styles.some((s) => s.id === style.id)) return f;
            const list = [...f.styles];
            list.splice(Math.min(at, list.length), 0, style);
            return { ...f, styles: list };
          }),
      },
    });
  };

  const rename = async (style: MapStyle) => {
    const name = await dialogs.prompt({
      title: `Rename ${style.name}`,
      label: "Name",
      initial: style.name,
      action: "Rename",
    });
    if (name === null || name === style.name) return;
    const wrong = nameProblem(styles, style, name);
    setProblem(wrong);
    if (!wrong) replace({ ...style, name: name.trim() });
  };

  if (!ready) {
    return (
      <aside className="styles-panel" aria-label="Path and zone styles">
        <p className={error ? "error" : "muted"}>{error ?? "Reading the styles…"}</p>
      </aside>
    );
  }

  const more = (style: MapStyle) => (
    <Menu label={`More for ${style.name}`} className="plain row-more">
      <MenuItem icon={Pencil} onSelect={() => setOpen(style.id)}>
        Edit
      </MenuItem>
      <MenuItem icon={TextCursorInput} onSelect={() => void rename(style)}>
        Rename
      </MenuItem>
      <MenuItem icon={Copy} onSelect={() => duplicate(style)}>
        Duplicate
      </MenuItem>
      <MenuItem icon={Trash2} danger onSelect={() => remove(style)}>
        Delete
      </MenuItem>
    </Menu>
  );

  // One style on its own page: ‹ back, a large sample, what uses it, and its form.
  const editing = styles.find((s) => s.id === open);
  if (editing) {
    const n = uses.get(editing.id) ?? 0;
    return (
      <aside className="styles-panel is-page" aria-label="Path and zone styles">
        <div className="style-page-head">
          <IconButton
            label="Back to the styles"
            icon={ChevronLeft}
            className="plain"
            onClick={() => setOpen(null)}
          />
          <span className="muted">Styles ›</span>
          <b className="style-page-name">{editing.name}</b>
          {more(editing)}
        </div>
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
        <div className="style-page-sample">
          <StyleSample style={editing} width={292} height={64} />
        </div>
        <p className="muted style-page-uses">
          {n === 0
            ? "Nothing on this map uses it"
            : `Used by ${usedBy(n, editing.for)} on this map`}{" "}
          · kept for the whole library
        </p>
        <StyleForm
          style={editing}
          styles={styles}
          onChange={replace}
          onDone={() => setOpen(null)}
        />
      </aside>
    );
  }

  const list = (kind: MapStyle["for"]) => {
    const own = stylesFor(styles, kind);
    const label = kind === "path" ? "Path styles" : "Zone styles";
    return (
      <section aria-label={label}>
        <div className="styles-head">
          <h3>
            {kind === "path" ? "Paths" : "Zones"} <span className="styles-count">{own.length}</span>
          </h3>
          <IconButton
            label={kind === "path" ? "Add a path style" : "Add a zone style"}
            icon={Plus}
            size="sm"
            className="plain"
            onClick={() => add(kind)}
          />
        </div>
        {own.length === 0 && <p className="muted">No {kind} styles yet.</p>}
        <ul onMouseLeave={() => onPoint?.(null)}>
          {own.map((style) => {
            const n = uses.get(style.id) ?? 0;
            return (
              <li key={style.id} onMouseEnter={() => onPoint?.(n ? style.id : null)}>
                <span className="style-row">
                  <button
                    type="button"
                    className="style-open"
                    aria-label={`Edit ${style.name}`}
                    onClick={() => setOpen(style.id)}
                    onFocus={() => onPoint?.(n ? style.id : null)}
                    onBlur={() => onPoint?.(null)}
                  >
                    <StyleSample style={style} />
                    <span className="style-name">{style.name}</span>
                    {n > 0 && <span className="style-uses">{usedBy(n, kind)}</span>}
                  </button>
                  {more(style)}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <aside className="styles-panel" aria-label="Path and zone styles">
      <p className="muted styles-intro">For the whole library: a change shows on every map.</p>
      {error && <p className="error">{error}</p>}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {list("path")}
      {list("zone")}
      {styles.length === 0 && (
        <p className="change-actions">
          <button
            type="button"
            className="quiet"
            onClick={() => void change((f) => ({ ...f, styles: [...f.styles, ...STARTER_STYLES] }))}
          >
            Add the usual styles
          </button>
        </p>
      )}
      <section className="styles-biomes" aria-label="Biomes">
        <div className="styles-head">
          <button
            type="button"
            className="styles-fold"
            aria-expanded={biomesOpen}
            onClick={() => setBiomesOpen(!biomesOpen)}
          >
            <Icon icon={biomesOpen ? ChevronDown : ChevronRight} size="sm" />
            <h3>Biomes</h3>
          </button>
          <Tip label="A zone's biome gives it meaning (route speeds, rivers, Explore's words) and draws its pattern over the zone's own colour.">
            <span className="styles-about" tabIndex={0} aria-label="About biomes">
              <Icon icon={CircleHelp} size="sm" />
            </span>
          </Tip>
        </div>
        {biomesOpen && (
          <BiomesSection
            styles={styles}
            onAddStyles={(add) =>
              void change((f) => ({
                ...f,
                styles: [...f.styles, ...add.filter((s) => !f.styles.some((x) => x.id === s.id))],
              }))
            }
          />
        )}
      </section>
    </aside>
  );
}

/** "River copy", then "River copy 2", …: a name no style of its kind has. */
function copyName(styles: readonly MapStyle[], style: MapStyle): string {
  const taken = new Set(stylesFor(styles, style.for).map((s) => s.name.toLocaleLowerCase()));
  let n = 1;
  const name = () => (n === 1 ? `${style.name} copy` : `${style.name} copy ${n}`);
  while (taken.has(name().toLocaleLowerCase())) n++;
  return name();
}
