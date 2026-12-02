/**
 * The site level of the World Wizard: a settlement opened as its own map. A town plan made from the
 * place's record and the region's ground (streets, districts, walls, landmarks, buildings), a time
 * bar from the founding to today with keyframes, a card for whatever is picked, and the same edit
 * contract as the levels above: changes are undoable steps saved with the world; objects can be
 * renamed, moved, added, deleted and locked; stages can be locked and their dice thrown again.
 */
import { Lock, LockOpen, Redo2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../../components/ui/Icon.tsx";
import { useDialogs } from "../../../components/Dialogs.tsx";
import { useShortcut } from "../../../keys.ts";
import { setNameIn } from "../../../wizard/features/model.ts";
import {
  type KeyframeKind,
  type P,
  type ResolvedKeyframe,
  type SiteBuild,
  type SiteLayer,
  type SiteMakingStage,
  type SiteObject,
  type SiteResult,
  type SiteStageId,
  BUILDING_KINDS,
  DISTRICT_KINDS,
  DISTRICT_KIND,
  KEYFRAME_KINDS,
  OBJECT_WORDS,
  SITE_LAYERS,
  SITE_PATTERNS,
  SITE_STAGES,
  STATE_WORDS,
  STYLES,
  WALL_CHOICES,
  addKeyframeIn,
  addObjectIn,
  buildSite,
  buildingKind,
  deleteKeyframeIn,
  deleteObjectIn,
  lifeOf,
  moveKeyframeIn,
  moveObjectIn,
  regionFor,
  removeSiteIn,
  renameSiteIn,
  resetDistrictIn,
  restoreKeyframeIn,
  restoreObjectIn,
  rollStage,
  setDistrictKindIn,
  setObjectLock,
  setPeriodIn,
  setSiteIn,
  setStageLock,
  siteById,
  siteGeoJson,
  siteStageStatus,
  viewAt,
  drawSite,
  GROUP_COLOUR,
} from "../../../wizard/site/index.ts";
import { addRegionIn, regionById } from "../../../wizard/region/index.ts";
import { updateKeyframeIn } from "../../../wizard/site/edits.ts";
import type { SessionState, WizardSession } from "../session.ts";
import { Seg } from "../Seg.tsx";
import { STATUS_HELP, STATUS_WORDS } from "../viewModel.ts";
import { CrossLayers } from "../PipelinePanel.tsx";
import { useLayout } from "../useLayout.ts";
import { fileName, saveFile } from "../features/png.ts";
import { SiteMap, type SiteOverlays, type SitePick } from "./SiteMap.tsx";
import { SiteTimeBar, yearShort, yearWords } from "./TimeBar.tsx";
import "./site.css";
import { LintBadge } from "../audit/LintBadge.tsx";

type Stage = SiteStageId;
const SPEED_STEPS = 400;

const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

const WALL_ABOUT =
  "Walls are raised where the people have enemies, or the means and the size to hold off any.";

export function SiteScreen({
  session,
  state,
  siteId,
  onSurface,
  onRegion,
  onSystem,
  onSpace,
  onOpenCard,
}: {
  session: WizardSession;
  state: SessionState;
  siteId: string;
  onSurface: () => void;
  onRegion: (id: string) => void;
  onSystem: () => void;
  /** To the space level. */
  onSpace: () => void;
  onOpenCard: () => void;
}) {
  const { inputs, frame } = state;
  const spec = siteById(inputs, siteId)!;
  const dialogs = useDialogs();
  const root = useRef<HTMLDivElement>(null);
  const layout = useLayout(root);
  const phone = layout === "phone";
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [stage, setStage] = useState<Stage>("ground");
  const [layer, setLayer] = useState<SiteLayer>("plan");
  const [overlays, setOverlays] = useState<SiteOverlays>({
    streets: true,
    buildings: true,
    labels: true,
    ruins: false,
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedKf, setSelectedKf] = useState<string | null>(null);
  const [armed, setArmed] = useState<
    { kind: "move"; id: string } | { kind: "add"; building: string } | null
  >(null);
  const [addKind, setAddKind] = useState("house");
  const [year, setYear] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [fit, setFit] = useState<{ seq: number } | null>(null);
  const [filter, setFilter] = useState("");
  const [addFocus, setAddFocus] = useState(false);
  const sheetY = useRef<number | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.scrollingElement?.scrollTo?.(0, 0);
    root.current?.scrollIntoView?.({ block: "start" });
    title.current?.focus({ preventScroll: true });
  }, [siteId]);

  // ---- Making the site: the region first (kept while only the site changes), then the site ----
  const regionKey = useMemo(
    () =>
      JSON.stringify([
        inputs.seed,
        inputs.planet.radiusEarth,
        inputs.planet.seaLevelM,
        inputs.stages.landmarks.nameFlavour,
        inputs.userFeatures.filter((u) => u.kind === "settlement"),
        spec.regionId,
        spec.regionId
          ? regionById(inputs, spec.regionId)
          : inputs.regions.map((r) => [r.id, r.centre, r.widthKm]),
        spec.placeId,
      ]),
    [
      inputs.seed,
      inputs.planet,
      inputs.stages.landmarks.nameFlavour,
      inputs.userFeatures,
      inputs.regions,
      spec.regionId,
      spec.placeId,
    ],
  );
  const siteKey = useMemo(
    () =>
      JSON.stringify([
        inputs.seed,
        inputs.stages.civilisations.years,
        inputs.featureMeta[spec.placeId]?.name,
        { ...spec, name: undefined },
      ]),
    [inputs.seed, inputs.stages.civilisations.years, inputs.featureMeta, spec],
  );
  const regionCache = useRef<{
    key: string;
    frame: unknown;
    value: ReturnType<typeof regionFor>;
  } | null>(null);
  const [made, setMade] = useState<{ result: SiteResult; key: string } | null>(null);
  const [making, setMaking] = useState(false);
  useEffect(() => {
    if (!frame) return;
    setMaking(true);
    const t = window.setTimeout(() => {
      let c = regionCache.current;
      if (!c || c.key !== regionKey || c.frame !== frame) {
        c = { key: regionKey, frame, value: regionFor(frame, inputs, spec) };
        regionCache.current = c;
      }
      const result: SiteResult = c.value
        ? buildSite(frame, inputs, spec, { build: c.value.build, made: c.value.made })
        : {
            ok: false,
            reason: "no-region",
            message:
              "The area round this place cannot be made: the surface lacks heights, climate, water or biomes.",
          };
      setMade({ result, key: siteKey });
      setMaking(false);
    }, 20);
    return () => window.clearTimeout(t);
  }, [frame, regionKey, siteKey]);
  const build: SiteBuild | null = made?.result.ok ? made.result.build : null;
  const failed = made && !made.result.ok ? made.result : null;

  const names = useMemo(() => {
    const m = new Map<string, string>();
    if (build)
      for (const o of build.objects) {
        const own = inputs.featureMeta[o.id]?.name?.trim();
        const made = typeof o.props["name"] === "string" ? o.props["name"].trim() : "";
        m.set(o.id, own || made || kindTitle(o));
      }
    return m;
  }, [build, inputs.featureMeta]);

  // The year stays inside the town's life when the founding moves.
  const founded = build?.timeline.founded ?? 0;
  useEffect(() => {
    if (build) setYear((y) => Math.max(build.timeline.founded, Math.min(0, y)));
  }, [build?.timeline.founded]);
  const view = useMemo(() => (build ? viewAt(build, year) : null), [build, year]);

  // Playing: the years run on; the speed is how many of a few hundred steps go by in a second.
  useEffect(() => {
    if (!playing || !build) return;
    const stepYears = Math.max(1, Math.round((-build.timeline.founded / SPEED_STEPS) * speed * 4));
    const t = window.setInterval(() => {
      setYear((y) => {
        if (y >= 0) {
          setPlaying(false);
          return 0;
        }
        return Math.min(0, y + stepYears);
      });
    }, 100);
    return () => window.clearInterval(t);
  }, [playing, speed, build]);

  const jump = (dir: -1 | 1) => {
    if (!build) return;
    const ks = build.timeline.keyframes;
    const target =
      dir === 1 ? ks.find((k) => k.year > year) : [...ks].reverse().find((k) => k.year < year);
    setPlaying(false);
    if (target) {
      setYear(target.year);
      setSelectedKf(target.id);
    } else setYear(dir === 1 ? 0 : founded);
  };
  useShortcut("world.prevMonth", () => (build ? jump(-1) : false));
  useShortcut("world.nextMonth", () => (build ? jump(1) : false));

  // Escape: close the picked object first; with nothing picked and no play running, go back to the region.
  const regionBack = !!spec.regionId && !!regionById(inputs, spec.regionId);
  const escRef = useRef<() => void>(() => undefined);
  escRef.current = () => {
    if (armed) return;
    if (selected) setSelected(null);
    else if (!playing && regionBack) onRegion(spec.regionId!);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      if (document.querySelector('dialog[open], [role="dialog"], [role="menu"]')) return;
      escRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!selected) return;
    // The card is at the top of the panel (desktop) or a sheet over the map (phone): bring it into view.
    window.setTimeout(
      () =>
        phone
          ? document.querySelector(".si-map")?.scrollIntoView({ block: "nearest" })
          : document.getElementById("si-card")?.scrollIntoView({ block: "nearest" }),
      0,
    );
  }, [selected, phone]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [stage]);

  const edit = (label: string, fn: Parameters<WizardSession["edit"]>[1], key?: string) =>
    void session.edit(label, fn, key);

  // ---- Picking on the map ----
  const pick: SitePick | undefined = useMemo(() => {
    if (!armed || !build) return undefined;
    return {
      on: true,
      label:
        armed.kind === "move"
          ? "Tap the map to put it down"
          : `Tap the map to add a ${buildingKind(armed.building).title.toLowerCase()}`,
      onCancel: () => setArmed(null),
      onPick: (at: P) => {
        const a = armed;
        setArmed(null);
        if (a.kind === "move") edit("Move an object", (d) => moveObjectIn(d, siteId, a.id, at));
        else {
          let id = "";
          void session
            .edit(
              "Add a building",
              (d) =>
                void (id = addObjectIn(
                  d,
                  siteId,
                  a.building,
                  at,
                  year,
                  build.pattern === "grid" ? build.plan.ctx.gridAngle : 0,
                )),
            )
            .then(() => setSelected(id));
        }
      },
    };
  }, [armed, build, year, siteId]);
  useEffect(() => {
    if (armed)
      document.querySelector(".si-map")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [armed]);

  const toggleStageLock = (id: SiteMakingStage) => {
    if (!build) return;
    edit(spec.frozen[id] ? "Unlock a stage" : "Lock a stage", (d) =>
      setStageLock(d, siteId, id, spec.frozen[id] ? null : build.plan.stages[id]),
    );
  };

  const selObj = selected && build ? (build.byId.get(selected) ?? null) : null;
  const selView = selected && view ? (view.objects.find((v) => v.o.id === selected) ?? null) : null;
  const sizeWords = build
    ? `${build.sz.cls.title}, ${build.intake.pop.toLocaleString("en")} people now`
    : "";

  // ---- The pipeline ----
  const counts = useMemo((): Record<Stage, string> => {
    if (!build || !view)
      return {
        ground: "",
        streets: "",
        districts: "",
        walls: "",
        buildings: "",
        landmarks: "",
        time: "",
      };
    // Every count is for the year on the map.
    const streets = view.objects.filter((v) => v.o.kind === "street").length;
    const ds = view.objects.filter((v) => v.o.kind === "district").length;
    const bs = view.objects.filter((v) => v.o.stage === "buildings").length;
    const gates = view.objects.filter((v) => v.o.kind === "gate").length;
    const wallYear = build.timeline.wallYear;
    return {
      ground: `${Math.round(build.ground.widthM).toLocaleString("en")} m across`,
      streets: plural(streets, "street"),
      districts: build.sz.pop < 1500 ? "none (too small)" : plural(ds, "district"),
      walls: !build.hasWall
        ? "no walls"
        : wallYear !== null && view.year < wallYear
          ? `no wall yet (raised ${yearWords(wallYear).toLowerCase()})`
          : plural(gates, "gate"),
      buildings: plural(bs, "building"),
      landmarks: plural(
        view.objects.filter((v) => v.o.stage === "landmarks" && v.o.props["landmark"] === true)
          .length,
        "landmark",
      ),
      time: plural(build.timeline.keyframes.length, "event"),
    };
  }, [build, view]);

  const pipeline = (
    <nav className="ww-pipeline rg-pipeline" aria-label="Site pipeline">
      <h2>
        Site stages
        {view && view.year < 0 ? (
          <span className="si-asof"> · as of {yearWords(view.year).toLowerCase()}</span>
        ) : null}
      </h2>
      <ol>
        {SITE_STAGES.map((s) => {
          const status0 = build ? siteStageStatus(spec, s.id) : "empty";
          // Choices made in the panel are not hand edits: they read as "Your settings", in the generated colour.
          const status = status0 === "settings" ? "generated" : status0;
          const statusWord = status0 === "settings" ? "Your settings" : STATUS_WORDS[status];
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
                aria-label={`${s.number} ${s.title}, ${statusWord}`}
                onClick={() => {
                  setStage(s.id);
                  setArmed(null);
                }}
              >
                <b className="ww-num" aria-hidden="true">
                  {s.number}
                </b>
                <span className="ww-stage-title">{s.title}</span>
                <span className="ww-stage-sub">
                  <span
                    className={`ww-chip is-${status}`}
                    title={STATUS_HELP[status]}
                    data-status={status}
                  >
                    <i aria-hidden="true" />
                    <span className="ww-chip-word">{statusWord}</span>
                  </span>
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
                  onClick={() => toggleStageLock(s.id as SiteMakingStage)}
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
          ...(build && !build.regionMade && spec.regionId
            ? [
                {
                  id: "region",
                  title: "‹ Back to the region",
                  selected: false,
                  action: true,
                  onClick: () => onRegion(spec.regionId!),
                },
              ]
            : []),
          {
            id: "surface",
            title: "‹ Back to the surface",
            selected: false,
            action: true,
            onClick: onSurface,
          },
        ]}
      />
    </nav>
  );

  // ---- Helpers for the stage panels ----
  const rollButton = (id: SiteMakingStage) => (
    <button
      type="button"
      className="ww-ghost"
      disabled={!!spec.frozen[id]}
      title={
        spec.frozen[id]
          ? "Unlock the stage to roll it again"
          : "Throw the dice again: a different layout, with the same rules"
      }
      onClick={() => edit("Roll a stage again", (d) => rollStage(d, siteId, id))}
    >
      Roll again
    </button>
  );
  const lockButton = (id: SiteMakingStage) => (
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

  const stageControls = (): React.ReactNode => {
    const s = SITE_STAGES.find((x) => x.id === stage)!;
    const b = build;
    return (
      <section className="ww-controls" aria-labelledby="si-ctl-h">
        <h2 id="si-ctl-h" ref={heading} tabIndex={-1}>
          {s.number}. {s.title}
        </h2>
        {stage === "ground" && b && (
          <>
            <p className="ww-hint">
              The site takes in the place&rsquo;s record and the region round it: its size, people,
              culture and technology, why it stands where it does, the land, water and roads that
              reach it. Nothing here is typed by hand unless you override it below.
            </p>
            <IntakeCard b={b} />
            <label className="si-field">
              <span>Map width, metres</span>
              <input
                type="number"
                min={200}
                max={12000}
                step={50}
                aria-label="Map width in metres"
                defaultValue={spec.widthM ?? b.ground.widthM}
                key={`w${b.ground.widthM}`}
                onBlur={(e) => {
                  const v = Math.round(Number(e.currentTarget.value));
                  if (v >= 200 && v <= 12000 && v !== (spec.widthM ?? b.ground.widthM))
                    edit("Change the map width", (d) => setSiteIn(d, siteId, { widthM: v }));
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </label>
            <label className="si-field">
              <span>People at its largest</span>
              <input
                type="number"
                min={1}
                max={2000000}
                step={10}
                aria-label="People at its largest"
                defaultValue={b.intake.peak}
                key={`p${b.intake.peak}`}
                onBlur={(e) => {
                  const v = Math.round(Number(e.currentTarget.value));
                  if (v >= 1 && v !== b.intake.peak)
                    edit("Override the people", (d) => setSiteIn(d, siteId, { popOverride: v }));
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </label>
            <div className="rg-buttons">
              <button
                type="button"
                className="ww-ghost"
                disabled={spec.widthM === null && spec.popOverride === null}
                onClick={() =>
                  edit("Back to what the world says", (d) =>
                    setSiteIn(d, siteId, { widthM: null, popOverride: null }),
                  )
                }
              >
                Use what the world says
              </button>
              <button
                type="button"
                className="ww-ghost"
                onClick={() => setFit({ seq: (fit?.seq ?? 0) + 1 })}
              >
                Fit the town in the map
              </button>
            </div>
            <GroundFacts b={b} />
            <p className="ww-hint st-later">
              <b>Coming later:</b> shaping the ground by hand (raise, lower, level a building site,
              cut a channel), springs, trees and undergrowth as editable layers, seasons on the map,
              underground levels for caves and mines, and the other kinds of site (a fort, a
              monastery, a ruin, a cave, a camp, a ship).
            </p>
          </>
        )}
        {stage === "streets" && b && (
          <>
            <p className="ww-hint">
              The roads of the region come in at the edge of the map and become the main streets,
              running to the middle by the cheapest way over the ground. A bridge stands where a
              street crosses a river. The rest grows by the pattern.
            </p>
            <Seg
              label="Growth pattern"
              className="ww-seg st-seg si-seg4"
              items={SITE_PATTERNS.map((p) => ({
                id: p.id,
                text: p.title,
                on: spec.pattern === p.id,
                title: p.about,
                onClick: () =>
                  edit("Change the growth pattern", (d) => setSiteIn(d, siteId, { pattern: p.id })),
              }))}
            />
            <PatternSketches />
            <p className="ww-hint" data-testid="pattern-about">
              {spec.pattern === "auto"
                ? `By place: ${SITE_PATTERNS.find((p) => p.id === b.pattern)?.title.toLowerCase()}. ${SITE_PATTERNS.find((p) => p.id === b.pattern)?.about}`
                : SITE_PATTERNS.find((p) => p.id === spec.pattern)?.about}
            </p>
            <ul className="rg-facts">
              <li>
                {b.objects.filter((o) => o.kind === "street" && o.props["class"] === "main").length}{" "}
                main streets from{" "}
                {b.ground.entries.length > 0
                  ? `${b.ground.entries.length} ${b.ground.entries.length === 1 ? "road" : "roads"} of the region`
                  : "tracks made for the site (the region has no road here)"}
              </li>
              <li>
                {b.objects.filter((o) => o.kind === "street" && o.props["class"] !== "main").length}{" "}
                streets and lanes
              </li>
              <li>
                {b.objects.filter((o) => o.kind === "bridge").length} bridges,{" "}
                {b.objects.filter((o) => o.kind === "ford").length} fords
              </li>
            </ul>
            <div className="rg-buttons">
              {rollButton("streets")}
              {lockButton("streets")}
            </div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> drawing and editing streets and paths by hand (their width and
              kind), streets along the contour lines on a hillside, game trails and forgotten tracks
              for uninhabited sites, and steps over steep ground.
            </p>
          </>
        )}
        {stage === "districts" && b && (
          <>
            <p className="ww-hint">
              Quarters come with towns: a market, homes, crafts, a harbour where there is one, a
              temple, the rich on the high ground and the poor on the low. Round the town the land
              is fields, meadows and wood, and the wood is cleared as the town grows.
            </p>
            {b.sz.pop < 1500 ? (
              <p className="si-empty" data-testid="no-districts">
                A {b.sz.cls.title.toLowerCase()} of {b.intake.peak.toLocaleString("en")} people is
                too small to have districts. They begin at about 1,500 people. The land round it is
                still shown as fields and wood.
              </p>
            ) : (
              <ul className="si-list" aria-label="Districts">
                {b.objects
                  .filter((o) => o.kind === "district")
                  .map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        className={selected === o.id ? "is-selected" : ""}
                        aria-pressed={selected === o.id}
                        onClick={() => {
                          setLayer("districts");
                          setSelected(o.id);
                        }}
                      >
                        <i
                          style={{
                            background: DISTRICT_KIND.get(String(o.props["district"]))?.colour,
                          }}
                          aria-hidden="true"
                        />
                        <span>{names.get(o.id)}</span>
                        <small>{DISTRICT_KIND.get(String(o.props["district"]))?.title}</small>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
            <p className="ww-hint">
              {(() => {
                const fields = b.objects.filter((o) => o.kind === "field").length;
                const trees = b.objects.filter((o) => o.kind === "tree").length;
                return `${fields} fields and meadows, ${trees.toLocaleString("en")} trees on the map.`;
              })()}
            </p>
            <div className="rg-buttons">
              {rollButton("districts")}
              {lockButton("districts")}
            </div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> drawing a district&rsquo;s boundary by hand, painting fields and
              orchards, a clearing brush for the wood, and districts for sites that are not
              settlements.
            </p>
          </>
        )}
        {stage === "walls" && b && (
          <>
            <p className="ww-hint">
              {WALL_ABOUT} A gate stands where each road from the region meets the wall.
            </p>
            <Seg
              label="Walls"
              className="ww-seg st-seg"
              items={WALL_CHOICES.map((w) => ({
                id: w.id,
                text: w.title,
                on: spec.walls === w.id,
                onClick: () =>
                  edit("Change the walls", (d) => setSiteIn(d, siteId, { walls: w.id })),
              }))}
            />
            <ul className="rg-facts">
              {b.hasWall ? (
                <>
                  <li>
                    {b.timeline.wallYear !== null
                      ? `Raised ${yearWords(b.timeline.wallYear)}`
                      : "No wall event: the wall never goes up"}
                  </li>
                  <li>
                    {b.plan.gates.length} {b.plan.gates.length === 1 ? "gate" : "gates"}:{" "}
                    {b.objects
                      .filter((o) => o.kind === "gate")
                      .map((o) => names.get(o.id))
                      .join(", ") || "none, the roads end outside"}
                  </li>
                  <li>{b.objects.filter((o) => o.kind === "tower").length} towers</li>
                </>
              ) : (
                <li data-testid="no-walls">
                  No walls.{" "}
                  {b.sz.classId === "hamlet" || b.sz.classId === "village"
                    ? "A place this small has no wall."
                    : "Nothing in its history asked for one."}{" "}
                  Choose Walled, or add a New wall event, to build one.
                </li>
              )}
            </ul>
            <div className="rg-buttons">
              {rollButton("walls")}
              {lockButton("walls")}
            </div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> redrawing the wall as a path by hand, towers and gates you place
              yourself, and a wall that grows ring by ring as the town does.
            </p>
          </>
        )}
        {stage === "buildings" && b && view && (
          <>
            <p className="ww-hint">
              Plots along the streets, filled by the district, the people and what the place needs:
              homes, workshops, inns, granaries, mills by the river, warehouses at the quay. The
              number is limited by the people; in a great city one block stands for several
              buildings. Style follows the climate and the culture:{" "}
              {STYLES.find((x) => x.id === b.intake.style)?.title.toLowerCase()}.
            </p>
            <ul className="rg-facts">
              {[...view.standing.entries()]
                .filter(([k]) => BUILDING_KINDS.some((x) => x.id === k && !x.landmark))
                .sort((x, y) => y[1] - x[1])
                .slice(0, 8)
                .map(([k, n]) => (
                  <li key={k}>
                    {n.toLocaleString("en")} {buildingKind(k).title.toLowerCase()}
                    {n === 1 ? "" : "s"}
                  </li>
                ))}
            </ul>
            <div className="rg-buttons si-add-row">
              <label>
                <span className="ww-sr">Kind of building</span>
                <select
                  aria-label="Kind of building to add"
                  value={addKind}
                  onChange={(e) => setAddKind(e.target.value)}
                >
                  {BUILDING_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.title}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="ww-ghost"
                aria-pressed={armed?.kind === "add"}
                onClick={() =>
                  setArmed(armed?.kind === "add" ? null : { kind: "add", building: addKind })
                }
              >
                {armed?.kind === "add" ? "Click the map…" : `Add it at ${yearShort(year)}`}
              </button>
            </div>
            <div className="rg-buttons">
              {rollButton("buildings")}
              {lockButton("buildings")}
            </div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> turning and resizing a building, your own kinds of building saved
              as templates, and floor plans for the important ones (an inn, a hall, a cave).
            </p>
          </>
        )}
        {stage === "landmarks" && b && (
          <>
            <p className="ww-hint">
              The great buildings and the open places: the square, the temple, the market hall, the
              keep, a mill on the river, the mine on its hill, the quay and the piers of a harbour.
              Pick one to name it, move it or set the years it stands.
            </p>
            <ul className="si-list" aria-label="Landmarks">
              {b.objects
                .filter(
                  (o) =>
                    o.stage === "landmarks" && o.props["landmark"] === true && o.kind !== "boat",
                )
                .map((o) => (
                  <li key={o.id}>
                    <button
                      type="button"
                      className={selected === o.id ? "is-selected" : ""}
                      aria-pressed={selected === o.id}
                      onClick={() => setSelected(o.id)}
                    >
                      <span>{names.get(o.id)}</span>
                      <small>{kindTitle(o)}</small>
                    </button>
                  </li>
                ))}
            </ul>
            <div className="rg-buttons">
              {rollButton("landmarks")}
              {lockButton("landmarks")}
            </div>
            <p className="ww-hint st-later">
              <b>Coming later:</b> points of interest by kind and number (a hidden treasure, a
              secret way, an anomaly), a battlefield or a ruler&rsquo;s grave from the history,
              residents with skills or AI entries, and links to encyclopedia entries.
            </p>
          </>
        )}
        {stage === "time" && b && (
          <TimeStage
            b={b}
            phone={phone}
            addFocus={addFocus}
            onAddFocused={() => setAddFocus(false)}
            year={year}
            selectedKf={selectedKf}
            onSelectKf={setSelectedKf}
            onYear={setYear}
            edit={edit}
            siteId={siteId}
            names={names}
          />
        )}
      </section>
    );
  };

  // ---- The picked object ----
  const placeCard = selObj && b2(build) && (
    <ObjectCard
      b={build!}
      o={selObj}
      v={selView}
      year={year}
      name={names.get(selObj.id) ?? ""}
      locked={!!spec.pinned[selObj.id]}
      armedMove={armed?.kind === "move" && armed.id === selObj.id}
      onMove={() =>
        setArmed(
          armed?.kind === "move" && armed.id === selObj.id ? null : { kind: "move", id: selObj.id },
        )
      }
      edit={edit}
      siteId={siteId}
      onClose={() => setSelected(null)}
      onDelete={async () => {
        const ok = await dialogs.confirm({
          title: `Delete ${names.get(selObj.id) ?? "this"}?`,
          body: "It is taken off the map in every year. You can undo this, or bring it back from Deleted.",
          action: "Delete",
          danger: true,
        });
        if (!ok) return;
        edit("Delete an object", (d) => deleteObjectIn(d, siteId, selObj.id));
        setSelected(null);
      }}
      districtKinds={build!.sz.pop >= 1500}
    />
  );

  const rows = useMemo(() => {
    if (!build) return [];
    const q = filter.trim().toLowerCase();
    return build.objects
      .filter(
        (o) =>
          (o.stage === "landmarks" && o.props["landmark"] === true) ||
          o.kind === "gate" ||
          o.kind === "bridge" ||
          o.kind === "ford" ||
          o.props["own"] === true,
      )
      .map((o) => ({ o, name: names.get(o.id) ?? "" }))
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, c) => a.name.localeCompare(c.name));
  }, [build, names, filter]);

  const list = build && stage !== "time" && (
    <section className="rg-places" aria-labelledby="si-places-h">
      <h3 id="si-places-h">In this site</h3>
      <input
        type="search"
        aria-label="Filter the objects"
        placeholder="Filter by name"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <ul className="rg-place-list">
        {rows.slice(0, 60).map(({ o, name }) => (
          <li key={o.id}>
            <button
              type="button"
              aria-pressed={selected === o.id}
              className={selected === o.id ? "is-selected" : ""}
              onClick={() => setSelected(selected === o.id ? null : o.id)}
            >
              <span>{name}</span>
              <small>
                {kindTitle(o)}
                {spec.pinned[o.id] ? " · locked" : ""}
              </small>
            </button>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="ww-hint">Nothing matches.</p>}
      {build.deleted.length > 0 && (
        <details className="rg-deleted">
          <summary>Deleted ({build.deleted.length})</summary>
          <ul>
            {build.deleted.map((id) => (
              <li key={id}>
                <span>{inputs.featureMeta[id]?.name ?? id}</span>
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() =>
                    edit("Bring an object back", (d) => restoreObjectIn(d, siteId, id))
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

  const legend = build
    ? [
        { colour: GROUP_COLOUR.home, label: "Homes" },
        { colour: GROUP_COLOUR.trade, label: "Trades and stores" },
        { colour: GROUP_COLOUR.faith, label: "Temple or chapel" },
        { colour: GROUP_COLOUR.rule, label: "Keep, hall or barracks" },
        { colour: GROUP_COLOUR.market, label: "Market" },
        { colour: "#eadfc2", label: "Street" },
        { colour: "#b6b0a6", label: "Wall, with towers and gates" },
        { colour: "#a98c5e", label: "Bridge" },
        { colour: "#cdbf9a", label: "Ford" },
        { colour: "#b79f78", label: "Quay and pier" },
        { colour: "#e2d28a", label: "Fields" },
        { colour: "#b7cf8f", label: "Meadow" },
        { colour: "#6f9462", label: "Trees (cleared as the town grows)" },
        { colour: "#a9c8bc", label: "Marsh" },
        { colour: "#5f9cc0", label: "Water" },
        { colour: "#b9b1a2", label: "Ruin (outline)" },
        { colour: "#3a2f2c", label: "Burnt" },
      ]
    : [];

  const bar = build && view && (
    <SiteTimeBar
      timeline={build.timeline}
      year={year}
      onYear={(y) => {
        setPlaying(false);
        setYear(y);
      }}
      playing={playing}
      onPlay={() => {
        if (!playing && year >= 0) setYear(build.timeline.founded);
        setPlaying((p) => !p);
      }}
      speed={speed}
      onSpeed={setSpeed}
      onJump={jump}
      selectedKeyframe={selectedKf}
      onPickKeyframe={(id) => {
        setSelectedKf(id);
        setStage("time");
      }}
      peak={build.intake.peak}
      onAdd={() => {
        // One way in: the add row of the Time and events stage, with the kind to choose.
        setStage("time");
        setAddFocus(true);
      }}
    />
  );

  // The events at this year, up to two (the tag names them, so the bar's marks need not).
  const tagEvents = view
    ? (build?.timeline.keyframes
        .filter((k) => Math.abs(k.year - year) <= Math.max(2, -founded * 0.01))
        .slice(0, 2)
        .map((k) => k.label)
        .join("; ") ?? "")
    : "";
  const sketch = state.fullPending;
  const placeName = build?.intake.name ?? spec.name;
  const regionSaved = !!spec.regionId && !!regionById(inputs, spec.regionId);
  return (
    <div
      className="ww rg si"
      ref={root}
      data-level="site"
      data-layout={layout}
      data-resolution={frame?.n ?? 0}
    >
      <div className="ww-page">
        <header className="ww-head">
          {phone ? (
            <div className="ww-head-links">
              <button
                type="button"
                className="ww-back ww-back-btn"
                onClick={() => (regionSaved ? onRegion(spec.regionId!) : onSurface())}
              >
                &lsaquo;{" "}
                {regionSaved ? regionById(inputs, spec.regionId!)!.name : `${inputs.name} surface`}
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
                {regionSaved && (
                  <li>
                    <button
                      type="button"
                      className="ww-crumb"
                      onClick={() => onRegion(spec.regionId!)}
                    >
                      {regionById(inputs, spec.regionId!)!.name}
                    </button>
                  </li>
                )}
                <li>
                  <b aria-current="page">{spec.name}</b>
                </li>
              </ol>
            </nav>
          )}
          <div className="ww-title">
            <h1 className="ww-name" ref={title} tabIndex={-1}>
              <input
                aria-label="Site name"
                key={spec.name}
                defaultValue={spec.name}
                maxLength={120}
                onBlur={(e) => {
                  const v = e.currentTarget.value;
                  if (v.trim() && v.trim() !== spec.name)
                    void session.edit("Rename a site", (d) => renameSiteIn(d, siteId, v));
                  else e.currentTarget.value = spec.name;
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </h1>
            <div className="ww-head-row">
              {regionSaved && (
                <button
                  type="button"
                  className="ww-ghost si-back"
                  data-testid="site-back-region"
                  title="Back to the region (Escape)"
                  onClick={() => onRegion(spec.regionId!)}
                >
                  &lsaquo; {regionById(inputs, spec.regionId!)!.name} region
                </button>
              )}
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
              {build && (
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() => setStage("time")}
                  data-testid="site-export-open"
                >
                  Export&hellip;
                </button>
              )}
            </div>
            <span className={`ww-save is-${state.save.state}`} role="status">
              {state.save.message}
            </span>
          </div>
        </header>
        <div className="ww-body">
          <div className="ww-left">{pipeline}</div>
          <section className="ww-center" aria-label="Site map">
            <div className="ww-toolbar" role="toolbar" aria-label="Map tools">
              <Seg
                label="Layers"
                className="ww-seg"
                items={SITE_LAYERS.map((l) => ({
                  id: l.id,
                  text: l.title,
                  on: layer === l.id,
                  onClick: () => setLayer(l.id),
                }))}
              />
              <Seg
                label="Overlays"
                className="ww-seg"
                items={(
                  [
                    ["streets", "Streets"],
                    ["buildings", "Buildings"],
                    ["labels", "Names"],
                    ["ruins", "Ruins"],
                  ] as const
                ).map(([k, text]) => ({
                  id: k,
                  text,
                  on: overlays[k],
                  onClick: () => setOverlays({ ...overlays, [k]: !overlays[k] }),
                }))}
              />
            </div>
            {build && !build.regionMade ? null : build ? (
              <p className="si-banner" data-testid="site-no-region">
                <span>
                  No region is kept here: the ground comes from an area of 200 km made for this
                  site, and it follows the surface.
                </span>
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() => {
                    const pos = build.region.grid.centre;
                    edit("Keep the area as a region", (d) => {
                      const r = addRegionIn(d, pos as [number, number, number], 200, 96);
                      setSiteIn(d, siteId, {});
                      const s = siteById(d, siteId);
                      if (s) s.regionId = r.id;
                    });
                  }}
                >
                  Keep it as a region
                </button>
              </p>
            ) : null}
            {build && view ? (
              <SiteMap
                build={build}
                view={view}
                layer={layer}
                overlays={overlays}
                names={names}
                selected={selected}
                onSelect={setSelected}
                pick={pick}
                fit={fit}
                label={`Map of ${placeName}, ${yearWords(year)}. Drag or use the arrow keys to move it, the wheel or plus and minus to zoom.`}
              >
                <p className="si-tag" data-testid="site-tag" aria-live="off">
                  {yearWords(year)} &middot; {view.pop.toLocaleString("en")} people
                  {tagEvents ? ` · ${tagEvents}` : ""}
                </p>
                <details className="rg-legend" data-occupies data-nodrag>
                  <summary>Key</summary>
                  <ul data-testid="site-key">
                    {legend.map((l) => (
                      <li key={l.label}>
                        <i style={{ background: l.colour }} aria-hidden="true" />
                        {l.label}
                      </li>
                    ))}
                  </ul>
                </details>
                {phone && selObj && (
                  <div
                    className="si-sheet"
                    data-nodrag
                    data-occupies
                    data-testid="site-sheet"
                    onTouchStart={(e) => {
                      sheetY.current = e.touches[0]?.clientY ?? null;
                    }}
                    onTouchEnd={(e) => {
                      const y0 = sheetY.current;
                      const y1 = e.changedTouches[0]?.clientY;
                      sheetY.current = null;
                      // A swipe down closes it.
                      if (y0 !== null && y1 !== undefined && y1 - y0 > 70) setSelected(null);
                    }}
                  >
                    {placeCard}
                  </div>
                )}
                {layer === "districts" && build.sz.pop < 1500 && (
                  <p className="rg-note si-nodistricts" role="status" data-nodrag data-occupies>
                    Too small for districts (they begin at about 1,500 people).
                  </p>
                )}
                {(making || sketch) && (
                  <p className="rg-note" role="status" data-nodrag data-occupies>
                    {making
                      ? "Making the site…"
                      : "Sketch: the full-size surface is on its way, and the site will be made again from it."}
                  </p>
                )}
              </SiteMap>
            ) : failed ? (
              <div className="ww-map rg-map rg-none" data-sea="off" data-testid="site-failed">
                <p role="status">{failed.message}</p>
                <div className="rg-buttons">
                  <button type="button" className="ww-ghost" onClick={onSurface}>
                    Back to the surface
                  </button>
                  <button
                    type="button"
                    className="ww-ghost"
                    onClick={async () => {
                      const ok = await dialogs.confirm({
                        title: `Remove ${spec.name}?`,
                        body: "The site's own work (events, edits, locks) goes with it. You can undo this.",
                        action: "Remove",
                        danger: true,
                      });
                      if (!ok) return;
                      await session.edit("Remove a site", (d) => removeSiteIn(d, siteId));
                      onSurface();
                    }}
                  >
                    Remove this site
                  </button>
                </div>
              </div>
            ) : (
              <div className="ww-map rg-map rg-none" data-sea="off">
                <p role="status">
                  {!frame
                    ? "The surface is not built yet. Go back to the surface and build the world: a site is made from it."
                    : "Making the site…"}
                </p>
                {!frame && (
                  <button type="button" className="ww-ghost" onClick={onSurface}>
                    Back to the surface
                  </button>
                )}
              </div>
            )}
            {bar}
          </section>
          <div className="ww-right">
            {!phone && placeCard}
            {stageControls()}
            {list}
            {build && (
              <div className="rg-buttons">
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={async () => {
                    const ok = await dialogs.confirm({
                      title: `Remove ${spec.name}?`,
                      body: "The site's own work (events, edits, locks) goes with it. You can undo this.",
                      action: "Remove",
                      danger: true,
                    });
                    if (!ok) return;
                    await session.edit("Remove a site", (d) => removeSiteIn(d, siteId));
                    onSurface();
                  }}
                >
                  Remove this site
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <p className="ww-sr" role="status">
        {armed ? "Click the map to put it down." : ""}
      </p>
      <p className="ww-sr" role="status" data-testid="site-live">
        {sizeWords}
      </p>
      <p className="ww-sr" role="status" data-testid="site-year-live">
        {playing || !build
          ? ""
          : `${yearWords(year)}, ${(view?.pop ?? 0).toLocaleString("en")} people`}
      </p>
    </div>
  );
}

const b2 = (b: SiteBuild | null): boolean => b !== null;

/** What a kind of object is called. */
function kindTitle(o: SiteObject): string {
  if (o.kind === "district")
    return DISTRICT_KIND.get(String(o.props["district"]))?.title ?? "District";
  if (o.kind === "street")
    return o.props["class"] === "main"
      ? "Main street"
      : o.props["class"] === "lane"
        ? "Lane"
        : "Street";
  const bk = BUILDING_KINDS.find((k) => k.id === o.kind);
  return bk?.title ?? OBJECT_WORDS[o.kind] ?? o.kind;
}

// ---- The intake card ------------------------------------------------------------------------------------------

function IntakeCard({ b }: { b: SiteBuild }) {
  const i = b.intake;
  const g = b.ground;
  const water: string[] = [];
  if (g.coast) water.push(g.coast.synthetic ? "the sea (just off the map's edge)" : "the sea");
  if (g.river) water.push(`a river about ${Math.round(g.river.width)} m wide`);
  if (water.length === 0) water.push("no sea or river on this map");
  const wantsSea = i.port || /coast|shore|mouth|sheltered/.test(i.reasons.join(" "));
  const waterText =
    wantsSea && !g.coast
      ? `${water.join(" and ")} (the region puts the coast ${
          g.seaOffMap !== null
            ? `about ${Math.max(1, Math.round(g.seaOffMap / 1000)).toLocaleString("en")} km away`
            : "far away"
        }, off this map)`
      : water.join(" and ");
  const nowPop = Math.round(b.timeline.popAt(0));
  const setSize = b.spec.popOverride !== null;
  const rows: [string, string][] = [
    [
      "Place",
      `${i.name}, opened from ${b.regionMade ? "an area made for this site" : `the region${b.spec.regionId ? "" : " that holds it"}`}`,
    ],
    [
      "Size",
      `${b.sz.cls.title}: about ${nowPop.toLocaleString("en")} people now${i.ended !== null ? " (it was given up)" : ""}, ${i.peak.toLocaleString("en")} at its largest${setSize ? ` (you set it; the world says ${i.pop.toLocaleString("en")})` : ""}`,
    ],
    ["Founded", yearWords(i.founded)],
    [
      "People",
      [...new Set([i.race, i.peopleName, i.cultureName].filter(Boolean))].join(", ") || "Unnamed",
    ],
    ["Faith", i.religionName || "None recorded"],
    ["Technology", i.era],
    ["Why here", i.reasons.length ? i.reasons.join(", ") : "No reason recorded"],
    ["Water", waterText],
    [
      "Ways in",
      g.entries.length === 0
        ? "none from the region; the site makes its own"
        : `${g.entries.length} (${g.entries.map((e) => ["path", "road", "main road"][e.cls - 1]).join(", ")})`,
    ],
    [
      "Resources",
      [i.deposit ? i.deposit.name : "", ...i.goods].filter(Boolean).join(", ") || "None noted",
    ],
    ["Building style", STYLES.find((s) => s.id === i.style)?.title ?? ""],
  ];
  return (
    <dl className="si-intake" data-testid="site-intake" aria-label="Input from the region">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A line sketch of each growth pattern, so the author sees the difference before choosing. */
function PatternSketches() {
  return (
    <div className="si-patterns" aria-hidden="true" data-testid="pattern-sketches">
      <figure>
        <svg viewBox="0 0 120 60">
          <path d="M5 40 C25 10 45 55 62 30 S100 5 115 25" />
          <path d="M20 55 C30 35 50 40 62 30 C70 22 80 45 105 52" />
          <path d="M62 30 C60 20 66 10 58 3" />
          <path d="M40 22 C48 28 54 26 62 30" />
        </svg>
        <figcaption>Organic</figcaption>
      </figure>
      <figure>
        <svg viewBox="0 0 120 60">
          <path d="M10 10H110M10 25H110M10 40H110M10 55H110M25 5V58M50 5V58M75 5V58M100 5V58" />
        </svg>
        <figcaption>Planned grid</figcaption>
      </figure>
      <figure>
        <svg viewBox="0 0 120 60">
          <circle cx="60" cy="30" r="9" />
          <circle cx="60" cy="30" r="19" />
          <circle cx="60" cy="30" r="28" />
          <path d="M60 2V58M32 30H88M40 10L80 50M80 10L40 50" />
        </svg>
        <figcaption>Fortified</figcaption>
      </figure>
    </div>
  );
}

function GroundFacts({ b }: { b: SiteBuild }) {
  const g = b.ground;
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < g.rel.length; k++) {
    if (g.water[k] === 1) continue;
    lo = Math.min(lo, g.rel[k]!);
    hi = Math.max(hi, g.rel[k]!);
  }
  const tl = b.timeline;
  const now = tl.popAt(0);
  let peakPop = 0;
  let peakYear = 0;
  for (const p of tl.points) {
    const pp = tl.popAt(p.year);
    if (pp > peakPop) {
      peakPop = pp;
      peakYear = p.year;
    }
  }
  const shrunk = peakPop > 0 && now < peakPop * 0.9;
  return (
    <ul className="rg-facts" data-testid="ground-facts">
      <li>
        {Math.round(g.widthM).toLocaleString("en")} m across; the town is built up to about{" "}
        {Math.round(b.sz.rPeak).toLocaleString("en")} m from its middle at its largest
      </li>
      <li>
        {Number.isFinite(lo)
          ? `Ground from ${Math.round(lo)} to ${Math.round(hi)} m above the sea`
          : "No dry ground on this map"}
        ; {Math.round(g.waterShare * 100)}% water
        {g.marshShare > 0.005 ? `, ${Math.round(g.marshShare * 100)}% marsh` : ""}
      </li>
      {shrunk && (
        <li data-testid="shrunk">
          Smaller than at its height: {now.toLocaleString("en")} people now,{" "}
          {peakPop.toLocaleString("en")} about {yearWords(peakYear).toLowerCase()}.
        </li>
      )}
      <li>
        {b.pattern === "grid"
          ? "Planned on a grid"
          : b.pattern === "fortified"
            ? "Fortified round a citadel"
            : "Grown by itself, round the crossing"}
      </li>
      <li>Made in {Math.round(b.ms)} ms</li>
    </ul>
  );
}

// ---- A picked object -----------------------------------------------------------------------------------------

function ObjectCard({
  b,
  o,
  v,
  year,
  name,
  locked,
  armedMove,
  onMove,
  edit,
  siteId,
  onClose,
  onDelete,
  districtKinds,
}: {
  b: SiteBuild;
  o: SiteObject;
  v: ReturnType<typeof viewAt>["objects"][number] | null;
  year: number;
  name: string;
  locked: boolean;
  armedMove: boolean;
  onMove: () => void;
  edit: (label: string, fn: Parameters<WizardSession["edit"]>[1], key?: string) => void;
  siteId: string;
  onClose: () => void;
  onDelete: () => void;
  districtKinds: boolean;
}) {
  const bk = BUILDING_KINDS.find((k) => k.id === o.kind);
  const life = lifeOf(b, o.id);
  const spans = b.spans.get(o.id) ?? [];
  const period = b.spec.edits.find((e) => e.op === "period" && e.objectId === o.id);
  const [built, setBuilt] = useState("");
  const [ended, setEnded] = useState("");
  useEffect(() => {
    setBuilt(
      period && period.op === "period" && period.built !== null ? String(-period.built) : "",
    );
    setEnded(
      period && period.op === "period" && period.ended !== null ? String(-period.ended) : "",
    );
  }, [o.id, period]);
  const view = viewAt(b, year);
  const homes = bk?.home
    ? (view.standing.get("cottage") ?? 0) +
      (view.standing.get("house") ?? 0) +
      (view.standing.get("townhouse") ?? 0) +
      (view.standing.get("manor") ?? 0)
    : 0;
  const people = bk?.home && v && homes > 0 ? Math.max(1, Math.round(view.pop / homes)) : null;
  const movable = o.geom === "point" && o.at !== undefined;
  const facts: string[] = [];
  facts.push(bk ? `${bk.title}: ${bk.use}` : `${kindTitle(o)}`);
  if (typeof o.props["district"] === "string" && o.kind !== "district")
    facts.push(
      `In the ${DISTRICT_KIND.get(String(o.props["district"]))?.title.toLowerCase() ?? o.props["district"]} district`,
    );
  if (typeof o.props["about"] === "string") facts.push(o.props["about"]);
  if (spans[0]) facts.push(`Built ${yearWords(spans[0].from)}`);
  else facts.push("Never stands: the town does not grow this large");
  if (v)
    facts.push(
      `In ${yearWords(year)}: ${STATE_WORDS[v.state as keyof typeof STATE_WORDS].toLowerCase()}${v.note ? `, ${v.note}` : ""}`,
    );
  else facts.push(`In ${yearWords(year)}: not built yet`);
  if (people !== null)
    facts.push(
      `About ${people} people live here (the town's ${view.pop.toLocaleString("en")} over its ${homes.toLocaleString("en")} homes)`,
    );
  if (o.props["own"] === true) facts.push("Added by hand");
  const last = spans[spans.length - 1];
  if (
    v &&
    (v.state === "ruined" || v.state === "abandoned" || v.state === "overgrown") &&
    last &&
    last.to !== null
  )
    facts.push(
      `Given up ${yearWords(last.to).toLowerCase()}, when the town shrank from ${b.timeline.popAt(last.to - 1).toLocaleString("en")} to ${b.timeline.popAt(last.to).toLocaleString("en")} people.`,
    );
  const unit = o.kind === "district" ? "district" : "object";
  return (
    <section
      className="rg-place si-card"
      id="si-card"
      aria-label="The object picked"
      data-testid="site-card"
    >
      <h3>
        <button
          type="button"
          className="ww-icon si-card-x"
          aria-label="Close the card"
          title="Close the card (Escape)"
          onClick={onClose}
        >
          &times;
        </button>
        <input
          aria-label="Name"
          defaultValue={name}
          key={`${o.id}:${name}`}
          maxLength={120}
          onBlur={(e) => {
            const val = e.currentTarget.value;
            if (val.trim() !== name) edit("Name an object", (d) => setNameIn(d, o.id, val));
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </h3>
      <ul className="rg-facts">
        {facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      {life.length > 0 && (
        <details className="si-life" open={life.length <= 3} key={o.id}>
          <summary>Its years ({life.length})</summary>
          <ol>
            {life.map((l, i) => (
              <li key={i}>
                <b>{yearShort(l.year)}</b> {l.text}
              </li>
            ))}
          </ol>
        </details>
      )}
      {o.geom !== "polygon" && o.kind !== "tree" && (
        <div className="si-period" role="group" aria-label="Years it stands">
          <label>
            <span>Built, years ago</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={-b.timeline.founded}
              value={built}
              placeholder="as the town grows"
              aria-label="Built, years ago"
              onChange={(e) => setBuilt(e.target.value)}
            />
          </label>
          <label>
            <span>Given up, years ago</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={-b.timeline.founded}
              value={ended}
              placeholder="still standing"
              aria-label="Given up, years ago"
              onChange={(e) => setEnded(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="ww-ghost"
            onClick={() =>
              edit("Change the years of an object", (d) =>
                setPeriodIn(
                  d,
                  siteId,
                  o.id,
                  built === "" ? null : -Math.abs(Number(built)),
                  ended === "" ? null : -Math.abs(Number(ended)),
                  period && period.op === "period" ? period.fate : undefined,
                ),
              )
            }
          >
            Set the years
          </button>
          <button
            type="button"
            className="ww-ghost"
            disabled={!period}
            onClick={() =>
              edit("Reset the years of an object", (d) => setPeriodIn(d, siteId, o.id, null, null))
            }
          >
            Reset
          </button>
        </div>
      )}
      {o.kind === "district" && districtKinds && (
        <label className="si-field">
          <span>Paint this district as</span>
          <select
            aria-label="Kind of district"
            value={String(o.props["district"])}
            onChange={(e) =>
              edit("Paint a district", (d) => setDistrictKindIn(d, siteId, o.id, e.target.value))
            }
          >
            {DISTRICT_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.title}
              </option>
            ))}
          </select>
          {o.props["made"] !== o.props["district"] && (
            <button
              type="button"
              className="ww-ghost"
              onClick={() => edit("Reset a district", (d) => resetDistrictIn(d, siteId, o.id))}
            >
              Back to {DISTRICT_KIND.get(String(o.props["made"]))?.title}
            </button>
          )}
        </label>
      )}
      <div className="rg-buttons">
        <button
          type="button"
          className="ww-ghost"
          aria-pressed={locked}
          onClick={() =>
            edit(locked ? "Unlock an object" : "Lock an object", (d) =>
              setObjectLock(d, siteId, o, !locked),
            )
          }
        >
          {locked ? "Unlock" : "Lock"}
        </button>
        {movable && (
          <button type="button" className="ww-ghost" aria-pressed={armedMove} onClick={onMove}>
            {armedMove ? "Click the map…" : "Move"}
          </button>
        )}
        <button type="button" className="ww-ghost" onClick={onDelete}>
          Delete
        </button>
        <button type="button" className="ww-ghost" onClick={onClose}>
          Close
        </button>
      </div>
      {!movable && o.geom !== "polygon" && (
        <p className="ww-hint st-later">
          <b>Coming later:</b> redrawing a {unit === "district" ? "district" : "street or wall"} by
          hand.
        </p>
      )}
      <p className="ww-hint st-later">
        <b>Coming later:</b> named residents and workers, with skills or AI entries.
      </p>
    </section>
  );
}

// ---- Time and keyframes ---------------------------------------------------------------------------------------

function TimeStage({
  b,
  phone,
  addFocus,
  onAddFocused,
  year,
  selectedKf,
  onSelectKf,
  onYear,
  edit,
  siteId,
  names,
}: {
  b: SiteBuild;
  phone: boolean;
  /** Set when the bar's "Add an event here" is pressed: the add row scrolls into view and takes focus. */
  addFocus: boolean;
  onAddFocused: () => void;
  year: number;
  selectedKf: string | null;
  onSelectKf: (id: string | null) => void;
  onYear: (y: number) => void;
  edit: (label: string, fn: Parameters<WizardSession["edit"]>[1], key?: string) => void;
  siteId: string;
  names: ReadonlyMap<string, string>;
}) {
  const tl = b.timeline;
  const kf = tl.keyframes.find((k) => k.id === selectedKf) ?? null;
  const [kind, setKind] = useState<KeyframeKind>("growth");
  // The export year (in years ago) follows the slider until the author types in it.
  const [exportAgo, setExportAgo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ago = (y: number): number => Math.max(0, -y);
  const maxAgo = Math.max(0, -tl.founded);
  const eagoNum =
    exportAgo === null
      ? ago(year)
      : Math.max(0, Math.min(maxAgo, Math.round(Number(exportAgo) || 0)));
  const eyear = -eagoNum;
  const addRow = useRef<HTMLDivElement>(null);
  const addSelect = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (!addFocus) return;
    // After the stage's own heading has taken focus on opening.
    const t = window.setTimeout(() => {
      addRow.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      addSelect.current?.focus({ preventScroll: true });
      onAddFocused();
    }, 60);
    return () => window.clearTimeout(t);
  }, [addFocus]);
  const when = (y: number): string => (phone ? yearShort(y) : yearWords(y));

  const exportPicture = async () => {
    setBusy(true);
    try {
      const size = 2048;
      const cv = document.createElement("canvas");
      cv.width = size;
      cv.height = size;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      const r = Math.max(b.plan.ctx.rW, b.sz.rPeak) * 2.7;
      const span = Math.min(b.ground.widthM, Math.max(r, 260));
      drawSite(
        ctx,
        b,
        viewAt(b, eyear),
        { cx: b.plan.ctx.core[0], cy: b.plan.ctx.core[1], ppm: size / span, w: size, h: size },
        {
          layer: "plan",
          streets: true,
          buildings: true,
          labels: true,
          ruins: false,
          selected: null,
          names,
          frame: { title: b.spec.name },
        },
      );
      const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, "image/png"));
      if (blob)
        saveFile(
          blob,
          `${fileName(b.spec.name)} ${eyear >= 0 ? "now" : `${-eyear} years ago`}.png`,
        );
    } finally {
      setBusy(false);
    }
  };
  const exportFeatures = () => {
    const gj = siteGeoJson(b, eyear, names);
    saveFile(
      new Blob([JSON.stringify(gj)], { type: "application/geo+json" }),
      `${fileName(b.spec.name)} ${eyear >= 0 ? "now" : `${-eyear} years ago`}.geojson`,
    );
  };
  const kindAbout = KEYFRAME_KINDS.find((k) => k.id === kind)?.about ?? "";

  return (
    <>
      <p className="ww-hint">
        The town&rsquo;s story: when it was founded and what happened to it. Drag the bar under the
        map to see any year. Add an event to change the town in a year.
      </p>
      <ul className="si-kf-list" aria-label="Events">
        {tl.keyframes.map((k) => (
          <li key={k.id}>
            <button
              type="button"
              className={selectedKf === k.id ? "is-selected" : ""}
              aria-pressed={selectedKf === k.id}
              onClick={() => {
                onSelectKf(k.id);
                onYear(k.year);
              }}
            >
              <span className="si-kf-year">{when(k.year)}</span>
              <span>
                {k.label}
                {k.moved ? " (moved)" : ""}
              </span>
              <small>
                {KEYFRAME_KINDS.find((x) => x.id === k.kind)?.title}
                {k.source === "author" ? " · yours" : ""}
              </small>
            </button>
          </li>
        ))}
      </ul>
      {tl.keyframes.length <= 1 && (
        <p className="si-empty" data-testid="no-keyframes">
          Only the founding so far. Add an event to set the town&rsquo;s size in a year, or to put
          in a fire, a siege, a plague or a new wall.
        </p>
      )}
      <div className="si-addbox" ref={addRow}>
        <label htmlFor="si-add-kind" className="si-add-label">
          Add an event at {yearWords(year).toLowerCase()}
        </label>
        <div className="rg-buttons si-add-row">
          <select
            id="si-add-kind"
            ref={addSelect}
            aria-label="Kind of event to add"
            value={kind}
            onChange={(e) => setKind(e.target.value as KeyframeKind)}
          >
            {KEYFRAME_KINDS.filter((k) => k.id !== "founding").map((k) => (
              <option key={k.id} value={k.id}>
                {k.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ww-ghost"
            onClick={() => {
              let id = "";
              edit(
                "Add an event",
                (d) =>
                  void (id = addKeyframeIn(d, siteId, {
                    year,
                    kind,
                    label: KEYFRAME_KINDS.find((k) => k.id === kind)?.title ?? "",
                  })),
              );
              window.setTimeout(() => onSelectKf(id || null), 0);
            }}
          >
            Add
          </button>
        </div>
        <p className="ww-hint si-add-hint" data-testid="event-hint">
          {kindAbout}
        </p>
      </div>
      {kf && (
        <KeyframeCard
          key={kf.id}
          kf={kf}
          year={year}
          onYear={onYear}
          edit={edit}
          siteId={siteId}
          onGone={() => onSelectKf(null)}
          peak={b.intake.peak}
          extentNow={tl.extentAt(kf.year)}
          maxAgo={maxAgo}
        />
      )}
      {tl.hidden.length > 0 && (
        <details className="rg-deleted">
          <summary>Hidden from the world&rsquo;s history ({tl.hidden.length})</summary>
          <ul>
            {tl.hidden.map((k) => (
              <li key={k.id}>
                <span>
                  {k.label} ({when(k.year)})
                </span>
                <button
                  type="button"
                  className="ww-ghost"
                  onClick={() =>
                    edit("Bring an event back", (d) => restoreKeyframeIn(d, siteId, k.id))
                  }
                >
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <section className="si-export" aria-labelledby="si-export-h" data-testid="site-export">
        <h3 id="si-export-h">Export a year</h3>
        <p className="ww-hint">
          The site as it stood in a year: a picture of the plan, or its objects as GeoJSON with the
          years each stands and its state then. (The world&rsquo;s &ldquo;Make maps&hellip;&rdquo;
          is for the surface; a region does not export, so the site has its own.)
        </p>
        <label className="si-field">
          <span>Years ago (0 is now)</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={maxAgo}
            value={exportAgo ?? String(ago(year))}
            onChange={(e) => setExportAgo(e.target.value)}
            aria-label="Years ago to export"
          />
        </label>
        {exportAgo !== null && eagoNum !== ago(year) && (
          <button type="button" className="ww-linkish" onClick={() => setExportAgo(null)}>
            Use the year on the map ({yearWords(year).toLowerCase()})
          </button>
        )}
        <div className="rg-buttons">
          <button
            type="button"
            className="ww-ghost"
            disabled={busy}
            onClick={() => void exportPicture()}
          >
            Picture (PNG)
          </button>
          <button type="button" className="ww-ghost" onClick={exportFeatures}>
            Features (GeoJSON)
          </button>
        </div>
      </section>
      <p className="ww-hint st-later">
        <b>Coming later:</b> sending a big change in the site (a wall pulled down) up to the
        world&rsquo;s timeline as a suggested event, alternative histories through the world&rsquo;s
        version selector, and drawing an event&rsquo;s state by hand.
      </p>
    </>
  );
}

function KeyframeCard({
  kf,
  year,
  onYear,
  edit,
  siteId,
  onGone,
  peak,
  extentNow,
  maxAgo,
}: {
  kf: ResolvedKeyframe;
  year: number;
  onYear: (y: number) => void;
  edit: (label: string, fn: Parameters<WizardSession["edit"]>[1], key?: string) => void;
  siteId: string;
  onGone: () => void;
  peak: number;
  extentNow: number;
  maxAgo: number;
}) {
  const k = kf;
  const mine = k.source === "author";
  const [yr, setYr] = useState(String(-k.year));
  useEffect(() => setYr(String(-k.year)), [k.year]);
  const sets = k.extent !== undefined;
  const pct = Math.round((k.extent ?? extentNow) * 100);
  return (
    <section className="rg-place si-kf" aria-label="The event picked" data-testid="keyframe-card">
      <h3>
        {mine ? "Your event" : k.id === "founding" ? "The founding" : "From the world’s history"}
      </h3>
      <label className="si-field">
        <span>Years ago</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={maxAgo}
          value={yr}
          aria-label="Event years ago"
          onChange={(e) => setYr(e.target.value)}
          onBlur={() => {
            const v = -Math.round(Number(yr));
            if (Number.isFinite(v) && yr !== "" && v !== k.year)
              edit("Move an event", (d) => moveKeyframeIn(d, siteId, k.id, Math.min(0, v)));
            else setYr(String(-k.year));
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </label>
      {mine && (
        <>
          <label className="si-field">
            <span>What happens</span>
            <select
              aria-label="Kind of event"
              value={k.kind}
              onChange={(e) =>
                edit("Change an event", (d) =>
                  updateKeyframeIn(d, siteId, k.id, { kind: e.target.value as KeyframeKind }),
                )
              }
            >
              {KEYFRAME_KINDS.filter((x) => x.id !== "founding").map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          </label>
          <label className="si-field">
            <span>Label</span>
            <input
              type="text"
              maxLength={80}
              defaultValue={k.label}
              aria-label="Event label"
              onBlur={(e) =>
                e.currentTarget.value !== k.label &&
                edit("Change an event", (d) =>
                  updateKeyframeIn(d, siteId, k.id, { label: e.currentTarget.value }),
                )
              }
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </label>
          <label className="si-field">
            <span>Note</span>
            <textarea
              rows={2}
              maxLength={400}
              defaultValue={k.note}
              aria-label="Event note"
              onBlur={(e) =>
                e.currentTarget.value !== k.note &&
                edit("Change an event", (d) =>
                  updateKeyframeIn(d, siteId, k.id, { note: e.currentTarget.value }),
                )
              }
            />
          </label>
        </>
      )}
      {!mine && k.note && <p className="ww-hint">{k.note}</p>}
      {(k.kind === "growth" ||
        k.kind === "snapshot" ||
        k.kind === "resettled" ||
        k.kind === "founding") && (
        <div className="si-extent">
          <label>
            <input
              type="checkbox"
              checked={sets}
              onChange={(e) =>
                edit("Set the size at an event", (d) =>
                  mine
                    ? updateKeyframeIn(d, siteId, k.id, {
                        extent: e.target.checked ? Math.max(0.02, extentNow) : undefined,
                      })
                    : void 0,
                )
              }
              disabled={!mine}
            />{" "}
            Set the town&rsquo;s size in this year
          </label>
          {sets && mine && (
            <label className="si-field">
              <span>
                Size then: {pct}% of its largest (about{" "}
                {Math.round((k.extent ?? 0) * peak).toLocaleString("en")} people)
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={pct}
                aria-label="Size of the town then"
                onChange={(e) =>
                  edit(
                    "Set the size at an event",
                    (d) =>
                      updateKeyframeIn(d, siteId, k.id, { extent: Number(e.target.value) / 100 }),
                    `kfx:${k.id}`,
                  )
                }
              />
            </label>
          )}
          {!mine && (
            <p className="ww-hint">
              The size comes from the world&rsquo;s own count of its people.
            </p>
          )}
        </div>
      )}
      <div className="rg-buttons">
        <button
          type="button"
          className="ww-ghost"
          disabled={year === k.year}
          title={year === k.year ? "Drag the bar to another year first" : undefined}
          onClick={() => edit("Move an event", (d) => moveKeyframeIn(d, siteId, k.id, year))}
        >
          Move this event to {yearWords(year).toLowerCase()}
        </button>
        <button type="button" className="ww-ghost" onClick={() => onYear(k.year)}>
          Show on the map
        </button>
        {k.id !== "founding" && (
          <button
            type="button"
            className="ww-ghost"
            onClick={() => {
              edit(mine ? "Delete an event" : "Hide an event", (d) =>
                deleteKeyframeIn(d, siteId, k.id),
              );
              onGone();
            }}
            title={
              mine
                ? undefined
                : "Hide this event from the world's history on this site; you can show it again"
            }
          >
            {mine ? "Delete" : "Hide"}
          </button>
        )}
      </div>
    </section>
  );
}
