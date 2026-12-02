/**
 * The region level of the World Wizard: a finer map of one area of the surface, with its own
 * pipeline of six stages (the base from the surface, villages, secondary roads, forests and fields,
 * forts, and the travel times), the story statements across them, and the same edit contract as the
 * surface: changes are undoable steps saved with the world; places can be renamed, moved, deleted,
 * added and locked; a stage can be locked and its dice thrown again.
 */
import { Lock, LockOpen, Redo2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useDialogs } from "../../../components/Dialogs.tsx";
import type { Feature, Vec3 } from "../../../wizard/index.ts";
import {
  AMOUNTS,
  FORT_AMOUNTS,
  REGION_STAGES,
  REGION_LAYERS,
  type RegionBuild,
  type RegionLayer,
  type RegionStageId,
  DETAILS,
  REGION_SIZES,
  addInRegion,
  buildRegion,
  deleteInRegion,
  editConstraints,
  moveInRegion,
  newConstraintId,
  regionById,
  regionLegend,
  removeRegionIn,
  renameRegionIn,
  restoreInRegion,
  rollStage,
  setPlaceLock,
  setStageLock,
  stageStatus,
} from "../../../wizard/region/index.ts";
import { setNameIn } from "../../../wizard/features/model.ts";
import { localCellAt } from "../../../wizard/region/index.ts";
import {
  type Constraint,
  placesOf,
  snapToShore,
  statementsUsing,
  tally,
} from "../../../wizard/travel/index.ts";
import type { SessionState, WizardSession } from "../session.ts";
import { Seg } from "../Seg.tsx";
import { STATUS_HELP, STATUS_WORDS } from "../viewModel.ts";
import { CrossLayers } from "../PipelinePanel.tsx";
import { useLayout } from "../useLayout.ts";
import {
  StoryPanel,
  TravelPanel,
  flashField,
  focusPickButton,
  resetStoryUi,
  setStoryUi,
  showMap,
  useFitRoute,
  useStory,
  useStoryUi,
} from "../story/index.ts";
import { refAt } from "../story/refAt.ts";
import { RegionMap } from "./RegionMap.tsx";
import {
  MarkersControl,
  type MarkersUi,
  MarkersSheet,
  PlacesKey,
} from "../features/MarkersControl.tsx";
import { NOTHING_SEEN, type PlacesSeen, iconSize } from "../features/markerIcons.ts";
import "./region.css";
import { LintBadge } from "../audit/LintBadge.tsx";

type Stage = RegionStageId | "story";

const AMOUNT_WORDS = { none: "None", few: "Few", normal: "Normal", many: "Many" } as const;

function nameOf(
  f: Feature,
  names: Record<string, { name?: string | undefined } | undefined>,
): string {
  const own = names[f.id]?.name?.trim();
  if (own) return own;
  const made = typeof f.props["name"] === "string" ? f.props["name"].trim() : "";
  return made || (f.kind === "fort" ? "Unnamed fort" : "Unnamed settlement");
}

function factsOf(f: Feature, stateNames: ReadonlyMap<number, string>): string[] {
  const out: string[] = [];
  const p = f.props;
  if (f.kind === "fort") {
    out.push(p["size"] === "tower" ? "A watchtower" : "A keep");
  } else {
    const size = String(p["size"] ?? "hamlet");
    out.push(
      p["scale"] === "village"
        ? "A small settlement"
        : size === "capital"
          ? "A capital"
          : `A ${size}`,
    );
    if (typeof p["pop"] === "number") out.push(`About ${p["pop"].toLocaleString("en")} people`);
    if (p["port"] === true) out.push("On the water, so ships can call");
  }
  const st = typeof p["state"] === "number" ? p["state"] : 0;
  if (st > 0) out.push(`In ${stateNames.get(st) ?? `state ${st}`}`);
  else if (typeof p["stateName"] === "string" && p["stateName"]) out.push(`In ${p["stateName"]}`);
  const why = Array.isArray(p["reasons"])
    ? p["reasons"].filter((x): x is string => typeof x === "string")
    : [];
  if (why.length)
    out.push(f.kind === "fort" ? `It ${why.join(", ")}` : `Sited for ${why.join(", ")}`);
  if (p["scale"] === "surface") out.push("From the surface map");
  if (p["own"] === true) out.push("Added by hand");
  return out;
}

/** A big number of people in words: "about 780,000" is written "780,000". */
const peopleWords = (n: number): string =>
  n >= 10000
    ? (Math.round(n / 1000) * 1000).toLocaleString("en")
    : (Math.round(n / 100) * 100).toLocaleString("en");

function HamletNote({ build }: { build: RegionBuild }) {
  const drawn = build.hamlets.positions.length / 3;
  const per = drawn > 0 ? build.hamlets.count / drawn : 1;
  return (
    <p className="ww-hint rg-hamlets" data-testid="region-hamlets">
      About {build.hamlets.count.toLocaleString("en")} villages and hamlets besides the{" "}
      {build.made.villages.length} named, with about {build.hamlets.each} people each
      {per > 1.15
        ? `: ${drawn.toLocaleString("en")} dots are drawn, so one dot stands for about ${Math.round(per)}`
        : ""}
      . In all about {peopleWords(build.people.total)} people.
    </p>
  );
}

export function RegionScreen({
  session,
  state,
  regionId,
  markers,
  onSurface,
  onSystem,
  onSpace,
  onOpenCard,
  onOpenSite,
}: {
  /** What the places are drawn with on every map of the world (the surface's choice, and its control). */
  markers: MarkersUi;
  session: WizardSession;
  state: SessionState;
  regionId: string;
  onSurface: () => void;
  onSystem: () => void;
  /** To the space level. */
  onSpace: () => void;
  onOpenCard: () => void;
  /** Opens a settlement of the region as a site (the level below). */
  onOpenSite: (placeId: string, name: string) => void;
}) {
  const { inputs, frame } = state;
  const spec = regionById(inputs, regionId)!;
  const dialogs = useDialogs();
  const root = useRef<HTMLDivElement>(null);
  const layout = useLayout(root);
  const phone = layout === "phone";
  const storyUi = useStoryUi();
  const [stage, setStage] = useState<Stage>("base");
  const [layer, setLayer] = useState<RegionLayer>("terrain");
  const [overlays, setOverlays] = useState({ roads: true, places: true });
  // The marker set at this screen's own icon size (bigger under a finger), and what the map drew.
  const markerSet = useMemo(
    () => (markers.draw ? { ...markers.draw, size: iconSize(phone) } : null),
    [markers.draw, phone],
  );
  const [placesSeen, setPlacesSeen] = useState<PlacesSeen>(NOTHING_SEEN);
  const [selected, setSelected] = useState<string | null>(null);
  const [armed, setArmed] = useState<
    { kind: "add"; stage: "villages" | "forts" } | { kind: "move"; id: string } | null
  >(null);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(40);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    resetStoryUi();
  }, [regionId]);

  // Opening a region lands at the top, with its name and map in view (the page may have been
  // scrolled down in the surface's controls).
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.scrollingElement?.scrollTo?.(0, 0);
    root.current?.scrollIntoView?.({ block: "start" });
    title.current?.focus({ preventScroll: true });
  }, [regionId]);

  // The region is made from the surface: again when the surface or the region's own settings change.
  const key = useMemo(
    () =>
      JSON.stringify([
        inputs.seed,
        inputs.planet.radiusEarth,
        inputs.planet.seaLevelM,
        inputs.stages.landmarks.nameFlavour,
        inputs.userFeatures.filter((u) => u.kind === "settlement"),
        { ...spec, constraints: undefined },
      ]),
    [inputs.seed, inputs.planet, inputs.stages.landmarks.nameFlavour, inputs.userFeatures, spec],
  );
  const [made, setMade] = useState<{
    build: RegionBuild | null;
    key: string;
    frame: unknown;
  } | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => {
    if (!frame) return;
    setMaking(true);
    const t = window.setTimeout(() => {
      setMade({ build: buildRegion(frame, inputs, spec), key, frame });
      setMaking(false);
    }, 20);
    return () => window.clearTimeout(t);
  }, [frame, key]);
  const build = made?.build ?? null;

  const names = useMemo(() => {
    const m = new Map<string, string>();
    if (build) for (const f of build.features) m.set(f.id, nameOf(f, inputs.featureMeta));
    return m;
  }, [build, inputs.featureMeta]);
  const world = useMemo(
    () => (build ? { ...build.travel, places: placesOf(build.features, inputs) } : null),
    [build, inputs.featureMeta],
  );
  const constraints = spec.constraints;
  const story = useStory(world, constraints, storyUi, stage === "travel");
  const editStory = (label: string, fn: (list: Constraint[]) => Constraint[], k?: string) =>
    void session.edit(label, (d) => editConstraints(d, regionId, fn), k);
  const t = tally(story.verdicts.values());

  const pickOn = stage === "travel" ? storyUi.picking : null;
  const pick = useMemo(() => {
    if (armed && build) {
      return {
        on: true,
        label:
          armed.kind === "move"
            ? "Tap the map to put the place down"
            : armed.stage === "forts"
              ? "Tap the map to add a fort"
              : "Tap the map to add a village",
        onCancel: () => setArmed(null),
        onPick: (at: Vec3) => {
          const a = armed;
          setArmed(null);
          if (a.kind === "move") {
            void session.edit("Move a place", (d) => moveInRegion(d, regionId, a.id, at));
          } else {
            let id = "";
            void session
              .edit(
                a.stage === "forts" ? "Add a fort" : "Add a village",
                (d) => void (id = addInRegion(d, regionId, a.stage, at)),
              )
              .then(() => setSelected(id));
          }
        },
      };
    }
    if (pickOn && world && build) {
      return {
        on: true,
        label: `Tap the map to set ${pickOn === "a" ? "From" : "To"}`,
        onCancel: () => {
          setStoryUi({ picking: null });
          focusPickButton(pickOn);
        },
        onPick: (at: Vec3) => {
          const snapped = snapToShore(world, at, storyUi.mode);
          setStoryUi({
            [pickOn]: refAt(world, snapped.at, build.grid.cellKm * 3, snapped.moved),
            picking: null,
            focus: null,
          });
          flashField(pickOn);
        },
      };
    }
    return undefined;
  }, [armed, pickOn, world, build, regionId, storyUi.mode]);
  // Arming a click on the map brings the map into view (on a phone it may be above the screen).
  useEffect(() => {
    if (armed || pickOn) showMap();
  }, [armed, pickOn]);
  // A new route turns the region map to it (the surface turns its globe; see `useFitRoute`).
  const [fit, setFit] = useState<{ seq: number; points: readonly Vec3[] } | null>(null);
  useFitRoute(story.shown.route, story.fitKey, (points) =>
    setFit((f) => ({ seq: (f?.seq ?? 0) + 1, points })),
  );

  // The heading of the stage picked takes the focus, so a keyboard user lands on what they chose.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [stage]);

  const rows = useMemo(() => {
    if (!build) return [];
    return build.features
      .filter((f): f is Extract<Feature, { geom: "point" }> => f.geom === "point")
      .map((f) => ({ f, name: names.get(f.id) ?? "" }))
      .filter((r) => !filter.trim() || r.name.toLowerCase().includes(filter.trim().toLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [build, names, filter]);
  const deleted = spec.edits.flatMap((e) => (e.op === "delete" ? [e.featureId] : []));
  // Places that stand in the sea (a coast moved under a place the author moved, added or locked).
  const inSea = useMemo(() => {
    if (!build) return new Set<string>();
    const out = new Set<string>();
    for (const f of build.features) {
      if (f.geom !== "point" || f.props["scale"] === "surface") continue;
      const c = localCellAt(build.grid, f.position as Vec3);
      if (c >= 0 && build.height[c]! <= build.seaLevelM) out.add(f.id);
    }
    return out;
  }, [build]);
  const sel = build?.features.find((f) => f.id === selected && f.geom === "point") ?? null;

  const edit = (label: string, fn: (d: typeof inputs) => void, k?: string) =>
    void session.edit(label, fn, k);
  const setSettings = (patch: Partial<typeof spec.settings>, label: string) =>
    edit(label, (d) => void Object.assign(regionById(d, regionId)!.settings, patch));
  const resize = (widthKm: number, n: number) =>
    edit("Change a region's size", (d) => {
      const r = regionById(d, regionId)!;
      r.widthKm = widthKm;
      r.n = n;
    });
  const toggleStageLock = (id: RegionStageId) => {
    if (!build) return;
    const feats =
      id === "villages"
        ? build.made.villages
        : id === "roads"
          ? build.made.roads
          : build.made.forts;
    edit(spec.frozen[id] ? "Unlock a stage" : "Lock a stage", (d) =>
      setStageLock(d, regionId, id, spec.frozen[id] ? null : feats),
    );
  };

  const pickedStage = REGION_STAGES.find((s) => s.id === stage);
  const counts: Record<RegionStageId, string> = {
    base: build
      ? `Carried: ${build.carried} ${build.carried === 1 ? "place" : "places"}, ${build.made.roads.filter((r) => r.props["scale"] === "surface").length} roads`
      : "",
    villages: build
      ? `${build.made.villages.length} named, about ${build.hamlets.count.toLocaleString("en")} more`
      : "",
    roads: build ? `${build.made.roads.length} roads` : "",
    land: build
      ? `${Math.round((100 * Array.from(build.landuse).filter((u) => u === 2).length) / Math.max(1, Array.from(build.height).filter((h) => h > build.seaLevelM).length))}% fields`
      : "",
    forts: build ? `${build.made.forts.length} forts` : "",
    travel: "",
  };

  const legend = build
    ? [
        ...regionLegend(build, layer),
        ...(overlays.roads
          ? [
              { colour: "#f1e2b0", label: "Main road" },
              { colour: "#e2cf9a", label: "Secondary road" },
              { colour: "#d6c394", label: "Track (dashed)" },
            ]
          : []),
        ...(overlays.places
          ? markerSet
            ? // With a marker set the named places are icons, listed under "Places" below.
              [{ colour: "rgba(250,244,230,0.92)", label: "Unnamed village or hamlet (small dot)" }]
            : [
                { colour: "#fff6dc", label: "Town or capital" },
                { colour: "#f3ede0", label: "Named village" },
                { colour: "rgba(250,244,230,0.92)", label: "Unnamed village or hamlet (dot)" },
                { colour: "#3b3f4a", label: "Fort" },
              ]
          : []),
      ]
    : [];

  const pipeline = (
    <nav className="ww-pipeline rg-pipeline" aria-label="Region pipeline">
      <h2>Region stages</h2>
      <ol>
        {REGION_STAGES.map((s) => {
          const isTool = s.id === "travel";
          const status = build ? stageStatus(spec, s.id) : "empty";
          const isSel = stage === s.id;
          return (
            <li
              key={s.id}
              data-status={status}
              data-stage={s.id}
              className={`ww-stage${isSel ? " is-selected" : ""}`}
            >
              <button
                type="button"
                className="ww-stage-pick"
                data-roving=""
                aria-current={isSel ? "step" : undefined}
                aria-label={`${s.number} ${s.title}, ${isTool ? "a tool" : STATUS_WORDS[status]}`}
                onClick={() => {
                  setStage(s.id);
                  setArmed(null);
                  setStoryUi({ picking: null });
                }}
              >
                <b className="ww-num" aria-hidden="true">
                  {s.number}
                </b>
                <span className="ww-stage-title">{s.title}</span>
                <span className="ww-stage-sub">
                  {isTool ? (
                    <span
                      className="ww-chip is-tool"
                      title="A tool: it measures, it does not make anything"
                    >
                      <span className="ww-chip-word">Tool</span>
                    </span>
                  ) : (
                    <span
                      className={`ww-chip is-${status}`}
                      title={STATUS_HELP[status]}
                      data-status={status}
                    >
                      <i aria-hidden="true" />
                      <span className="ww-chip-word">{STATUS_WORDS[status]}</span>
                    </span>
                  )}
                  {counts[s.id] && <span className="ww-reason">{counts[s.id]}</span>}
                </span>
              </button>
              {s.locks ? (
                <button
                  type="button"
                  className="ww-lock"
                  aria-pressed={!!spec.frozen[s.id]}
                  aria-label={`Lock ${s.title}`}
                  title={
                    spec.frozen[s.id]
                      ? "Locked: rolling again leaves it as it is"
                      : "Lock this stage as it is now"
                  }
                  disabled={!build}
                  onClick={() => toggleStageLock(s.id)}
                >
                  <Icon icon={spec.frozen[s.id] ? Lock : LockOpen} size="sm" />
                </button>
              ) : (
                <span />
              )}
            </li>
          );
        })}
      </ol>
      <CrossLayers
        phone={phone}
        rows={[
          {
            id: "story",
            title: "Story constraints",
            selected: stage === "story",
            badge: constraints.length
              ? t.fails > 0
                ? `${t.fails} fail`
                : `${t.holds} hold`
              : undefined,
            onClick: () => {
              setStage("story");
              setArmed(null);
              setStoryUi({ picking: null });
            },
          },
          {
            id: "surface",
            title: `\u2039 Back to the surface`,
            selected: false,
            action: true,
            onClick: onSurface,
          },
        ]}
      />
    </nav>
  );

  // ---- The controls of the picked stage ----
  const amountSeg = (
    label: string,
    value: string,
    options: readonly string[],
    onChange: (v: string) => void,
  ) => (
    <Seg
      label={label}
      className="ww-seg st-seg"
      items={options.map((o) => ({
        id: o,
        text: AMOUNT_WORDS[o as keyof typeof AMOUNT_WORDS],
        on: value === o,
        onClick: () => onChange(o),
      }))}
    />
  );
  const rollButton = (id: RegionStageId) => (
    <button
      type="button"
      className="ww-ghost"
      disabled={!!spec.frozen[id]}
      title={
        spec.frozen[id]
          ? "Unlock the stage to roll it again"
          : "Throw the dice again: a different layout, with the same rules"
      }
      onClick={() => edit("Roll a stage again", (d) => rollStage(d, regionId, id))}
    >
      Roll again
    </button>
  );
  const lockButton = (id: RegionStageId) => (
    <button
      type="button"
      className="ww-ghost"
      aria-pressed={!!spec.frozen[id]}
      disabled={!build}
      onClick={() => toggleStageLock(id)}
    >
      {spec.frozen[id] ? "Unlock this stage" : "Lock this stage"}
    </button>
  );
  const addButton = (id: "villages" | "forts") => (
    <button
      type="button"
      className="ww-ghost"
      aria-pressed={armed?.kind === "add" && armed.stage === id}
      disabled={!build}
      onClick={() =>
        setArmed(armed?.kind === "add" && armed.stage === id ? null : { kind: "add", stage: id })
      }
    >
      {armed?.kind === "add" && armed.stage === id
        ? "Click the map…"
        : id === "forts"
          ? "Add a fort"
          : "Add a village"}
    </button>
  );

  const stageControls = (): React.ReactNode => {
    if (stage === "travel")
      return (
        <TravelPanel
          ui={storyUi}
          places={world?.places ?? []}
          result={story.tool}
          ready={!!world}
          onAddStatement={(a, b, days) => {
            const id = newConstraintId(constraints);
            editStory("Add a story statement", (list) => [
              ...list,
              {
                id,
                kind: "travel",
                from: a,
                to: b,
                mode: storyUi.mode,
                season: storyUi.season,
                cmp: "about",
                days,
              },
            ]);
            setStoryUi({ open: id, focus: id });
            setStage("story");
          }}
        />
      );
    if (stage === "story")
      return (
        <StoryPanel
          level="region"
          constraints={constraints}
          world={world}
          places={world?.places ?? []}
          verdicts={story.verdicts}
          detail={story.detail}
          ui={storyUi}
          edit={editStory}
        />
      );
    const s = pickedStage!;
    return (
      <section className="ww-controls" aria-labelledby="rg-ctl-h">
        <h2 id="rg-ctl-h" ref={heading} tabIndex={-1}>
          {s.number}. {s.title}
        </h2>
        {stage === "base" && (
          <>
            <p className="ww-hint">
              The region takes the surface&rsquo;s coast, heights, climate, rivers, biomes, borders,
              roads and places, and adds detail from the world seed and its place on the planet. It
              follows the surface: change the surface and the region follows. A place you moved that
              is now in the sea is shown with a warning and listed under Needs attention.
            </p>
            <Seg
              label="Size"
              className="ww-seg st-seg"
              items={REGION_SIZES.map((z) => ({
                id: z.id,
                text: z.title,
                on: spec.widthKm === z.km,
                title: z.about,
                onClick: () => resize(z.km, spec.n),
              }))}
            />
            <Seg
              label="Detail"
              className="ww-seg st-seg"
              items={DETAILS.map((z) => ({
                id: z.id,
                text: z.title,
                on: spec.n === z.n,
                onClick: () => resize(spec.widthKm, z.n),
              }))}
            />
            <p className="ww-hint">
              {spec.widthKm.toLocaleString("en")} km across, {spec.n} by {spec.n} cells of about{" "}
              {Math.round((spec.widthKm / spec.n) * 10) / 10} km. A different size or detail makes
              new villages; places you added, moved or locked stay.
            </p>
            {build && (
              <ul className="rg-facts">
                <li>Places from the surface: {build.carried}</li>
                <li>
                  Roads from the surface, laid over the finer ground:{" "}
                  {build.made.roads.filter((r) => r.props["scale"] === "surface").length}
                </li>
                <li>
                  States, with the surface&rsquo;s borders:{" "}
                  {new Set(Array.from(build.state).filter(Boolean)).size}
                </li>
                <li>
                  People: about {peopleWords(build.people.total)} (the surface says{" "}
                  {peopleWords(build.people.surface)} for this area)
                </li>
              </ul>
            )}
            <button
              type="button"
              className="ww-ghost"
              onClick={async () => {
                const ok = await dialogs.confirm({
                  title: `Remove ${spec.name}?`,
                  body: "The region's own work (places you moved, added or locked, its story statements) goes with it. You can undo this.",
                  action: "Remove",
                  danger: true,
                });
                if (!ok) return;
                await session.edit("Remove a region", (d) => removeRegionIn(d, regionId));
                onSurface();
              }}
            >
              Remove this region
            </button>
          </>
        )}
        {stage === "villages" && (
          <>
            <p className="ww-hint">
              Market towns and large villages, named and listed: where the land feeds them, by
              rivers and the sea, on good farmland, off steep ground, away from the surface&rsquo;s
              own towns. The country people live in many more villages and hamlets, drawn as dots
              and not named or listed: the surface&rsquo;s people over this area, shared out by how
              good the land is.
            </p>
            {build && <HamletNote build={build} />}
            {amountSeg("How many villages", spec.settings.villages, AMOUNTS, (v) =>
              setSettings({ villages: v as (typeof AMOUNTS)[number] }, "Change the villages"),
            )}
            <div className="rg-buttons">
              {rollButton("villages")}
              {lockButton("villages")}
              {addButton("villages")}
            </div>
          </>
        )}
        {stage === "roads" && (
          <>
            <p className="ww-hint">
              The surface&rsquo;s roads, found again over the finer ground, and tracks that join
              each village to the network. Where several ways share a stretch it is a better road.
              Move or add villages and the roads follow.
            </p>
            <div className="rg-buttons">{lockButton("roads")}</div>
          </>
        )}
        {stage === "land" && (
          <>
            <p className="ww-hint">
              Forests where the biome and the rain allow them, fields and meadows round the places
              as far as the people there can work.
            </p>
            {amountSeg("Fields", spec.settings.fields, AMOUNTS, (v) =>
              setSettings({ fields: v as (typeof AMOUNTS)[number] }, "Change the fields"),
            )}
            <div className="rg-buttons">{rollButton("land")}</div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> forests, fields and orchards as areas you can edit, and the human
              mark by culture.
            </p>
          </>
        )}
        {stage === "forts" && (
          <>
            <p className="ww-hint">
              Forts and watchtowers on high ground, by the borders, the roads and the river
              crossings.
            </p>
            {amountSeg("How many forts", spec.settings.forts, FORT_AMOUNTS, (v) =>
              setSettings({ forts: v as (typeof FORT_AMOUNTS)[number] }, "Change the forts"),
            )}
            <div className="rg-buttons">
              {rollButton("forts")}
              {lockButton("forts")}
              {addButton("forts")}
            </div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> monasteries, shrines, bridges, passes and other local places of
              interest.
            </p>
          </>
        )}
        <p className="ww-hint st-later">
          <b>Coming later:</b> painting the heights or the biomes of a region by hand, and changes
          in a region going up to the surface as proposals.
        </p>
      </section>
    );
  };

  const placeCard = sel && (
    <section
      className="rg-place"
      id="rg-place-card"
      aria-label="The place picked"
      data-testid="region-place"
    >
      <h3>
        <input
          aria-label="Name"
          defaultValue={names.get(sel.id) ?? ""}
          key={`${sel.id}:${names.get(sel.id) ?? ""}`}
          maxLength={120}
          onBlur={(e) => {
            const v = e.currentTarget.value;
            if (v.trim() !== (inputs.featureMeta[sel.id]?.name ?? ""))
              edit("Name a place", (d) => setNameIn(d, sel.id, v));
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </h3>
      {inSea.has(sel.id) && (
        <p className="ww-stale-note" data-testid="place-in-sea">
          This place is now in the sea: the coast moved. Move it onto the land.
        </p>
      )}
      <ul className="rg-facts">
        {factsOf(sel, build!.stateNames).map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
      <div className="rg-buttons">
        {sel.kind === "settlement" && sel.props["ruin"] !== true && (
          <button
            type="button"
            className="primary"
            data-testid="open-site"
            title="Open this place as its own map: the town, its buildings and its years"
            onClick={() => onOpenSite(sel.id, names.get(sel.id) ?? "")}
          >
            Open the town plan
          </button>
        )}
        <button
          type="button"
          className="ww-ghost"
          aria-pressed={!!spec.pinned[sel.id]}
          onClick={() =>
            edit(spec.pinned[sel.id] ? "Unlock a place" : "Lock a place", (d) =>
              setPlaceLock(d, regionId, sel, !spec.pinned[sel.id]),
            )
          }
        >
          {spec.pinned[sel.id] ? "Unlock" : "Lock"}
        </button>
        <button
          type="button"
          className="ww-ghost"
          aria-pressed={armed?.kind === "move" && armed.id === sel.id}
          onClick={() =>
            setArmed(
              armed?.kind === "move" && armed.id === sel.id ? null : { kind: "move", id: sel.id },
            )
          }
        >
          {armed?.kind === "move" && armed.id === sel.id ? "Click the map…" : "Move"}
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={async () => {
            const used = statementsUsing(constraints, sel.id);
            if (used > 0) {
              const ok = await dialogs.confirm({
                title: `Delete ${names.get(sel.id) ?? "this place"}?`,
                body: `${used} story ${used === 1 ? "statement uses" : "statements use"} ${names.get(sel.id) ?? "it"} and will not be checked. You can undo this, or bring the place back from Deleted.`,
                action: "Delete",
                danger: true,
              });
              if (!ok) return;
            }
            edit("Delete a place", (d) => deleteInRegion(d, regionId, sel.id));
            setSelected(null);
          }}
        >
          Delete
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            const p = world?.places.find((x) => x.id === sel.id);
            if (p) {
              setStoryUi({ a: { id: p.id, label: p.name, position: p.position }, focus: null });
              setStage("travel");
            }
          }}
        >
          Travel from here
        </button>
        <button
          type="button"
          className="ww-ghost"
          onClick={() => {
            const p = world?.places.find((x) => x.id === sel.id);
            if (p) {
              setStoryUi({ b: { id: p.id, label: p.name, position: p.position }, focus: null });
              setStage("travel");
            }
          }}
        >
          Travel to here
        </button>
      </div>
    </section>
  );

  const places = build && (
    <section className="rg-places" aria-labelledby="rg-places-h">
      <h3 id="rg-places-h">Places</h3>
      <input
        type="search"
        aria-label="Filter the places"
        placeholder="Filter by name"
        value={filter}
        onChange={(e) => {
          setFilter(e.target.value);
          setLimit(40);
        }}
      />
      {inSea.size > 0 && (
        <details className="rg-attention" open data-testid="needs-attention">
          <summary>Needs attention ({inSea.size})</summary>
          <ul>
            {[...inSea].map((id) => (
              <li key={id}>
                <button type="button" className="ww-ghost" onClick={() => setSelected(id)}>
                  {names.get(id) ?? id}
                </button>
                <small> is in the sea</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      <ul className="rg-place-list">
        {rows.slice(0, limit).map(({ f, name }) => (
          <li key={f.id}>
            <button
              type="button"
              aria-pressed={selected === f.id}
              className={selected === f.id ? "is-selected" : ""}
              onClick={() => setSelected(selected === f.id ? null : f.id)}
            >
              <span>{name}</span>
              <small>
                {f.kind === "fort"
                  ? "fort"
                  : f.props["scale"] === "surface"
                    ? String(f.props["size"] ?? "settlement")
                    : "village"}
                {spec.pinned[f.id] ? " · locked" : ""}
              </small>
            </button>
          </li>
        ))}
      </ul>
      {rows.length > limit && (
        <button type="button" className="ww-ghost" onClick={() => setLimit(limit + 40)}>
          Show {Math.min(40, rows.length - limit)} more
        </button>
      )}
      {rows.length === 0 && <p className="ww-hint">No places match.</p>}
      {deleted.length > 0 && (
        <details className="rg-deleted">
          <summary>Deleted ({deleted.length})</summary>
          <ul>
            {deleted.map((id) => (
              <li key={id}>
                <span>{inputs.featureMeta[id]?.name ?? names.get(id) ?? id}</span>
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() =>
                    edit("Bring a place back", (d) => restoreInRegion(d, regionId, id))
                  }
                >
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );

  const sketch = state.fullPending;
  return (
    <div
      className="ww rg"
      ref={root}
      data-level="region"
      data-layout={layout}
      data-resolution={frame?.n ?? 0}
    >
      <div className="ww-page">
        <header className="ww-head">
          {phone ? (
            <div className="ww-head-links">
              <button type="button" className="ww-back ww-back-btn" onClick={onSurface}>
                &lsaquo; {inputs.name} surface
              </button>
            </div>
          ) : (
            <nav className="ww-crumbs" aria-label="Where you are">
              <ol>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the space level: the galaxy, the stars round home and the planes"
                    onClick={onSpace}
                  >
                    Space
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the solar system this world belongs to"
                    onClick={onSystem}
                  >
                    System
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="ww-crumb"
                    title="Open the planet card"
                    onClick={onOpenCard}
                  >
                    {inputs.name}
                  </button>
                </li>
                <li>
                  <button type="button" className="ww-crumb" onClick={onSurface}>
                    Surface
                  </button>
                </li>
                <li>
                  <b aria-current="page">{spec.name}</b>
                </li>
              </ol>
            </nav>
          )}
          <div className="ww-title">
            <h1 className="ww-name" ref={title} tabIndex={-1}>
              <input
                aria-label="Region name"
                key={spec.name}
                defaultValue={spec.name}
                maxLength={120}
                onBlur={(e) => {
                  const v = e.currentTarget.value;
                  if (v.trim() && v.trim() !== spec.name)
                    void session.edit("Rename a region", (d) => renameRegionIn(d, regionId, v));
                  else e.currentTarget.value = spec.name;
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </h1>
            <div className="ww-head-row">
              <LintBadge />
              <div className="ww-undo">
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Undo"
                  title="Undo (Ctrl+Z)"
                  disabled={!state.canUndo}
                  onClick={() => void session.undo()}
                >
                  <Icon icon={Undo2} size="sm" />
                </button>
                <button
                  type="button"
                  className="ww-icon"
                  aria-label="Redo"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={!state.canRedo}
                  onClick={() => void session.redo()}
                >
                  <Icon icon={Redo2} size="sm" />
                </button>
              </div>
            </div>
            <span className={`ww-save is-${state.save.state}`} role="status">
              {state.save.message}
            </span>
          </div>
        </header>

        <div className="ww-body">
          <div className="ww-left">{pipeline}</div>
          <section className="ww-center" aria-label="Region map">
            <div className="ww-toolbar" role="toolbar" aria-label="Map tools">
              <Seg
                label="Layers"
                className="ww-seg"
                items={REGION_LAYERS.map((l) => ({
                  id: l.id,
                  text: l.title,
                  on: layer === l.id,
                  onClick: () => setLayer(l.id),
                }))}
              />
              <Seg
                label="Overlays"
                className="ww-seg"
                items={[
                  {
                    id: "roads",
                    text: "Roads",
                    on: overlays.roads,
                    onClick: () => setOverlays({ ...overlays, roads: !overlays.roads }),
                  },
                  {
                    id: "places",
                    text: "Places",
                    on: overlays.places,
                    onClick: () => setOverlays({ ...overlays, places: !overlays.places }),
                  },
                ]}
              />
              <MarkersControl m={markers} off={!overlays.places} phone={phone} />
            </div>
            {phone && <MarkersSheet m={markers} />}
            {build ? (
              <RegionMap
                build={build}
                layer={layer}
                overlays={overlays}
                names={names}
                selected={selected}
                onSelect={(id) => {
                  // With the travel tool open, a click on a place sets an end: the first empty one, else To.
                  const place =
                    id && stage === "travel" ? world?.places.find((p) => p.id === id) : undefined;
                  if (!place) return setSelected(id);
                  const end = !storyUi.a ? "a" : "b";
                  setStoryUi({
                    [end]: { id: place.id, label: place.name, position: place.position },
                    focus: null,
                  });
                  flashField(end);
                }}
                draw={story.shown}
                pick={pick}
                fit={fit}
                hamlets={build.hamlets.positions}
                markerSet={markerSet}
                onPlacesSeen={setPlacesSeen}
                label={`Map of ${spec.name}. Drag or use the arrow keys to move it, the wheel or plus and minus to zoom.`}
              >
                <details className="rg-legend" data-occupies data-nodrag>
                  <summary>Key</summary>
                  <ul data-testid="region-key">
                    {legend.map((l) => (
                      <li key={l.label}>
                        <i style={{ background: l.colour }} aria-hidden="true" />
                        {l.label}
                      </li>
                    ))}
                  </ul>
                  {markerSet && overlays.places && <PlacesKey draw={markerSet} seen={placesSeen} />}
                </details>
                {phone && sel && (
                  <div className="rg-sheet" data-nodrag data-occupies data-testid="region-sheet">
                    <span>
                      {names.get(sel.id)} &middot;{" "}
                      {sel.kind === "fort" ? "fort" : String(sel.props["size"] ?? "village")}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        document
                          .getElementById("rg-place-card")
                          ?.scrollIntoView({ block: "start", behavior: "smooth" })
                      }
                    >
                      Open
                    </button>
                  </div>
                )}
                {(making || sketch) && (
                  <p className="rg-note" role="status" data-nodrag data-occupies>
                    {making
                      ? "Making the region…"
                      : "Sketch: the full-size surface is on its way, and the region will be made again from it."}
                  </p>
                )}
              </RegionMap>
            ) : (
              <div className="ww-map rg-map rg-none" data-sea="off">
                <p role="status">
                  {!frame
                    ? "The surface is not built yet. Go back to the surface and build the world: a region is made from it."
                    : making || !made
                      ? "Making the region…"
                      : "The surface lacks what a region needs (heights, climate, water and biomes). Build those stages first."}
                </p>
                <button type="button" className="ww-ghost" onClick={onSurface}>
                  Back to the surface
                </button>
              </div>
            )}
          </section>
          <div className="ww-right">
            {stageControls()}
            {placeCard}
            {stage !== "story" && stage !== "travel" && places}
          </div>
        </div>
      </div>
      <p className="ww-sr" role="status">
        {armed ? "Click the map to put the place down." : ""}
      </p>
    </div>
  );
}
