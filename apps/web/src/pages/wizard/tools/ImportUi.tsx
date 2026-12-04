/**
 * Importing a picture as the world's land or heights: the dialog (choose a file, set how to read
 * it, see it and what it implies), and the card under a stage's controls that says what is
 * imported and offers to replace it or go back to generated. The picture is kept in the
 * project's uploads; the inputs keep only its `ImportRef`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { DialogFrame } from "../../../components/Dialogs.tsx";
import { useProjectWork } from "../../../projectWork.ts";
import {
  type ImportRef,
  type StageId,
  type WorldInputs,
  isStageLocked,
} from "../../../wizard/index.ts";
import type { ImportPicture } from "../../../wizard/engine/index.ts";
import type { ExtensionContext } from "../extensions.ts";
import {
  type AuditItem,
  type Box,
  WORLD_BOX,
  isWholeWorld,
  auditImport,
  landShare,
  boxProblem,
  detectSeaGrey,
  greyForMetres,
  makeRef,
  maskFromHeightmap,
  pictureHash,
  previewPixels,
  seaLevelFor,
  settingsOf,
} from "./importModel.ts";
import { decodePicture, keepPicture, pictureOf } from "./importPicture.ts";
import { type ImportKind, setTools, useTools } from "./toolsStore.ts";

const KIND_LABEL: Record<ImportKind, string> = {
  landmask: "Land mask",
  heightmap: "Height map",
};

const num = (s: string): number => (s.trim() === "" ? Number.NaN : Number(s));

export function AuditList({ items }: { items: AuditItem[] }) {
  return (
    <ul className="ww-audit" aria-label="What this picture implies">
      {items.map((a) => (
        <li key={a.id} className={`is-${a.level}`} data-audit={a.id}>
          {a.text}
        </li>
      ))}
    </ul>
  );
}

export function Preview({
  picture,
  kind,
  cut,
}: {
  picture: ImportPicture;
  kind: ImportKind;
  cut: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const p = previewPixels(picture, kind, cut, 320);
    cv.width = p.width;
    cv.height = p.height;
    ctx.putImageData(
      new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height),
      0,
      0,
    );
  }, [picture, kind, cut]);
  return (
    <canvas
      ref={canvas}
      className="ww-import-preview"
      aria-label="The picture as it will be read"
      role="img"
    />
  );
}

/** A share as a whole percent. */
const pct = (v: number): string => `${Math.round(v * 100)}%`;

export function ImportDialog({ ctx, onClose }: { ctx: ExtensionContext; onClose: () => void }) {
  const tools = useTools();
  const work = useProjectWork();
  const { session, state } = ctx;
  const [kind, setKind] = useState<ImportKind>(tools.importing ?? "landmask");
  const existing =
    kind === "landmask" ? state.inputs.stages.crust.import : state.inputs.stages.height.import;
  const startFrom = existing && existing.kind === kind ? existing : null;
  const start = startFrom ? settingsOf(startFrom) : null;

  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<ImportPicture | null>(
    startFrom ? (pictureOf(startFrom.assetId) ?? null) : null,
  );
  const [name, setName] = useState(startFrom?.name ?? "");
  const [threshold, setThreshold] = useState(start?.threshold ?? 0.5);
  const [blackM, setBlackM] = useState(String(start?.blackM ?? -8000));
  const [whiteM, setWhiteM] = useState(String(start?.whiteM ?? 8000));
  const [seaGrey, setSeaGrey] = useState(start?.seaGrey ?? 0.5);
  const [partial, setPartial] = useState(
    start
      ? !(
          start.box.latMinDeg <= -90 &&
          start.box.latMaxDeg >= 90 &&
          start.box.lonMaxDeg - start.box.lonMinDeg >= 360
        )
      : false,
  );
  const [box, setBox] = useState({
    latMinDeg: String(start?.box.latMinDeg ?? -45),
    latMaxDeg: String(start?.box.latMaxDeg ?? 45),
    lonMinDeg: String(start?.box.lonMinDeg ?? -90),
    lonMaxDeg: String(start?.box.lonMaxDeg ?? 90),
  });
  const [smooth, setSmooth] = useState(start?.smooth ?? kind === "heightmap");
  const [takeMask, setTakeMask] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const boxNums: Box = partial
    ? {
        latMinDeg: num(box.latMinDeg),
        latMaxDeg: num(box.latMaxDeg),
        lonMinDeg: num(box.lonMinDeg),
        lonMaxDeg: num(box.lonMaxDeg),
      }
    : { ...WORLD_BOX };
  const problem = partial ? boxProblem(boxNums) : null;
  const black = num(blackM);
  const white = num(whiteM);
  const heightsOk = Number.isFinite(black) && Number.isFinite(white) && white > black;
  const cut = kind === "landmask" ? threshold : seaGrey;
  // The stages this picture would change that are locked (Given): they are replaced, not unlocked.
  const givenStages: StageId[] = (
    kind === "landmask" ? ["crust"] : takeMask ? ["crust", "height"] : ["height"]
  ).filter((s): s is StageId => isStageLocked(state.inputs.locks, s as StageId));

  const audit = useMemo(() => {
    if (!picture || problem || (kind === "heightmap" && !heightsOk)) return null;
    return auditImport(picture, {
      kind,
      box: boxNums,
      threshold,
      seaGrey,
      blackM: black,
      whiteM: white,
    });
    // boxNums is rebuilt each render from the strings; the strings are what matter.
  }, [picture, kind, threshold, seaGrey, black, white, heightsOk, problem, partial, box]);

  /** A new height map: find its sea, and start with metres that put that grey at 0 m. */
  function startHeights(p: ImportPicture) {
    const g = detectSeaGrey(p, partial ? boxNums : WORLD_BOX);
    setSeaGrey(g);
    setWhiteM("8000");
    setBlackM(String(g > 0 && g < 0.9 ? Math.round((-8000 * g) / (1 - g)) : -8000));
  }

  async function choose(f: File | null) {
    setFile(f);
    setError(null);
    if (!f) return;
    try {
      const p = await decodePicture(f);
      setPicture(p);
      setName(f.name);
      if (kind === "heightmap") startHeights(p);
    } catch {
      setPicture(null);
      setError("This file could not be read as a picture. Use a PNG, JPEG or WebP.");
    }
  }

  const seaLevel = heightsOk ? seaLevelFor(black, white, seaGrey) : 0;

  async function submit() {
    if (!picture || working) return;
    if (problem) return void setError(problem);
    if (kind === "heightmap" && !heightsOk)
      return void setError("White must be higher than black.");
    setWorking(true);
    setError(null);
    try {
      let assetId = startFrom?.assetId ?? "";
      if (file) assetId = (await work.api.upload(file)).path;
      if (!assetId) throw new Error("Choose a picture first.");
      keepPicture(assetId, picture);
      await session.registerImport(assetId, picture);
      const ref = makeRef({
        kind,
        assetId,
        name: name || assetId,
        hash: pictureHash(picture),
        box: boxNums,
        threshold,
        blackM: black,
        whiteM: white,
        seaGrey,
        smooth,
      });
      const label = kind === "heightmap" ? "Import a height map" : "Import a land mask";
      // The land share the stage shows is what the new picture reads as, when it is the whole world.
      const share = (): number | null =>
        isWholeWorld(boxNums) ? Math.round(landShare(picture, boxNums, cut) * 1000) / 1000 : null;
      const change = (d: WorldInputs) => {
        if (kind === "landmask") {
          d.stages.crust.import = ref;
          d.stages.crust.source = "import";
          const s = share();
          if (s !== null && givenStages.length > 0) d.stages.crust.landFraction = s;
        } else {
          d.stages.height.import = ref;
          d.planet.seaLevelM = seaLevel;
          if (takeMask) {
            d.stages.crust.import = maskFromHeightmap(ref);
            d.stages.crust.source = "import";
            const s = share();
            if (s !== null && givenStages.length > 0) d.stages.crust.landFraction = s;
          }
        }
      };
      // A Given picture stays locked: its stage is made again once, shown before and after.
      if (givenStages.length > 0 && session.state.built) {
        const rows = session.state.stages;
        const stages = rows
          .filter((r) => givenStages.includes(r.id) && r.hasOutputs)
          .map((r) => r.id);
        onClose();
        if (stages.length > 0) {
          await session.replaceGiven(
            label === "Import a land mask" ? "Replace the land picture" : "Replace the height map",
            stages,
            change,
          );
          return;
        }
        await session.edit(label, change);
        return;
      }
      await session.edit(label, change);
      onClose();
      // An empty world is built from it; a built one shows before and after.
      if (!session.state.built) void session.runAll();
      else void session.runStage(kind === "landmask" || takeMask ? "crust" : "height");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The picture could not be saved.");
      setWorking(false);
    }
  }

  const hasPicture = picture !== null;
  return (
    <DialogFrame
      title={givenStages.length > 0 || startFrom ? "Replace the picture" : "Import a picture"}
      body="Use a picture as this world's land, or as its heights. It is kept in the project's uploads. A painted map is not read here yet: bring it in with Bring an existing world, where you click the sea."
      className="ww-import"
      onCancel={onClose}
      onSubmit={() => void submit()}
    >
      <div className="ww-seg" role="group" aria-label="What the picture is">
        {(["landmask", "heightmap"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              setSmooth(k === "heightmap");
              if (k === "heightmap" && picture && !startFrom) startHeights(picture);
            }}
          >
            {k === "landmask" ? "A land mask" : "A height map"}
          </button>
        ))}
      </div>
      <p className="ww-hint">
        {kind === "landmask"
          ? "White is land, black is sea. Used for Land and sea."
          : "Greys are heights: black the lowest, white the highest. Used for Heights."}
      </p>

      <div className="dialog-field">
        <span>Picture (PNG, JPEG or WebP)</span>
        <div className="ww-filepick">
          <button type="button" onClick={() => fileInput.current?.click()}>
            {file || hasPicture ? "Choose another picture…" : "Choose a picture…"}
          </button>
          <span className="ww-filepick-name" aria-live="polite">
            {file?.name ?? (hasPicture ? name || "The picture in use" : "No picture chosen")}
          </span>
          <input
            ref={fileInput}
            className="sr-only"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Picture file"
            tabIndex={-1}
            onChange={(e) => void choose(e.target.files?.[0] ?? null)}
          />
        </div>
      </div>
      {startFrom && !file && hasPicture && (
        <p className="ww-hint">
          Using {startFrom.name || startFrom.assetId}. Choose a file to replace it.
        </p>
      )}

      {hasPicture && (
        <>
          <Preview picture={picture} kind={kind} cut={cut} />
          {kind === "landmask" ? (
            <div className="ww-field">
              <div className="ww-field-head">
                <label htmlFor="ww-imp-threshold">Land is brighter than</label>
                <output htmlFor="ww-imp-threshold">{Math.round(threshold * 100)}%</output>
              </div>
              <p className="ww-hint">
                That reads {pct(landShare(picture, boxNums, threshold))} of{" "}
                {partial ? "the part the picture covers" : "the world"} as land.
              </p>
              <input
                id="ww-imp-threshold"
                type="range"
                min={1}
                max={99}
                step={1}
                value={Math.round(threshold * 100)}
                onChange={(e) => setThreshold(Number(e.target.value) / 100)}
              />
            </div>
          ) : (
            <>
              <div className="ww-import-grid">
                <label>
                  <span>Black is</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step={100}
                    value={blackM}
                    aria-label="Height of black, in metres"
                    onChange={(e) => setBlackM(e.target.value)}
                  />
                  <span>m</span>
                </label>
                <label>
                  <span>White is</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step={100}
                    value={whiteM}
                    aria-label="Height of white, in metres"
                    onChange={(e) => setWhiteM(e.target.value)}
                  />
                  <span>m</span>
                </label>
              </div>
              <div className="ww-field">
                <div className="ww-field-head">
                  <label htmlFor="ww-imp-sea">Sea level grey</label>
                  <output htmlFor="ww-imp-sea">
                    {Math.round(seaGrey * 255)} of 255 ({pct(landShare(picture, boxNums, seaGrey))}{" "}
                    land)
                  </output>
                  <button
                    type="button"
                    className="ww-ghost"
                    onClick={() => setSeaGrey(detectSeaGrey(picture, boxNums))}
                  >
                    Detect
                  </button>
                </div>
                <input
                  id="ww-imp-sea"
                  type="range"
                  min={0}
                  max={255}
                  step={1}
                  value={Math.round(seaGrey * 255)}
                  onChange={(e) => setSeaGrey(Number(e.target.value) / 255)}
                />
                <p className="ww-hint">
                  The world&rsquo;s sea level will be set to {seaLevel.toLocaleString("en")} m, so
                  the coast follows the picture.{" "}
                  {heightsOk && (
                    <button
                      type="button"
                      className="ww-linkish"
                      onClick={() => setSeaGrey(greyForMetres(black, white, 0))}
                    >
                      Make it 0 m instead
                    </button>
                  )}
                </p>
              </div>
            </>
          )}

          <fieldset className="ww-choice">
            <legend>What the picture covers</legend>
            <label className="ww-check">
              <input
                type="radio"
                name="ww-cover"
                checked={!partial}
                onChange={() => setPartial(false)}
              />
              <span>The whole world (equirectangular, 360 by 180 degrees)</span>
            </label>
            <label className="ww-check">
              <input
                type="radio"
                name="ww-cover"
                checked={partial}
                onChange={() => setPartial(true)}
              />
              <span>Only part of it: a box of latitude and longitude</span>
            </label>
            {partial && (
              <div className="ww-import-grid">
                {(
                  [
                    ["latMaxDeg", "North edge"],
                    ["latMinDeg", "South edge"],
                    ["lonMinDeg", "West edge"],
                    ["lonMaxDeg", "East edge"],
                  ] as const
                ).map(([k, label]) => (
                  <label key={k}>
                    <span>{label}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={box[k]}
                      aria-label={`${label}, degrees`}
                      onChange={(e) => setBox({ ...box, [k]: e.target.value })}
                    />
                    <span>&deg;</span>
                  </label>
                ))}
              </div>
            )}
            {problem && (
              <p className="ww-import-error" role="alert">
                {problem}
              </p>
            )}
            {partial && !problem && (
              <p className="ww-hint">Outside the box the world stays generated.</p>
            )}
          </fieldset>

          <label className="ww-check">
            <input type="checkbox" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} />
            <span>Smooth between pixels</span>
          </label>
          {kind === "heightmap" && (
            <label className="ww-check">
              <input
                type="checkbox"
                checked={takeMask}
                onChange={(e) => setTakeMask(e.target.checked)}
              />
              <span>Take the land mask from it too</span>
            </label>
          )}

          <section aria-label="Audit">
            <h3 className="ww-import-h">What this picture implies</h3>
            {audit ? (
              <AuditList items={audit} />
            ) : (
              <p className="ww-hint">Fix the settings above to see it.</p>
            )}
          </section>
        </>
      )}

      {givenStages.length > 0 && (
        <p className="ww-hint" data-testid="given-replace-hint">
          This picture is Given, so its stage stays locked. It is made again once with the new
          picture and you see before and after; nothing after it is run. Undo puts the old one back.
        </p>
      )}
      {error && (
        <p className="ww-import-error" role="alert">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={!hasPicture || working || !!problem}>
          {working
            ? "Importing…"
            : givenStages.length > 0
              ? `Replace and compare`
              : `Use this ${KIND_LABEL[kind].toLowerCase()}`}
        </button>
      </p>
    </DialogFrame>
  );
}

/** Under a stage's controls: what is imported there, what it implies, and the ways out. */
export function ImportCard({ ctx, stage }: { ctx: ExtensionContext; stage: StageId }) {
  const { state, session } = ctx;
  const ref: ImportRef | null =
    stage === "crust"
      ? state.inputs.stages.crust.import
      : stage === "height"
        ? state.inputs.stages.height.import
        : null;
  if (!ref) return null;
  const active = stage === "height" || state.inputs.stages.crust.source === "import";
  const missing = state.missingImports.includes(ref.assetId);
  const picture = pictureOf(ref.assetId);
  const audit = picture
    ? auditImport(picture, {
        kind: ref.kind,
        box: {
          latMinDeg: ref.latMinDeg,
          latMaxDeg: ref.latMaxDeg,
          lonMinDeg: ref.lonMinDeg,
          lonMaxDeg: ref.lonMaxDeg,
        },
        threshold: ref.threshold,
        seaGrey: ref.seaGrey ?? ref.threshold,
        blackM: ref.minM,
        whiteM: ref.maxM,
      })
    : null;
  const title = state.stages.find((s) => s.id === stage)?.title ?? stage;

  function goBack() {
    void session.edit(`Back to generated (${title})`, (d) => {
      if (stage === "crust") {
        d.stages.crust.import = null;
        d.stages.crust.source = "preset";
      } else d.stages.height.import = null;
    });
  }

  return (
    <section
      className="ww-importcard"
      aria-label={`Imported picture for ${title}`}
      data-missing={missing || undefined}
    >
      <h3>Imported {ref.kind === "landmask" ? "land mask" : "height map"}</h3>
      <p className="ww-import-name">{ref.name || ref.assetId}</p>
      {!active && (
        <p className="ww-hint">Kept, but not used while the land comes from a preset or a stack.</p>
      )}
      {missing ? (
        <p className="ww-import-error" role="alert">
          The picture is missing from the project&rsquo;s uploads, so {title} is made without it.
        </p>
      ) : audit ? (
        <AuditList items={audit} />
      ) : (
        <p className="ww-hint">Reading the picture again…</p>
      )}
      <div className="ww-row">
        <button
          type="button"
          className="ww-ghost"
          onClick={() => setTools({ importing: ref.kind })}
        >
          {missing ? "Pick it again…" : "Replace or adjust…"}
        </button>
        <button type="button" className="ww-ghost" onClick={goBack}>
          Go back to generated
        </button>
      </div>
    </section>
  );
}

/** Opens the import dialog when the store says so. */
export function ImportHost({ ctx }: { ctx: ExtensionContext }) {
  const tools = useTools();
  if (!tools.importing || tools.onMoon) return null;
  return <ImportDialog ctx={ctx} onClose={() => setTools({ importing: null })} />;
}
