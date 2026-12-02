/**
 * "Make maps…": says what will be made from the world and lets the author untick parts, then makes
 * a globe map in the project (arriving as unsaved changes). The same dialog saves plain files: the
 * satellite picture, the height map and the features as GeoJSON.
 */
import { useEffect, useMemo, useState } from "react";
import type { MapStyle } from "@frontier/schema";
import { ApiFailure, mapUrl } from "../../../api.ts";
import { DialogFrame } from "../../../components/Dialogs.tsx";
import { useRefresh } from "../../../components/Shell.tsx";
import { ActionButton } from "../../../components/ui/ActionButton.tsx";
import { useMapStyles } from "../../../map/useMapStyles.ts";
import { useNavigate } from "../../../nav.tsx";
import { useProjectWork } from "../../../projectWork.ts";
import { civSummary } from "../../../wizard/features/civ.ts";
import { ALL_PARTS, buildWorldMap, summaryWords } from "../../../wizard/export/build.ts";
import type { ExportParts } from "../../../wizard/export/build.ts";
import { type LibrarySet, SHAPES, markersInUse } from "../../../wizard/markers/sets.ts";

/** The line of the dialog that says which icons the map's markers will have. */
export function exportIconWords(
  saved: string,
  sets: readonly LibrarySet[] | "failed" | null,
): string {
  if (sets === null) return "Icons: reading the library…";
  if (sets === "failed") return "Icons unavailable: the markers will be plain.";
  if (saved === SHAPES) return "Icons: none (Shapes)";
  const inUse = markersInUse(saved, sets);
  return inUse.ready
    ? `Icons: ${inUse.ready.set}, from this world's Markers choice`
    : `Icons: none (${saved} is missing from the library)`;
}
import type { WizardSession, SessionState } from "../session.ts";
import {
  DEFAULT_PLAN,
  type Made,
  type Plan,
  type Prepared,
  buildInput,
  freshTitle,
  geoJsonFile,
  heightFile,
  makeMaps,
  prepare,
  satelliteFile,
  titlesMadeHere,
} from "./exportToFrontier.ts";
import { saveFile } from "./png.ts";
import { noteFilesMade } from "./store.ts";
import { staleCount } from "../viewModel.ts";

const SIZES = [2048, 4096] as const;

const STUB_MAP = {
  version: 1,
  id: "stub0000",
  title: "stub",
  space: { kind: "sphere", radius: null, unit: "km" },
  images: [],
  markerSets: [],
  layers: [{ id: "stub0001", name: "Places", visible: true, color: "#000000" }],
  features: [],
} as const;

export function ExportDialog({
  session,
  state,
  onClose,
}: {
  session: WizardSession;
  state: SessionState;
  onClose: () => void;
}) {
  const work = useProjectWork();
  const navigate = useNavigate();
  const refresh = useRefresh();
  const { styles, change } = useMapStyles();
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  // The marker set the wizard draws this world with, read from the library: the map's markers get
  // the same icons (plain markers with Shapes, or when the set is not there).
  // Null while the library's sets are on their way (the map is not made before they are known, or
  // it would get plain markers by accident); "failed" when they could not be read.
  const [iconSets, setIconSets] = useState<LibrarySet[] | "failed" | null>(null);
  const markers = useMemo(
    () => (Array.isArray(iconSets) ? markersInUse(state.markers, iconSets).ready : null),
    [state.markers, iconSets],
  );
  const iconWords = exportIconWords(state.markers, iconSets);
  useEffect(() => {
    let live = true;
    void Promise.resolve(work.api.markerSets())
      .then((r) => live && setIconSets(r.sets))
      .catch(() => live && setIconSets("failed"));
    return () => {
      live = false;
    };
  }, [work]);
  const [plan, setPlan] = useState<Plan>(() =>
    DEFAULT_PLAN(freshTitle(state.name, titlesMadeHere())),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [made, setMade] = useState<Made | null>(null);
  const [saved, setSaved] = useState("");

  // A title no map of the project has yet, unless the person has already typed their own.
  useEffect(() => {
    let live = true;
    void Promise.resolve(work.api.maps())
      .then((r) => r.maps.map((m) => m.title))
      .catch(() => [] as string[])
      .then((titles) => {
        const title = freshTitle(state.name, [...titles, ...titlesMadeHere()]);
        if (live)
          setPlan((p) =>
            p.title === freshTitle(state.name, titlesMadeHere()) ? { ...p, title } : p,
          );
      });
    return () => {
      live = false;
    };
    // Once, as the dialog opens.
  }, []);

  // The full-resolution world is waited for, so the pictures and zones are made from the best data.
  useEffect(() => {
    let live = true;
    void session.fullFrame().then((frame) => {
      if (live && frame) setPrepared(prepare(frame, session.state.inputs));
    });
    return () => {
      live = false;
    };
  }, [session]);

  // What each part would hold (counted with everything ticked), and what the ticked parts hold.
  const countOf = (parts: ExportParts) =>
    prepared
      ? buildWorldMap(STUB_MAP as never, {
          ...buildInput(prepared, { ...plan, parts }, styles as MapStyle[], markers),
          terrain: null,
        }).counts
      : null;
  const each = useMemo(
    () => countOf({ ...ALL_PARTS, namedOnly: plan.parts.namedOnly }),
    [prepared, plan.parts.namedOnly, styles],
  );
  const counts = useMemo(() => countOf(plan.parts), [prepared, plan.parts, styles]);

  const setPart = (k: keyof ExportParts, v: boolean) =>
    setPlan((p) => ({ ...p, parts: { ...p.parts, [k]: v } }));
  const hasTitle = plan.title.trim() !== "";

  async function make() {
    if (!prepared || busy || !hasTitle || iconSets === null) return;
    setProblem("");
    setBusy("Making the map…");
    try {
      const result = await makeMaps(
        work,
        prepared,
        { ...plan, title: plan.title.trim() },
        styles as MapStyle[],
        (add) => change((file) => ({ ...file, styles: [...file.styles, ...add] })),
        setBusy,
        markers,
      );
      refresh();
      noteFilesMade(1 + result.pictures.length);
      setMade(result);
    } catch (err) {
      setProblem(
        err instanceof ApiFailure || err instanceof Error
          ? err.message
          : "The map could not be made.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function file(what: "satellite" | "height" | "features") {
    if (!prepared || busy) return;
    setProblem("");
    setSaved("");
    setBusy("Painting…");
    try {
      await new Promise((r) => setTimeout(r, 30));
      if (what === "satellite") {
        const f = await satelliteFile(prepared, plan.title, plan.width);
        saveFile(f, f.name);
        setSaved(`Saved ${f.name}.`);
      } else if (what === "height") {
        const h = await heightFile(prepared, plan.title, plan.width);
        if (!h) throw new Error("There are no heights to save yet.");
        saveFile(h.file, h.file.name);
        setSaved(
          `Saved ${h.file.name}. Black is ${h.lowM.toLocaleString("en")} m, white is ${h.highM.toLocaleString("en")} m.`,
        );
      } else {
        const f = geoJsonFile(prepared, plan.title);
        saveFile(f, f.name);
        setSaved(`Saved ${f.name}.`);
      }
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "The file could not be made.");
    } finally {
      setBusy(null);
    }
  }

  if (made) {
    return (
      <DialogFrame
        title="The map is made"
        onCancel={onClose}
        onSubmit={() => navigate(mapUrl(made.map))}
        className="wf-export"
      >
        <p role="status">
          Made the map <b>{made.title}</b>: {summaryWords(made.counts)}. It and its{" "}
          {made.pictures.join(" and ")} are waiting in your unsaved changes: review them, then save.
        </p>
        <p className="muted">Making maps again makes another new map; it never changes this one.</p>
        <p className="dialog-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
          <button type="submit" className="primary">
            Open the map
          </button>
        </p>
      </DialogFrame>
    );
  }

  const parts = plan.parts;
  const range = prepared?.heightRange;
  const outOfDate = staleCount(state.stages);
  return (
    <DialogFrame
      title="Make maps from this world"
      onCancel={onClose}
      onSubmit={() => void make()}
      className="wf-export"
    >
      {outOfDate > 0 && (
        <div className="ww-stale-note wf-stale" role="status">
          <p>
            {outOfDate} {outOfDate === 1 ? "stage is" : "stages are"} out of date. The maps will
            show the world as it was last run.
          </p>
          <button
            type="button"
            onClick={() => {
              onClose();
              void session.rerunDownstream();
            }}
          >
            Run them first
          </button>
        </div>
      )}
      <p className="muted">
        Makes a <b>new globe map</b> in this project from the world as it is now (each time you do
        this, another new map: nothing made earlier is changed). It arrives as unsaved changes for
        you to review and save.
      </p>
      <label className="field">
        <span>Map title</span>
        <input
          type="text"
          value={plan.title}
          maxLength={120}
          onChange={(e) => setPlan((p) => ({ ...p, title: e.target.value }))}
        />
      </label>
      <label className="field">
        <span>Picture size</span>
        <select
          aria-label="Picture size"
          value={plan.width}
          onChange={(e) => setPlan((p) => ({ ...p, width: Number(e.target.value) }))}
        >
          {SIZES.map((w) => (
            <option key={w} value={w}>
              {w} × {w / 2} pixels
            </option>
          ))}
        </select>
      </label>
      <fieldset className="wf-parts">
        <legend>What goes on the map</legend>
        <p className="muted">
          The globe map always has the satellite picture. Untick what you do not want.
        </p>
        <Part
          label="Biome zones"
          n={each?.zones}
          on={parts.zones}
          onChange={(v) => setPart("zones", v)}
        />
        <Part
          label="Rivers as paths"
          n={each?.rivers}
          on={parts.rivers}
          onChange={(v) => setPart("rivers", v)}
        />
        <Part
          label="Lakes as zones"
          n={each?.lakes}
          on={parts.lakes}
          onChange={(v) => setPart("lakes", v)}
        />
        <Part
          label="Landmarks as markers"
          n={each?.landmarks}
          on={parts.landmarks}
          onChange={(v) => setPart("landmarks", v)}
        />
        <Part
          label="Resource deposits as markers"
          n={each?.resources ?? 0}
          on={parts.resources !== false}
          onChange={(v) => setPart("resources", v)}
        />
        <Part
          label="States as they are now, as zones with their names"
          n={prepared ? (civSummary(prepared.frame.features)?.statesNow ?? 0) : 0}
          on={parts.states !== false}
          onChange={(v) => setPart("states", v)}
        />
        <Part
          label="Roads and sea lanes as paths"
          n={each?.routes ?? 0}
          on={parts.routes !== false}
          onChange={(v) => setPart("routes", v)}
        />
        <Part
          label="Settlements as markers"
          n={each?.settlements}
          on={parts.settlements}
          onChange={(v) => setPart("settlements", v)}
        />
        <Part
          label="Holy sites as markers"
          n={each?.holySites ?? 0}
          on={parts.holySites !== false}
          onChange={(v) => setPart("holySites", v)}
        />
        <label className="wf-check wf-sub">
          <input
            type="checkbox"
            checked={parts.namedOnly}
            onChange={(e) => setPart("namedOnly", e.target.checked)}
          />{" "}
          Only places that have a name
        </label>
        <Part
          label="Height picture as the map's terrain"
          on={parts.terrain}
          onChange={(v) => setPart("terrain", v)}
          note={
            range
              ? `Black is ${range.lowM.toLocaleString("en")} m, white is ${range.highM.toLocaleString("en")} m.`
              : undefined
          }
        />
        <Part
          label="Height picture as a hidden layer"
          on={plan.heightLayer}
          onChange={(v) => setPlan((p) => ({ ...p, heightLayer: v }))}
        />
        <Part
          label="Biome colours as a hidden layer"
          on={plan.biomeLayer}
          onChange={(v) => setPlan((p) => ({ ...p, biomeLayer: v }))}
        />
        <p className="wf-will" role="status">
          {counts ? `Will hold ${summaryWords(counts)}.` : "Reading the world…"}
        </p>
        <p className="wf-will" data-testid="export-icons">
          {iconWords}
        </p>
      </fieldset>
      <fieldset className="wf-files">
        <legend>Or save a file</legend>
        <div className="wf-actions">
          <button
            type="button"
            disabled={!prepared || !!busy}
            onClick={() => void file("satellite")}
          >
            Satellite picture (PNG)
          </button>
          <button type="button" disabled={!prepared || !!busy} onClick={() => void file("height")}>
            Height map (PNG)
          </button>
          <button
            type="button"
            disabled={!prepared || !!busy}
            onClick={() => void file("features")}
          >
            Features (GeoJSON)
          </button>
        </div>
        <p className="muted">
          The height map is 8-bit grey
          {range
            ? `: black is ${range.lowM.toLocaleString("en")} m and white is ${range.highM.toLocaleString("en")} m`
            : ""}
          . The file name says so too.
        </p>
        {saved && (
          <p role="status" className="wf-message">
            {saved}
          </p>
        )}
      </fieldset>
      {busy && (
        <p role="status" className="wf-busy">
          {busy}
        </p>
      )}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <p className="dialog-actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <ActionButton
          type="submit"
          className="primary"
          disabled={!prepared || !!busy || !hasTitle || iconSets === null}
        >
          Make the map
        </ActionButton>
      </p>
    </DialogFrame>
  );
}

function Part({
  label,
  n,
  on,
  onChange,
  note,
}: {
  label: string;
  n?: number | undefined;
  on: boolean;
  onChange: (v: boolean) => void;
  note?: string | undefined;
}) {
  return (
    <label className="wf-check">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /> {label}
      {n !== undefined && <span className="wf-count">{n.toLocaleString("en")}</span>}
      {note && <small>{note}</small>}
    </label>
  );
}
