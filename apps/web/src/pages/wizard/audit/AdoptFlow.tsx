/**
 * "Bring an existing world": a guided flow on the worlds page. The author says what they already
 * have (a picture of the land, a list of places, entries of the library, facts such as the length of
 * the day), and a wizard world is built around it: what is brought is given, the rest is made to fit,
 * and nothing is changed without asking.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiFailure } from "../../../api.ts";
import { useProjectWork } from "../../../projectWork.ts";
import {
  type AdoptPlan,
  type PlaceLine,
  type PlaceRow,
  adoptWorld,
  degreesOnPicture,
  parsePlaces,
  whereWords,
} from "../../../wizard/audit/index.ts";
import { startingMarkers } from "../newWorld.ts";
import { recordOf } from "../session.ts";
import {
  type Box,
  WORLD_BOX,
  auditImport,
  boxProblem,
  detectSeaGrey,
  landShare,
  makeRef,
  previewPixels,
  pictureHash,
  seaLevelFor,
} from "../tools/importModel.ts";
import type { ImportPicture } from "../tools/importModel.ts";
import { decodePicture, decodeRgba, keepPicture, maskToPng } from "../tools/importPicture.ts";
import { SeaReader } from "../tools/SeaReaderUi.tsx";
import { PartPlacer } from "../tools/PartPlacerUi.tsx";
import type { Point } from "../tools/placement.ts";
import {
  DEFAULT_READER,
  type ReaderSettings,
  type RgbaPicture,
  findSea,
  maskOf,
  readMap,
  readShare,
  readWords,
} from "../tools/seaReader.ts";
import { AuditList, Preview } from "../tools/ImportUi.tsx";
import { GivenChip } from "../PipelinePanel.tsx";
import "../wizard.css";
import "../tools/tools.css";
import "./audit.css";

type Step = "start" | "picture" | "places" | "facts" | "review";
const STEP_TITLES: Record<Step, string> = {
  start: "What you have",
  picture: "The land",
  places: "Places",
  facts: "Facts",
  review: "Review",
};

const num = (s: string): number => (s.trim() === "" ? Number.NaN : Number(s));
const optional = (s: string): number | undefined => {
  const v = num(s);
  return Number.isFinite(v) ? v : undefined;
};

export function AdoptFlow({
  onCancel,
  onDone,
}: {
  onCancel: () => void;
  onDone: (worldId: string) => void;
}) {
  const work = useProjectWork();
  const [name, setName] = useState("");
  const [have, setHave] = useState({ picture: false, places: false, facts: false });
  const [step, setStep] = useState<Step>("start");
  const [placing, setPlacing] = useState<number | null>(null);
  const [placesNote, setPlacesNote] = useState<string | null>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  // The picture.
  const fileInput = useRef<HTMLInputElement>(null);
  const [pick, setPick] = useState<"landmask" | "heightmap" | "painted">("landmask");
  const kind: "landmask" | "heightmap" = pick === "heightmap" ? "heightmap" : "landmask";
  const [file, setFile] = useState<File | null>(null);
  const [rawPicture, setPicture] = useState<ImportPicture | null>(null);
  // A painted map: its colours, and how its sea is read.
  const [rgba, setRgba] = useState<RgbaPicture | null>(null);
  const [reader, setReader] = useState<ReaderSettings>(DEFAULT_READER);
  // The painted map kept to look at when a height map is read instead.
  const [lookFile, setLookFile] = useState<File | null>(null);
  const [threshold, setThreshold] = useState(0.5);
  const [seaGrey, setSeaGrey] = useState(0.5);
  const [blackM, setBlackM] = useState("-8000");
  const [whiteM, setWhiteM] = useState("8000");
  const [partial, setPartial] = useState(false);
  const [box, setBox] = useState({ latMin: "-45", latMax: "45", lonMin: "-90", lonMax: "90" });
  const [takeMask, setTakeMask] = useState(true);
  // A part of the world: placed by its scale (or by typing the edges).
  const [partReady, setPartReady] = useState(false);
  const [bar, setBar] = useState<[Point, Point] | null>(null);
  // What was uploaded already, so a retry after a failure uploads nothing twice.
  const uploaded = useRef(new Map<string, string>());
  const [edgesTyped, setEdgesTyped] = useState(false);

  // The places.
  const [text, setText] = useState("");
  const [entries, setEntries] = useState<{ path: string; title: string }[]>([]);
  const [entryKind, setEntryKind] = useState<"settlement" | "landmark">("settlement");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ path: string; title: string }[]>([]);

  // The facts.
  const [facts, setFacts] = useState({ day: "", year: "", tilt: "", moons: "" });

  const steps: Step[] = useMemo(
    () => [
      "start",
      ...(have.picture ? (["picture"] as const) : []),
      ...(have.places ? (["places"] as const) : []),
      ...(have.facts ? (["facts"] as const) : []),
      "review",
    ],
    [have],
  );
  const at = steps.indexOf(step);

  const boxNums: Box = partial
    ? {
        latMinDeg: num(box.latMin),
        latMaxDeg: num(box.latMax),
        lonMinDeg: num(box.lonMin),
        lonMaxDeg: num(box.lonMax),
      }
    : { ...WORLD_BOX };
  const boxBad = partial ? boxProblem(boxNums) : null;
  const black = num(blackM);
  const white = num(whiteM);
  const heightsOk = Number.isFinite(black) && Number.isFinite(white) && white > black;

  // The sea of a painted map: found from the click, then the boxes and brushes on top.
  const found0 = useMemo(
    () => (pick === "painted" && rgba && reader.seed ? findSea(rgba, reader) : null),
    [pick, rgba, reader.seed, reader.tolerance, reader.touching],
  );
  const readCls = useMemo(
    () => (rgba && found0 ? readMap(rgba, reader, found0) : null),
    [rgba, found0, reader.marks],
  );
  const readShareNow = useMemo(
    () => (rgba && readCls ? readShare(readCls, rgba.width, rgba.height, boxNums) : null),
    // boxNums is rebuilt each render from the strings.
    [rgba, readCls, partial, box],
  );
  // The picture everything after this reads: the mask made from the sea, or the file as it is.
  const picture: ImportPicture | null = useMemo(
    () =>
      pick === "painted"
        ? rgba && readCls
          ? maskOf(readCls, rgba.width, rgba.height)
          : null
        : rawPicture,
    [pick, rgba, readCls, rawPicture],
  );

  // What the scale bar is drawn on and what is laid on the small world: the picture as it is read.
  const partPixels = useMemo(() => {
    if (pick === "painted" && rgba)
      return { width: rgba.width, height: rgba.height, data: rgba.data as Uint8ClampedArray };
    if (!picture) return { width: 2, height: 1, data: new Uint8ClampedArray(8) };
    const p = previewPixels(picture, kind, kind === "landmask" ? threshold : seaGrey, 560);
    return { width: p.width, height: p.height, data: p.data };
  }, [pick, rgba, picture, kind, threshold, seaGrey]);

  const parsed = useMemo(() => parsePlaces(text), [text]);
  const havePicture = have.picture && !!picture;
  // How each line was read: a spot on the picture is turned into degrees by the picture's frame.
  const rows: (PlaceRow & { degrees?: { lat: number; lon: number } })[] = useMemo(
    () =>
      parsed.rows.map((r) => {
        if (!r.where || !("xPct" in r.where)) return r;
        if (!havePicture)
          return {
            ...r,
            where: null,
            problem: `"${r.name}": a spot on the picture needs the picture from step 2. Write latitude and longitude, or leave the position out.`,
          };
        return { ...r, degrees: degreesOnPicture(boxNums, r.where.xPct, r.where.yPct) };
      }),
    // boxNums is rebuilt each render from the strings.
    [parsed.rows, havePicture, partial, box],
  );
  const badRows = rows.filter((r) => r.problem);
  const places: PlaceLine[] = useMemo(
    () => [
      ...parsed.lines.flatMap((l) => {
        if (l.xPct === undefined || l.yPct === undefined) return [l];
        if (!havePicture) return [];
        const { lat, lon } = degreesOnPicture(boxNums, l.xPct, l.yPct);
        return [{ ...l, xPct: undefined, yPct: undefined, lat, lon }];
      }),
      ...entries.map((e) => ({ name: e.title, kind: entryKind, entryPath: e.path })),
    ],
    [parsed.lines, entries, entryKind, havePicture, partial, box],
  );

  const factsBad = (): string | null => {
    const d = optional(facts.day);
    const y = optional(facts.year);
    const t = optional(facts.tilt);
    const m = optional(facts.moons);
    if (d !== undefined && (d < 0.5 || d > 100000))
      return "A day is between 0.5 and 100,000 hours.";
    if (y !== undefined && (y < 5 || y > 1e6)) return "A year is between 5 and 1,000,000 days.";
    if (t !== undefined && (t < 0 || t > 180)) return "The tilt is between 0 and 180 degrees.";
    if (m !== undefined && (!Number.isInteger(m) || m < 0 || m > 12))
      return "The number of moons is a whole number from 0 to 12.";
    return null;
  };

  const audit = useMemo(() => {
    if (!picture || boxBad || (kind === "heightmap" && !heightsOk)) return null;
    const items = auditImport(picture, {
      kind,
      box: boxNums,
      threshold,
      seaGrey,
      blackM: black,
      whiteM: white,
    });
    // A painted map: what was left out counts as neither sea nor land, and the line says so.
    if (pick === "painted" && readShareNow)
      return items.map((a) =>
        a.id === "land"
          ? {
              ...a,
              text: readWords(readShareNow),
              level: readShareNow.land > 0.7 ? ("note" as const) : a.level,
            }
          : a,
      );
    return items;
    // boxNums is rebuilt each render from the strings.
  }, [
    picture,
    kind,
    pick,
    readShareNow,
    threshold,
    seaGrey,
    black,
    white,
    heightsOk,
    boxBad,
    partial,
    box,
  ]);

  /** Which file the decoded picture is from: an older file that finishes decoding late is dropped. */
  const decoding = useRef(0);
  async function choose(f: File | null) {
    // Nothing of the earlier file is kept: not its colours, its grey, its reading or its scale bar.
    const mine = ++decoding.current;
    setFile(f);
    setError(null);
    setLookFile(null);
    setPicture(null);
    setRgba(null);
    setReader(DEFAULT_READER);
    setBar(null);
    if (!f) return;
    try {
      if (pick === "painted") {
        const c = await decodeRgba(f);
        if (decoding.current === mine) setRgba(c);
        return;
      }
      const p = await decodePicture(f);
      if (decoding.current !== mine) return;
      setPicture(p);
      if (kind === "heightmap") startHeights(p);
    } catch {
      if (decoding.current !== mine) return;
      setPicture(null);
      setError("This file could not be read as a picture. Use a PNG, JPEG or WebP.");
    }
  }
  function startHeights(p: ImportPicture) {
    const g = detectSeaGrey(p, partial ? boxNums : WORLD_BOX);
    setSeaGrey(g);
    setWhiteM("8000");
    setBlackM(String(g > 0 && g < 0.9 ? Math.round((-8000 * g) / (1 - g)) : -8000));
  }

  function planOf(
    assetId = "uploaded",
    hash = "",
    lookAt?: { assetId: string; name: string },
  ): AdoptPlan {
    const base = {
      assetId,
      name:
        pick === "painted" && file
          ? `${file.name.replace(/\.[^.]+$/, "")} (sea read)`
          : (file?.name ?? ""),
      hash,
      box: boxNums,
      smooth: kind === "heightmap",
    };
    return {
      name: name.trim() || "My world",
      seed: 1 + Math.floor(Math.random() * 999_999),
      ...(have.picture && picture && !boxBad && (kind === "landmask" || (takeMask && heightsOk))
        ? {
            landShare:
              pick === "painted" && readShareNow
                ? readShareNow.land
                : landShare(picture, boxNums, kind === "landmask" ? threshold : seaGrey),
          }
        : {}),
      ...(lookAt ? { lookAt } : {}),
      ...(have.picture && picture
        ? kind === "landmask"
          ? {
              landImport: makeRef({
                ...base,
                kind,
                threshold,
                blackM: -8000,
                whiteM: 8000,
                seaGrey: 0.5,
              }),
            }
          : {
              heightImport: makeRef({
                ...base,
                kind,
                threshold: seaGrey,
                blackM: black,
                whiteM: white,
                seaGrey,
              }),
              landFromHeights: takeMask,
              seaLevelM: heightsOk ? seaLevelFor(black, white, seaGrey) : 0,
            }
        : {}),
      places: have.places ? places : [],
      facts: have.facts
        ? {
            dayHours: optional(facts.day),
            yearDays: optional(facts.year),
            axialTiltDeg: optional(facts.tilt),
            moons: optional(facts.moons),
          }
        : {},
    };
  }
  const preview = useMemo(
    () => adoptWorld(planOf()).given,
    [
      have,
      picture,
      kind,
      pick,
      readShareNow,
      takeMask,
      places,
      facts,
      heightsOk,
      black,
      white,
      seaGrey,
      name,
    ],
  );

  const problemHere = (): string | null => {
    if (step === "start") {
      if (!name.trim()) return "Give the world a name.";
      if (!have.picture && !have.places && !have.facts) return "Tick at least one thing you have.";
    }
    if (step === "picture") {
      if (pick === "painted" && !rgba) return "Choose a picture.";
      if (pick === "painted" && !reader.seed) return "Click the sea on the picture first.";
      if (!picture) return "Choose a picture.";
      if (boxBad) return boxBad;
      if (partial && !partReady && !edgesTyped)
        return "Say where the map lies: draw its scale bar and type the length, or type the four edges.";
      if (kind === "heightmap" && !heightsOk) return "White must be higher than black.";
    }
    if (step === "places") {
      if (places.length === 0 && badRows.length === 0)
        return "Write at least one place, or pick an entry.";
    }
    if (step === "facts") {
      const f = factsBad();
      if (f) return f;
      if (!Object.values(facts).some((v) => v.trim() !== "")) return "Fill in at least one fact.";
    }
    return null;
  };

  async function create() {
    if (working) return;
    setWorking(true);
    setError(null);
    try {
      let assetId = "";
      let lookAt: { assetId: string; name: string } | undefined;
      if (have.picture && picture) {
        if (!file) throw new Error("Choose the picture again.");
        let look: { assetId: string; name: string } | undefined;
        const give = async (key: string, make: () => File | Promise<File>): Promise<string> => {
          const have = uploaded.current.get(key);
          if (have) return have;
          const path = (await work.api.upload(await make())).path;
          uploaded.current.set(key, path);
          return path;
        };
        const keyOf = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
        if (pick === "painted") {
          // The land the sea reader made is the picture the world reads; the painted map is kept beside it.
          const stem = file.name.replace(/\.[^.]+$/, "");
          assetId = await give(
            `mask:${pictureHash(picture)}`,
            async () =>
              new File([await maskToPng(picture)], `${stem}-land.png`, { type: "image/png" }),
          );
          look = { assetId: await give(keyOf(file), () => file), name: file.name };
        } else {
          assetId = await give(keyOf(file), () => file);
          if (lookFile)
            look = { assetId: await give(keyOf(lookFile), () => lookFile), name: lookFile.name };
        }
        keepPicture(assetId, picture);
        lookAt = look;
      }
      const adopted = adoptWorld(planOf(assetId, picture ? pictureHash(picture) : "", lookAt));
      const res = await api.createWorld(
        adopted.inputs.name,
        recordOf(adopted.inputs, false, undefined, await startingMarkers(api)),
      );
      onDone(res.world.id);
    } catch (e) {
      setError(
        e instanceof ApiFailure
          ? e.message
          : e instanceof Error
            ? e.message
            : "The world could not be made.",
      );
      setWorking(false);
    }
  }

  async function search(q: string) {
    setQuery(q);
    if (q.trim().length < 2) return setFound([]);
    const r = await work.api.names(q.trim()).catch(() => ({ results: [] }));
    setFound(r.results.slice(0, 12).map((x) => ({ path: x.path, title: x.title })));
  }

  const ratio = picture ? picture.width / picture.height : 2;
  const oddShape = !!picture && !partial && (ratio < 1.8 || ratio > 2.2);
  const stepNo = at + 1;

  /** The next click on the picture puts the waiting place of line `placing` there. */
  function putOnPicture(xPct: number, yPct: number) {
    if (placing === null) return;
    const row = parsed.rows.find((r) => r.line === placing);
    if (!row) return setPlacing(null);
    const lines = text.split(/\r?\n/);
    const x = Math.round(xPct * 10) / 10;
    const y = Math.round(yPct * 10) / 10;
    lines[placing - 1] = `${row.name}${row.kindWord ? `, ${row.kindWord}` : ""}, ${x}%, ${y}%`;
    setText(lines.join("\n"));
    setPlacing(null);
  }

  const goNext = () => {
    if (step === "places" && badRows.length > 0) {
      setPlacesNote(
        `Fix or delete the line${badRows.length === 1 ? "" : "s"} marked in red (${badRows.length}).`,
      );
      document.getElementById(`adopt-row-${badRows[0]!.line}`)?.focus();
      return;
    }
    const p = problemHere();
    if (p) return setError(p);
    setError(null);
    setPlacesNote(null);
    setStep(steps[at + 1]!);
  };

  return (
    <section className="ww-adopt" aria-label="Bring an existing world" data-testid="adopt-flow">
      <h1>Bring an existing world</h1>
      {step === "start" ? (
        <p className="muted">
          Tell the wizard what you already have. What you bring is kept exactly as it is and marked{" "}
          <b>Given</b>; the wizard makes the rest to fit it. Nothing you bring is changed without
          asking.
        </p>
      ) : null}
      <p className="ww-adopt-stepline" data-testid="adopt-stepline">
        Step {stepNo} of {steps.length}: {STEP_TITLES[step]}
      </p>
      <div className="ww-adopt-progress" aria-hidden="true">
        <i style={{ width: `${(stepNo / steps.length) * 100}%` }} />
      </div>
      <ol className="ww-adopt-steps" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={s === step ? "step" : undefined}>
            {i + 1}. {STEP_TITLES[s]}
          </li>
        ))}
      </ol>

      <div className="ww-adopt-card" data-step={step}>
        {step === "start" && (
          <>
            <label>
              <span>The world&rsquo;s name</span>
              <input
                type="text"
                value={name}
                maxLength={120}
                placeholder="e.g. Avalon"
                onChange={(e) => setName(e.target.value)}
                data-testid="adopt-name"
              />
            </label>
            <fieldset className="ww-adopt-checks">
              <legend>What do you already have?</legend>
              <label>
                <input
                  type="checkbox"
                  checked={have.picture}
                  data-testid="have-picture"
                  onChange={(e) => setHave({ ...have, picture: e.target.checked })}
                />
                <span>
                  <b>A picture of the land</b>: a map image, a height map or a land and sea mask.
                </span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={have.places}
                  data-testid="have-places"
                  onChange={(e) => setHave({ ...have, places: e.target.checked })}
                />
                <span>
                  <b>Places</b>: a list of towns and landmarks, and entries of your library. Entries
                  you pick are linked to their place on the map; the entries themselves are not
                  changed.
                </span>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={have.facts}
                  data-testid="have-facts"
                  onChange={(e) => setHave({ ...have, facts: e.target.checked })}
                />
                <span>
                  <b>Known facts</b>: the length of the day or year, the tilt, the number of moons.
                </span>
              </label>
            </fieldset>
            <p className="ww-hint">
              <b>Coming later:</b> adopting a world&rsquo;s relationship trees, timelines and values
              from the library, and laying a map in its own projection on the globe.
            </p>
          </>
        )}

        {step === "picture" && (
          <>
            <fieldset className="ww-frame-cards">
              <legend>What does your map show?</legend>
              <label className={`ww-card-radio${!partial ? " is-on" : ""}`}>
                <input
                  type="radio"
                  name="frame"
                  checked={!partial}
                  data-testid="frame-whole"
                  onChange={() => setPartial(false)}
                />
                <b>My map shows the whole world</b>
                <span>
                  A flat world map, about twice as wide as tall. The left and right edges meet.
                </span>
              </label>
              <label className={`ww-card-radio${partial ? " is-on" : ""}`}>
                <input
                  type="radio"
                  name="frame"
                  checked={partial}
                  data-testid="frame-part"
                  onChange={() => setPartial(true)}
                />
                <b>My map shows one part of the world</b>
                <span>A continent or a region. You say where it lies.</span>
              </label>
            </fieldset>
            <div className="ww-seg" role="group" aria-label="What the picture is">
              {(
                [
                  ["heightmap", "A height map"],
                  ["painted", "A painted map"],
                  ["landmask", "A land mask"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={pick === k}
                  data-testid={`pick-${k}`}
                  onClick={() => {
                    setPick(k);
                    if (k === "heightmap" && rawPicture) startHeights(rawPicture);
                    // A file chosen under another kind is read again as this one.
                    if (file && k === "painted" && !rgba) void decodeRgba(file).then(setRgba);
                    if (file && k !== "painted" && !rawPicture)
                      void decodePicture(file).then((p) => {
                        setPicture(p);
                        if (k === "heightmap") startHeights(p);
                      });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="ww-hint">
              {pick === "painted"
                ? "A coloured map: a painted one, or line art. You click the sea and the wizard finds the coast."
                : pick === "landmask"
                  ? "White is land, black is sea. A coloured map image is read as greys: for a painted map, choose A painted map."
                  : "Greys are heights: black the lowest, white the highest."}
            </p>
            <label
              className={`ww-drop${file ? " is-chosen" : ""}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void choose(e.dataTransfer.files?.[0] ?? null);
              }}
            >
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Picture (PNG, JPEG or WebP)"
                data-testid="adopt-file"
                onChange={(e) => void choose(e.target.files?.[0] ?? null)}
              />
              {file ? (
                <span>
                  <b>{file.name}</b> <u>Change</u>
                </span>
              ) : (
                <span>
                  Drop your map here, or <u>choose a file</u> (PNG, JPEG or WebP)
                </span>
              )}
            </label>
            {oddShape && picture && (
              <p className="ww-adopt-note" data-testid="odd-shape">
                This picture is {picture.width} by {picture.height}, {ratio.toFixed(2)} times as
                wide as tall, not 2. A whole-world map is usually twice as wide as tall. Is it one
                part of the world?{" "}
                <button type="button" className="ww-linklike" onClick={() => setPartial(true)}>
                  Yes, it is one part
                </button>
              </p>
            )}
            {pick === "painted" && rgba && readCls === null && (
              <p className="ww-hint" data-testid="sea-first">
                Click the sea to start.
              </p>
            )}
            {pick === "painted" && rgba && (
              <>
                <h3 className="ww-import-h">Find the sea</h3>
                <SeaReader
                  picture={rgba}
                  cls={readCls ?? new Uint8Array(rgba.width * rgba.height)}
                  share={readShareNow ?? { land: 0, gap: 0 }}
                  settings={reader}
                  onChange={setReader}
                  showBar={partial}
                  bar={bar}
                  onBar={setBar}
                />
                <div className="ww-adopt-note" data-testid="heights-offer">
                  <b>Do you also have a height map of it?</b> It gives the wizard the real heights,
                  and the land and sea too. Your painted map is then kept with the world to look at,
                  not read.{" "}
                  <label className="ww-linklike ww-filelink">
                    Add a height map
                    <input
                      type="file"
                      className="sr-only"
                      accept="image/png,image/jpeg,image/webp"
                      data-testid="adopt-heights-file"
                      onChange={async (e) => {
                        const hf = e.target.files?.[0];
                        if (!hf) return;
                        try {
                          const p = await decodePicture(hf);
                          setLookFile(file);
                          setFile(hf);
                          setPicture(p);
                          setPick("heightmap");
                          startHeights(p);
                        } catch {
                          setError("This file could not be read as a picture.");
                        }
                      }}
                    />
                  </label>
                </div>
              </>
            )}
            {pick === "heightmap" && lookFile && (
              <p className="ww-adopt-note" data-testid="look-note">
                Your painted map ({lookFile.name}) is kept with the world to look at, not read.{" "}
                <button
                  type="button"
                  className="ww-linklike"
                  onClick={() => {
                    setFile(lookFile);
                    setLookFile(null);
                    setPick("painted");
                  }}
                >
                  Read the painted map instead
                </button>
              </p>
            )}
            {picture && (
              <>
                {pick !== "painted" && (
                  <div className="ww-preview-wrap">
                    <Preview
                      picture={picture}
                      kind={kind}
                      cut={kind === "landmask" ? threshold : seaGrey}
                    />
                    {!boxBad &&
                      [60, 30, 0, -30, -60].map((lat) => {
                        const top =
                          ((boxNums.latMaxDeg - lat) / (boxNums.latMaxDeg - boxNums.latMinDeg)) *
                          100;
                        return top > 1 && top < 99 ? (
                          <i
                            key={lat}
                            className="ww-lat-line"
                            style={{ top: `${top}%` }}
                            data-lat={lat}
                          >
                            <span>
                              {lat === 0 ? "Equator" : `${Math.abs(lat)}°${lat > 0 ? "N" : "S"}`}
                            </span>
                          </i>
                        ) : null;
                      })}
                  </div>
                )}
                {!partial && pick !== "painted" && (
                  <p className="ww-hint">
                    The picture is wrapped round the world: its left and right edges meet, and its
                    top row becomes the north pole.
                  </p>
                )}
                {pick === "painted" ? null : kind === "landmask" ? (
                  <label>
                    <span>Land is brighter than {Math.round(threshold * 100)}%</span>
                    <input
                      type="range"
                      min="0.05"
                      max="0.95"
                      step="0.01"
                      value={threshold}
                      onChange={(e) => setThreshold(Number(e.target.value))}
                    />
                  </label>
                ) : (
                  <div className="ww-adopt-grid">
                    <label>
                      <span>Black is (metres)</span>
                      <input
                        type="number"
                        value={blackM}
                        onChange={(e) => setBlackM(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>White is (metres)</span>
                      <input
                        type="number"
                        value={whiteM}
                        onChange={(e) => setWhiteM(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>The sea&rsquo;s surface is at grey {Math.round(seaGrey * 100)}%</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.01"
                        value={seaGrey}
                        onChange={(e) => setSeaGrey(Number(e.target.value))}
                      />
                    </label>
                    <label className="ww-adopt-checks">
                      <input
                        type="checkbox"
                        checked={takeMask}
                        onChange={(e) => setTakeMask(e.target.checked)}
                      />
                      <span>
                        Read the land and sea from it too (marked <b>Inferred</b>: worked out from
                        what you brought)
                      </span>
                    </label>
                  </div>
                )}
                {partial && (
                  <>
                    <PartPlacer
                      pixels={partPixels}
                      bar={bar}
                      onBar={setBar}
                      showPicture={pick !== "painted"}
                      start={boxNums}
                      onReady={setPartReady}
                      onBox={(b) => {
                        if (!b) return;
                        setBox({
                          latMin: String(b.latMinDeg),
                          latMax: String(b.latMaxDeg),
                          lonMin: String(b.lonMinDeg),
                          lonMax: String(b.lonMaxDeg),
                        });
                        setEdgesTyped(false);
                      }}
                    />
                    <details className="ww-part-edges" open={edgesTyped || undefined}>
                      <summary>Or type the four edges</summary>
                      <div className="ww-adopt-grid">
                        {(
                          [
                            ["latMin", "South edge (latitude)"],
                            ["latMax", "North edge (latitude)"],
                            ["lonMin", "West edge (longitude)"],
                            ["lonMax", "East edge (longitude)"],
                          ] as const
                        ).map(([k, label]) => (
                          <label key={k}>
                            <span>{label}</span>
                            <input
                              type="number"
                              value={box[k]}
                              onChange={(e) => {
                                setBox({ ...box, [k]: e.target.value });
                                setEdgesTyped(true);
                              }}
                            />
                          </label>
                        ))}
                      </div>
                    </details>
                  </>
                )}
                {boxBad && <p className="ww-adopt-bad">{boxBad}</p>}
                {audit && <AuditList items={audit} />}
              </>
            )}
          </>
        )}

        {step === "places" && (
          <>
            <label>
              <span>A list of places, one a line</span>
              <textarea
                ref={textArea}
                value={text}
                placeholder={"Aldmere, town\nThe Spire, mountain\nKaro, 31.2N, 12E"}
                data-testid="adopt-places"
                aria-invalid={badRows.length > 0}
                aria-describedby="adopt-places-hint adopt-places-problems"
                onChange={(e) => {
                  setText(e.target.value);
                  setPlacesNote(null);
                }}
              />
            </label>
            <p className="ww-hint" id="adopt-places-hint">
              One place a line: <code>Name</code>, <code>Name, kind</code> (town, port, mountain…),
              or <code>Name, latitude, longitude</code> (<code>31.2N, 12E</code> works too).
              {havePicture ? (
                <>
                  {" "}
                  Or <code>Name, x%, y%</code> for where it is on your picture (
                  <code>Karo, 30%, 40%</code> is 30% across and 40% down).
                </>
              ) : null}{" "}
              Leave the position out if you don&rsquo;t know it; you can place it later.
            </p>
            <p
              id="adopt-places-problems"
              className={badRows.length > 0 ? "ww-adopt-bad" : "ww-sr"}
              data-testid="places-summary"
            >
              {badRows.length > 0
                ? `${badRows.length} ${badRows.length === 1 ? "line" : "lines"} could not be read.`
                : ""}
            </p>
            {rows.length > 0 && (
              <table className="ww-readback" data-testid="places-table">
                <caption>How each line was read</caption>
                <thead>
                  <tr>
                    <th scope="col">Line</th>
                    <th scope="col">Name</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Where</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.line}
                      id={`adopt-row-${r.line}`}
                      tabIndex={-1}
                      data-line={r.line}
                      className={r.problem ? "is-bad" : undefined}
                    >
                      <td>{r.line}</td>
                      <td>{r.name}</td>
                      <td>
                        {r.kind === "settlement" ? "town" : "landmark"}
                        {r.kindWord ? ` (from \u201c${r.kindWord}\u201d)` : ""}
                      </td>
                      <td>
                        {r.problem ? (
                          <span className="ww-adopt-bad">not read: {r.problem}</span>
                        ) : r.degrees ? (
                          `${whereWords({ where: r.degrees })} (from the picture)`
                        ) : (
                          <>
                            {whereWords(r)}
                            {!r.where && havePicture && picture && (
                              <>
                                {" "}
                                <button
                                  type="button"
                                  className="ww-linklike"
                                  data-testid="place-on-picture"
                                  aria-pressed={placing === r.line}
                                  onClick={() => setPlacing(placing === r.line ? null : r.line)}
                                >
                                  Place on the picture
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {havePicture && picture && rows.some((r) => !r.problem) && (
              <PlacePicture
                picture={picture}
                kind={kind}
                cut={kind === "landmask" ? threshold : seaGrey}
                dots={rows.flatMap((r) =>
                  r.where && "xPct" in r.where
                    ? [{ x: r.where.xPct, y: r.where.yPct, name: r.name }]
                    : r.where && "lat" in r.where
                      ? [
                          {
                            x:
                              ((r.where.lon - boxNums.lonMinDeg) /
                                (boxNums.lonMaxDeg - boxNums.lonMinDeg)) *
                              100,
                            y:
                              ((boxNums.latMaxDeg - r.where.lat) /
                                (boxNums.latMaxDeg - boxNums.latMinDeg)) *
                              100,
                            name: r.name,
                          },
                        ]
                      : [],
                )}
                waiting={
                  placing !== null
                    ? (parsed.rows.find((r) => r.line === placing)?.name ?? null)
                    : null
                }
                onPick={putOnPicture}
              />
            )}
            <label>
              <span>Entries of your library that are places</span>
              <input
                type="text"
                value={query}
                placeholder="Search by name"
                data-testid="adopt-entry-search"
                onChange={(e) => void search(e.target.value)}
              />
            </label>
            <p className="ww-hint">
              Entries you pick are linked to their place on the map; the entries themselves are not
              changed.
            </p>
            {found.length > 0 && (
              <ul className="ww-adopt-list ww-adopt-found" aria-label="Entries found">
                {found.map((f) => (
                  <li key={f.path}>
                    <button
                      type="button"
                      disabled={entries.some((e) => e.path === f.path)}
                      onClick={() => setEntries([...entries, f])}
                    >
                      {f.title} <small className="muted">{f.path}</small>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {entries.length > 0 && (
              <>
                <ul className="ww-adopt-list" aria-label="Entries chosen">
                  {entries.map((e) => (
                    <li key={e.path}>
                      <span>{e.title}</span>
                      <button
                        type="button"
                        className="ww-ghost"
                        onClick={() => setEntries(entries.filter((x) => x.path !== e.path))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
                <label>
                  <span>These entries are</span>
                  <select
                    value={entryKind}
                    onChange={(e) => setEntryKind(e.target.value as "settlement" | "landmark")}
                  >
                    <option value="settlement">Towns and other places people live</option>
                    <option value="landmark">Landmarks</option>
                  </select>
                </label>
              </>
            )}
          </>
        )}

        {step === "facts" && (
          <>
            <p className="ww-hint">Fill in what you know. The wizard makes up the rest to fit.</p>
            <div className="ww-adopt-grid">
              <label>
                <span>Length of the day (hours)</span>
                <input
                  type="number"
                  value={facts.day}
                  data-testid="fact-day"
                  onChange={(e) => setFacts({ ...facts, day: e.target.value })}
                />
              </label>
              <label>
                <span>Length of the year (days)</span>
                <input
                  type="number"
                  value={facts.year}
                  data-testid="fact-year"
                  onChange={(e) => setFacts({ ...facts, year: e.target.value })}
                />
              </label>
              <label>
                <span>Axial tilt (degrees)</span>
                <input
                  type="number"
                  value={facts.tilt}
                  onChange={(e) => setFacts({ ...facts, tilt: e.target.value })}
                />
              </label>
              <label>
                <span>Number of moons</span>
                <input
                  type="number"
                  value={facts.moons}
                  data-testid="fact-moons"
                  onChange={(e) => setFacts({ ...facts, moons: e.target.value })}
                />
              </label>
            </div>
            {factsBad() && <p className="ww-adopt-bad">{factsBad()}</p>}
          </>
        )}

        {step === "review" && (
          <>
            <h2>The wizard will build your world around these</h2>
            {preview.length === 0 ? (
              <p>Nothing yet: go back and say what you have.</p>
            ) : (
              <ul className="ww-adopt-list" data-testid="adopt-review">
                {preview.map((g) => (
                  <li key={g.id} data-given-item={g.id}>
                    <GivenChip how={g.how} />
                    <span>{g.label}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="ww-hint">
              <b>Given</b>: what you brought. It is kept exactly and locked; no run changes it, and
              the wizard asks before any fix touches it. <b>Inferred</b>: worked out from what you
              brought, like the coast read from your height map. The rest of the world is made to
              fit these. You can look at it, change it or make it again. Building takes a few
              seconds after you press Build the world.
            </p>
          </>
        )}
        {error && (
          <p className="ww-adopt-bad" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="ww-adopt-nav">
        <button type="button" className="ww-ghost" onClick={onCancel}>
          Cancel
        </button>
        {at > 0 && (
          <button type="button" className="ww-ghost" onClick={() => setStep(steps[at - 1]!)}>
            Back
          </button>
        )}
        {placesNote && step === "places" && (
          <span className="ww-adopt-bad ww-nav-note" role="alert">
            {placesNote}
          </span>
        )}
        {step !== "review" ? (
          <button type="button" className="primary" data-testid="adopt-next" onClick={goNext}>
            Next
          </button>
        ) : (
          <button
            type="button"
            className="primary"
            data-testid="adopt-create"
            disabled={working || preview.length === 0}
            onClick={() => void create()}
          >
            {working ? "Making the world…" : "Build the world"}
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * The picture, with the places that are on it as dots. While a waiting place is chosen, the next
 * click on the picture sets where it goes (as a share across and down).
 */
function PlacePicture({
  picture,
  kind,
  cut,
  dots,
  waiting,
  onPick,
}: {
  picture: ImportPicture;
  kind: "landmask" | "heightmap";
  cut: number;
  dots: { x: number; y: number; name: string }[];
  waiting: string | null;
  onPick: (xPct: number, yPct: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const p = previewPixels(picture, kind, cut, 560);
    const small = document.createElement("canvas");
    small.width = p.width;
    small.height = p.height;
    small
      .getContext("2d")
      ?.putImageData(
        new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height),
        0,
        0,
      );
    // Drawn at 560 wide whatever the picture's size, so the dots keep their size.
    cv.width = 560;
    cv.height = Math.round((560 * p.height) / p.width);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, cv.width, cv.height);
    p.width = cv.width;
    p.height = cv.height;
    for (const d of dots) {
      const x = (d.x / 100) * p.width;
      const y = (d.y / 100) * p.height;
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 7, y);
      ctx.lineTo(x, y + 7);
      ctx.lineTo(x - 7, y);
      ctx.closePath();
      ctx.fillStyle = "#c2641a";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
      ctx.font = "bold 12px system-ui, sans-serif";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(10,14,20,0.85)";
      ctx.strokeText(d.name, x + 10, y + 4);
      ctx.fillStyle = "#fff";
      ctx.fillText(d.name, x + 10, y + 4);
    }
  }, [picture, kind, cut, dots]);
  return (
    <figure className={`ww-place-picture${waiting ? " is-placing" : ""}`}>
      <canvas
        ref={canvas}
        data-testid="place-picture"
        role="img"
        aria-label={
          waiting
            ? `Your picture. Click where ${waiting} goes.`
            : "Your picture, with your places on it"
        }
        onClick={(e) => {
          if (!waiting) return;
          const r = e.currentTarget.getBoundingClientRect();
          onPick(
            Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
            Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
          );
        }}
      />
      <figcaption>
        {waiting
          ? `Click on the picture where ${waiting} goes.`
          : "Your picture, with the places that have a spot. Choose Place on the picture in the table to put a waiting place on it."}
      </figcaption>
    </figure>
  );
}
