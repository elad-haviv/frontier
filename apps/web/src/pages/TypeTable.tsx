import { TYPES, type TypeTableResponse } from "@frontier/schema";
import { ChevronDown, CloudOff, Plus, Search, Table2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiFailure, editUrl, entryUrl, typeUrl } from "../api.ts";
import { NewEntry } from "../components/NewEntry.tsx";
import { whenStored } from "../components/OfflineCopy.tsx";
import { useReadAgain } from "../components/OfflineCopy.tsx";
import { useRole } from "../components/projectContext.ts";
import { usePhone } from "../components/Shell.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuLink } from "../components/ui/Menu.tsx";
import { Problem } from "../components/ui/Problem.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { useScope, useShortcut } from "../keys.ts";
import { Link, useNavigate } from "../nav.tsx";
import { entriesOnDevice, servedFromDevice } from "../offline/copy.ts";
import { useLibraryFile } from "../sync/libraryFile.ts";
import { useConnection } from "../sync/connection.ts";
import { type Async, useAsync } from "../useAsync.ts";
import { CellEditor, CellView } from "./typeTable/Cells.tsx";
import { ColumnsButton } from "./typeTable/Columns.tsx";
import {
  BY_NAME,
  choose,
  type Column,
  columnLabel,
  countOf,
  filterRows,
  FOLDER,
  isShown,
  nextSort,
  pluralOf,
  readChoice,
  type Row,
  saveChoice,
  type Sort,
  sortRows,
  stepSort,
  UNREADABLE,
  valueOf,
  withValue,
  writeCell,
} from "./typeTable/model.ts";
import { Cards, EntrySheet } from "./typeTable/Phone.tsx";
import { changeEntry } from "./typeTable/save.ts";
import "./TypeTable.css";

/** The height of a row, for drawing only the rows in view. */
const ROW = 40;
/** Rows drawn above and below the ones in view. */
const SPARE = 12;

/**
 * A type's entries as a table (stage 36): one row per entry, one column per property of the type,
 * its usual dates, and the folder. Sorted by a heading, narrowed by Find and by "Show only: no …
 * yet"; a writer changes a cell in place and the change is kept with the entry's unsaved changes.
 * On a phone, a card per entry and a sheet to change it.
 */
export function TypeTablePage() {
  const { name = "" } = useParams();
  const typesFile = useLibraryFile(TYPES);
  const types = typesFile.value?.types ?? null;
  const counts = useAsync(() => api.schema(), "schema");
  const [attempt, setAttempt] = useState(0);
  const table = useAsync(() => api.typeTable(name), `type-table:${name}:${attempt}`);
  const at = table.state === "ready" ? servedFromDevice(table.value) : null;
  useReadAgain(at, `/api/types/${encodeURIComponent(name)}/entries`, () =>
    setAttempt((n) => n + 1),
  );

  const typeName = table.state === "ready" ? table.value.type : name;
  const missingType =
    table.state === "failed" && table.error.status === 404 ? table.error.message : null;

  // The list of types, with their counts and how many properties each has, to switch to another.
  const others = (types ?? []).map((t) => ({
    name: t.name,
    entries: counts.state === "ready" ? (counts.value.counts.types[t.name] ?? 0) : null,
    props: t.props.length,
  }));

  if (types !== null && types.length === 0) {
    return (
      <article className="entry wide type-table-page">
        <div className="tt-empty-state">
          <span className="tt-drawing" aria-hidden="true">
            <Icon icon={Table2} size="lg" />
          </span>
          <h1>No types yet</h1>
          <p>
            A type says what an entry is, a person or a place, and gives its entries properties to
            fill. Its entries can then be seen side by side here.
          </p>
          <Link to="/settings/types" className="tt-button primary">
            Make a type in Settings
          </Link>
        </div>
      </article>
    );
  }

  if (missingType) {
    return (
      <article className="entry wide type-table-page">
        <div className="tt-empty-state">
          <h1>There is no type “{name}”</h1>
          <p>It may have been renamed or deleted. These are the types there are:</p>
          <ul className="tt-type-list">
            {others.map((t) => (
              <li key={t.name}>
                <Link to={typeUrl(t.name)}>{t.name}</Link>
                {t.entries !== null && (
                  <span className="muted"> · {countOf("entry", t.entries)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </article>
    );
  }

  return (
    <TypeTableBody
      key={typeName}
      typeName={typeName}
      table={table}
      offlineAt={at}
      others={others}
      onRetry={() => {
        table.retry();
        counts.retry();
      }}
    />
  );
}

interface Other {
  name: string;
  entries: number | null;
  props: number;
}

function TypeTableBody({
  typeName,
  table,
  offlineAt,
  others,
  onRetry,
}: {
  typeName: string;
  table: Async<TypeTableResponse>;
  offlineAt: number | null;
  others: Other[];
  onRetry: () => void;
}) {
  const { canWrite, isOwner } = useRole();
  const phone = usePhone();
  const navigate = useNavigate();
  const toast = useToast();
  const online = useConnection().state === "online";
  const [choice, setChoice] = useState(() => readChoice(typeName));
  const [query, setQuery] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>(BY_NAME);
  /** Rows changed here since the table was read: what was written shows at once. */
  const [changed, setChanged] = useState<Map<string, Row>>(new Map());
  const [making, setMaking] = useState(false);
  const [sheet, setSheet] = useState<string | null>(null);
  const find = useRef<HTMLInputElement>(null);

  const data = table.state === "ready" ? table.value : null;
  useEffect(() => setChanged(new Map()), [data]);
  const columns = data?.columns ?? [];
  const shownColumns = columns.filter((c) => isShown(c, choice));
  const allRows = useMemo(
    () => (data?.rows ?? []).map((r) => changed.get(r.path) ?? r),
    [data, changed],
  );
  const rows = useMemo(
    () => sortRows(filterRows(allRows, shownColumns, query, missing), shownColumns, sort),
    [allRows, shownColumns.map((c) => c.key).join("\n"), query, missing, sort],
  );

  // Offline, only the entries this device keeps can be changed: the queue needs their text.
  const [held, setHeld] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (offlineAt === null || !data) {
      setHeld(null);
      return;
    }
    let live = true;
    void entriesOnDevice(data.rows.map((r) => r.path)).then((s) => live && setHeld(s));
    return () => {
      live = false;
    };
  }, [offlineAt, data]);
  const away = useMemo(
    () => new Set(held ? allRows.filter((r) => !held.has(r.path)).map((r) => r.path) : []),
    [held, allRows],
  );

  /** Why a row cannot be changed here, or null when it can. */
  const lockOf = (row: Row): string | null => {
    if (!canWrite) return "";
    if (row.unreadable) return UNREADABLE;
    if (row.readOnly) return "This file is read-only.";
    if (away.has(row.path))
      return "This entry is not on this device. It can be changed when you are connected.";
    return null;
  };

  function show(col: Column, on: boolean) {
    const next = choose(choice, col, on);
    setChoice(next);
    saveChoice(typeName, next);
    if (!on) setMissing((m) => m.filter((k) => k !== col.key));
  }

  /** Writes one cell through the save queue, into the entry's unsaved changes. */
  async function keep(row: Row, col: Column, input: string | boolean | string[]) {
    let value: unknown;
    try {
      value = valueOf(col, input);
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "That value cannot be written." });
      return;
    }
    try {
      const made = await changeEntry(row.path, (text) => writeCell(text, col, value));
      if (!made) return;
      setChanged((m) => new Map(m).set(row.path, withValue(m.get(row.path) ?? row, col, value)));
      toast({ message: "Kept with your unsaved changes." });
    } catch (err) {
      toast({
        message:
          err instanceof ApiFailure || err instanceof Error
            ? err.message
            : "The change could not be kept.",
      });
    }
  }

  useScope("typeTable");
  useShortcut("typeTable.find", () => {
    if (!find.current) return false;
    find.current.focus();
  });

  const type = typeName;
  const many = pluralOf(type);
  const folders = data?.folders ?? [];
  const sheetRow = sheet ? allRows.find((r) => r.path === sheet) : undefined;
  const noProps = data !== null && columns.every((c) => c.from === "own");

  const heading = (
    <Menu
      label={`Switch to another type`}
      align="start"
      trigger={
        <button
          type="button"
          className="tt-type-switch"
          aria-label={`${type}: switch to another type`}
        >
          {type}
          <Icon icon={ChevronDown} size="sm" />
        </button>
      }
    >
      {others.map((t) => (
        <MenuLink key={t.name} to={typeUrl(t.name)}>
          {t.name}
          <small className="tt-menu-detail">
            {t.entries === null ? "" : `${countOf("entry", t.entries)} · `}
            {t.props === 1 ? "1 property" : `${t.props} properties`}
          </small>
        </MenuLink>
      ))}
    </Menu>
  );

  return (
    <article className={`entry wide type-table-page${phone ? " is-phone" : ""}`}>
      <header className="tt-head">
        <h1>{heading}</h1>
        {data && (
          <span className="tt-count" aria-live="polite">
            {rows.length === allRows.length
              ? countOf(type, allRows.length)
              : `${rows.length} of ${countOf(type, allRows.length)}`}
          </span>
        )}
        <span className="tt-grow" />
        {canWrite && (
          <button
            type="button"
            className="primary tt-new"
            aria-label={`New ${type}`}
            onClick={() => setMaking(true)}
          >
            <Icon icon={Plus} size="md" />
            <span className="tt-new-label">New {type}</span>
          </button>
        )}
      </header>
      <p className="muted lede tt-lede">
        Every {type}:{" "}
        {folders.length > 0 ? (
          <>
            entries in{" "}
            {folders.map((f, i) => (
              <span key={f}>
                {i > 0 && (i === folders.length - 1 ? " and " : ", ")}
                <b>{f}</b>
              </span>
            ))}{" "}
            and entries that say they are one.
          </>
        ) : (
          <>entries that say they are one.</>
        )}{" "}
        {isOwner && (
          <Link to={`/settings/types?type=${encodeURIComponent(type)}`}>Change the type</Link>
        )}
      </p>

      {offlineAt !== null && (
        <p className="tt-offline" role="status">
          <Icon icon={CloudOff} size="sm" />
          <span>
            Offline. This is the table as it was at {whenStored(offlineAt)}.
            {canWrite && held && data && (
              <>
                {" "}
                You can change the {held.size === 1 ? "1 entry" : `${held.size} entries`} on this
                device; the rest wait for a connection.
              </>
            )}
          </span>
        </p>
      )}

      {table.state === "failed" && (
        <Problem
          reason={
            table.error.status === 0 && !online
              ? "This table is not on this device. It opens when you are connected."
              : table.error.message
          }
          onRetry={onRetry}
        />
      )}
      {table.state === "loading" && <Progress label="Reading the entries" />}

      {noProps && (
        <p className="tt-notice" role="note">
          {type} has no properties yet, so only names and folders are listed. Properties added in
          Settings › Types and dates become columns.
        </p>
      )}

      {data && allRows.length === 0 && (
        <div className="tt-empty-state">
          <h2>No {many} yet</h2>
          <p>
            An entry is a {type} when it is{" "}
            {folders.length > 0 ? (
              <>in {folders.join(" or ")} or says so in its properties.</>
            ) : (
              <>says so in its properties.</>
            )}
          </p>
          {canWrite && (
            <button type="button" className="primary" onClick={() => setMaking(true)}>
              <Icon icon={Plus} size="sm" /> New {type}
            </button>
          )}
        </div>
      )}

      {data && allRows.length > 0 && (
        <div className="tt-tools">
          <div className="tt-find">
            <Icon icon={Search} size="sm" />
            <input
              ref={find}
              type="search"
              placeholder={`Find ${many}`}
              aria-label={`Find ${many}`}
              value={query}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery("");
                } else if (e.key === "ArrowDown" && !phone) {
                  e.preventDefault();
                  document.querySelector<HTMLElement>('.tt-grid [data-cell="0:0"]')?.focus();
                }
              }}
            />
            {query ? (
              <button type="button" aria-label="Clear" onClick={() => setQuery("")}>
                <Icon icon={X} size="sm" />
              </button>
            ) : (
              !phone && <kbd aria-hidden="true">/</kbd>
            )}
          </div>
          {phone ? (
            <div className="tt-chip-row" role="group" aria-label="Sort and show">
              <button
                type="button"
                className="tt-pill"
                onClick={() => setSort(stepSort(sort, shownColumns))}
              >
                Sort: {sortName(sort, shownColumns)} {sort.down ? "↓" : "↑"}
              </button>
              {shownColumns.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className="tt-pill"
                  aria-pressed={missing.includes(c.key)}
                  aria-label={`Show only: no ${columnLabel(c)} yet`}
                  onClick={() =>
                    setMissing((m) =>
                      m.includes(c.key) ? m.filter((k) => k !== c.key) : [...m, c.key],
                    )
                  }
                >
                  No {columnLabel(c)}
                </button>
              ))}
            </div>
          ) : (
            <>
              {missing.map((key) => {
                const c = columns.find((x) => x.key === key);
                return c ? (
                  <button
                    key={key}
                    type="button"
                    className="tt-pill"
                    aria-pressed="true"
                    aria-label={`Show only: no ${columnLabel(c)} yet`}
                    onClick={() => setMissing((m) => m.filter((k) => k !== key))}
                  >
                    No {columnLabel(c)} yet <Icon icon={X} size="sm" />
                  </button>
                ) : null;
              })}
              <span className="tt-grow" />
              <ColumnsButton
                columns={columns}
                shown={(c) => isShown(c, choice)}
                missing={missing}
                onShow={show}
                onMissing={(key, on) =>
                  setMissing((m) => (on ? [...m, key] : m.filter((k) => k !== key)))
                }
              />
            </>
          )}
        </div>
      )}

      {data && allRows.length > 0 && rows.length === 0 && (
        <div className="tt-none">
          <b>No {many} match.</b>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setQuery("");
              setMissing([]);
            }}
          >
            Show all
          </button>
        </div>
      )}

      {data && rows.length > 0 && !phone && (
        <Grid
          rows={rows}
          columns={shownColumns}
          folders={folders}
          type={type}
          sort={sort}
          onSort={(key) => setSort(nextSort(sort, key))}
          lockOf={lockOf}
          away={away}
          onKeep={keep}
          onOpen={(row) => navigate(entryUrl(row.path))}
          onLeave={() => find.current?.focus()}
        />
      )}
      {data && rows.length > 0 && phone && (
        <Cards rows={rows} columns={shownColumns} away={away} onOpen={(r) => setSheet(r.path)} />
      )}
      {phone && canWrite && data && (
        <button
          type="button"
          className="primary tt-fab"
          aria-label={`New ${type}`}
          onClick={() => setMaking(true)}
        >
          <Icon icon={Plus} size="md" />
        </button>
      )}

      {sheetRow && (
        <EntrySheet
          row={sheetRow}
          columns={columns}
          canEdit={lockOf(sheetRow) === null}
          why={lockOf(sheetRow) || null}
          onKeep={(row, col, input) => void keep(row, col, input)}
          onClose={() => setSheet(null)}
        />
      )}

      {making && canWrite && (
        <NewOfType type={type} folder={folders[0] ?? ""} onClose={() => setMaking(false)} />
      )}
    </article>
  );
}

/**
 * "+ New person": the New entry dialog, offering the type's first folder. The entry says what it
 * is, so it is one wherever it is made.
 */
function NewOfType({
  type,
  folder,
  onClose,
}: {
  type: string;
  folder: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const tree = useAsync(() => api.tree(), `tt-new:${attempt}`);
  return (
    <NewEntry
      tree={tree}
      folder={folder}
      action={`Make the ${type}`}
      onRetry={() => setAttempt((n) => n + 1)}
      onMake={(path) => {
        onClose();
        navigate(`${editUrl(path)}?new=1&type=${encodeURIComponent(type)}`);
      }}
      onClose={onClose}
    />
  );
}

/** The sort in words, for the phone's chip. */
function sortName(sort: Sort, columns: Column[]): string {
  if (sort.key === null) return "name";
  if (sort.key === FOLDER) return "folder";
  const c = columns.find((x) => x.key === sort.key);
  return c ? columnLabel(c) : "name";
}

/**
 * The table itself: a grid with one tab stop, the arrows moving between cells, Enter or F2
 * changing one. Only the rows in view are drawn, so a type with thousands of entries stays quick.
 */
function Grid({
  rows,
  columns,
  folders,
  type,
  sort,
  onSort,
  lockOf,
  away,
  onKeep,
  onOpen,
  onLeave,
}: {
  rows: Row[];
  columns: Column[];
  folders: string[];
  type: string;
  sort: Sort;
  onSort: (key: string | null) => void;
  lockOf: (row: Row) => string | null;
  away: Set<string>;
  onKeep: (row: Row, col: Column, input: string | boolean | string[]) => Promise<void>;
  onOpen: (row: Row) => void;
  onLeave: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  /** The cell with the focus: row -1 is the headings; column 0 the name, the last the folder. */
  const [active, setActive] = useState({ r: 0, c: 0 });
  const [editing, setEditing] = useState<{ path: string; key: string } | null>(null);
  const focusNext = useRef(false);
  const last = columns.length + 1;

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight });
    measure();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, []);

  // The focus stays inside the table: a row that went away moves it to one that is there.
  const r = Math.min(active.r, rows.length - 1);
  const c = Math.min(active.c, last);

  const first = Math.max(0, Math.floor(view.top / ROW) - SPARE);
  const end = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW) + SPARE);

  const cellAt = useCallback(
    (row: number, col: number) =>
      scroller.current?.querySelector<HTMLElement>(`[data-cell="${row}:${col}"]`) ?? null,
    [],
  );

  // A move by the keys brings the cell into view, then gives it the focus once it is drawn.
  useEffect(() => {
    if (!focusNext.current) return;
    const el = scroller.current;
    if (el && r >= 0) {
      const head = el.querySelector("thead")?.getBoundingClientRect().height ?? ROW;
      const top = r * ROW;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + ROW > el.scrollTop + el.clientHeight - head) {
        el.scrollTop = top + ROW - el.clientHeight + head;
      }
    }
    const target = cellAt(r, c);
    if (target) {
      focusNext.current = false;
      (target.querySelector<HTMLElement>("button.tt-sort") ?? target).focus();
    }
  });

  function move(nr: number, nc: number) {
    focusNext.current = true;
    setActive({
      r: Math.max(-1, Math.min(rows.length - 1, nr)),
      c: Math.max(0, Math.min(last, nc)),
    });
  }

  function startEdit(row: Row, col: Column) {
    if (lockOf(row) !== null || col.kind === "other") return;
    if (col.kind === "checkbox") {
      // A checkbox has two values: Enter or a click turns it over.
      const now = row.values[col.key];
      const on = typeof now === "boolean" ? now : col.value === true;
      void onKeep(row, col, !on);
      return;
    }
    setEditing({ path: row.path, key: col.key });
  }

  function endEdit() {
    setEditing(null);
    focusNext.current = true;
    setActive((a) => ({ ...a }));
  }

  function keys(e: React.KeyboardEvent<HTMLTableElement>) {
    if (editing) return;
    const target = e.target as HTMLElement;
    if (target.closest(".ui-menu, .tt-editor")) return;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(r + 1, c);
        return;
      case "ArrowUp":
        e.preventDefault();
        move(r - 1, c);
        return;
      case "ArrowLeft":
        e.preventDefault();
        move(r, c - 1);
        return;
      case "ArrowRight":
        e.preventDefault();
        move(r, c + 1);
        return;
      case "Escape":
        e.preventDefault();
        onLeave();
        return;
      case "Enter":
      case "F2": {
        if (r < 0) return; // A heading is a button: Enter sorts.
        const row = rows[r];
        if (!row) return;
        e.preventDefault();
        if (c === 0) {
          if (e.key === "Enter") onOpen(row);
          return;
        }
        const col = columns[c - 1];
        if (col) startEdit(row, col);
      }
    }
  }

  const sortMark = (key: string | null): "ascending" | "descending" | "none" =>
    sort.key === key ? (sort.down ? "descending" : "ascending") : "none";
  const arrow = (key: string | null) => (sort.key === key ? (sort.down ? " ↓" : " ↑") : "");
  const tab = (row: number, col: number) => (row === r && col === c ? 0 : -1);

  const heading = (label: React.ReactNode, key: string | null, col: number, extra = "") => (
    <th
      key={key ?? "\u0000name"}
      scope="col"
      aria-sort={sortMark(key)}
      className={extra}
      data-cell={`-1:${col}`}
    >
      <button
        type="button"
        className="tt-sort"
        tabIndex={tab(-1, col)}
        onFocus={() => setActive({ r: -1, c: col })}
        onClick={() => onSort(key)}
      >
        {label}
        <span aria-hidden="true">{arrow(key)}</span>
      </button>
    </th>
  );

  const inFolder = (path: string) =>
    folders.some((f) => path.toLowerCase().startsWith(`${f.toLowerCase()}/`));

  return (
    <div
      ref={scroller}
      className="tt-scroll"
      onScroll={(e) =>
        setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })
      }
    >
      <table
        className="tt-grid"
        role="grid"
        aria-label={`${pluralOf(type)}, as a table`}
        aria-rowcount={rows.length + 1}
        onKeyDown={keys}
      >
        <thead>
          <tr aria-rowindex={1}>
            {heading("Name", null, 0, "tt-name")}
            {columns.map((col, i) =>
              heading(
                <>
                  {columnLabel(col)}
                  {col.to && <span className="tt-to"> → {col.to}</span>}
                </>,
                col.key,
                i + 1,
                col.kind === "number" ? "is-number" : "",
              ),
            )}
            {heading("Folder", FOLDER, last)}
          </tr>
        </thead>
        <tbody>
          {first > 0 && (
            <tr className="tt-spacer" aria-hidden="true">
              <td colSpan={last + 1} style={{ height: first * ROW }} />
            </tr>
          )}
          {rows.slice(first, end).map((row, i) => {
            const at = first + i;
            const lock = lockOf(row);
            return (
              <tr
                key={row.path}
                aria-rowindex={at + 2}
                className={`${row.unreadable ? "is-unreadable" : ""}${away.has(row.path) ? " is-away" : ""}`}
                title={away.has(row.path) ? "Not on this device" : undefined}
              >
                <th
                  scope="row"
                  role="gridcell"
                  className="tt-name"
                  data-cell={`${at}:0`}
                  tabIndex={tab(at, 0)}
                  onFocus={() => setActive({ r: at, c: 0 })}
                >
                  <Link
                    to={entryUrl(row.path)}
                    tabIndex={-1}
                    className={row.draft ? "is-draft" : ""}
                  >
                    {row.title}
                  </Link>
                  {row.draft && <span className="sr-only"> (unsaved changes)</span>}
                  {row.unreadable && <span className="tt-fix">Fix it in the text</span>}
                </th>
                {columns.map((col, j) => {
                  const ci = j + 1;
                  const open = editing?.path === row.path && editing.key === col.key;
                  const editable = lock === null && col.kind !== "other";
                  return (
                    <td
                      key={col.key}
                      role="gridcell"
                      data-cell={`${at}:${ci}`}
                      tabIndex={open ? -1 : tab(at, ci)}
                      aria-readonly={editable ? undefined : true}
                      className={`${col.kind === "number" ? "is-number" : ""}${open ? " is-editing" : ""}${editable ? " is-editable" : ""}`}
                      onFocus={(e) => e.target === e.currentTarget && setActive({ r: at, c: ci })}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a, .tt-editor")) return;
                        setActive({ r: at, c: ci });
                        if (!open) startEdit(row, col);
                      }}
                    >
                      {open ? (
                        <CellEditor
                          row={row}
                          col={col}
                          label={`${columnLabel(col)} of ${row.title}`}
                          onKeep={(input) => {
                            endEdit();
                            void onKeep(row, col, input);
                          }}
                          onLeave={endEdit}
                        />
                      ) : (
                        <CellView row={row} col={col} />
                      )}
                    </td>
                  );
                })}
                <td
                  role="gridcell"
                  data-cell={`${at}:${last}`}
                  tabIndex={tab(at, last)}
                  aria-readonly="true"
                  className="tt-folder"
                  onFocus={() => setActive({ r: at, c: last })}
                >
                  <span title={row.folder || "The top of the library"}>
                    {row.folder ? row.folder.split("/").pop() : "Top"}
                  </span>
                  {row.typeFrom === "field" && !inFolder(row.path) && (
                    <span className="tt-says">says {type}</span>
                  )}
                </td>
              </tr>
            );
          })}
          {end < rows.length && (
            <tr className="tt-spacer" aria-hidden="true">
              <td colSpan={last + 1} style={{ height: (rows.length - end) * ROW }} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
