/**
 * "Bring an existing world": a guided flow on the worlds page. The author says what they already
 * have (a picture of the land, a list of places, entries of the library, facts such as the length of
 * the day), and a wizard world is built around it: what is brought is given, the rest is made to fit,
 * and nothing is changed without asking.
 */
import { useMemo, useRef, useState } from "react";
import { api, ApiFailure } from "../../../api.ts";
import { useProjectWork } from "../../../projectWork.ts";
import {
  type AdoptPlan,
  type PlaceLine,
  adoptWorld,
  parsePlaces,
} from "../../../wizard/audit/index.ts";
import { recordOf } from "../session.ts";
import {
  type Box,
  WORLD_BOX,
  auditImport,
  boxProblem,
  detectSeaGrey,
  makeRef,
  pictureHash,
  seaLevelFor,
} from "../tools/importModel.ts";
import type { ImportPicture } from "../tools/importModel.ts";
import { decodePicture, keepPicture } from "../tools/importPicture.ts";
import { AuditList, Preview } from "../tools/ImportUi.tsx";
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
  const [name, setName] = useState("My world");
  const [have, setHave] = useState({ picture: false, places: false, facts: false });
  const [step, setStep] = useState<Step>("start");
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  // The picture.
  const fileInput = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<"landmask" | "heightmap">("landmask");
  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<ImportPicture | null>(null);
  const [threshold, setThreshold] = useState(0.5);
  const [seaGrey, setSeaGrey] = useState(0.5);
  const [blackM, setBlackM] = useState("-8000");
  const [whiteM, setWhiteM] = useState("8000");
  const [partial, setPartial] = useState(false);
  const [box, setBox] = useState({ latMin: "-45", latMax: "45", lonMin: "-90", lonMax: "90" });
  const [takeMask, setTakeMask] = useState(true);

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

  const parsed = useMemo(() => parsePlaces(text), [text]);
  const places: PlaceLine[] = useMemo(
    () => [
      ...parsed.lines,
      ...entries.map((e) => ({ name: e.title, kind: entryKind, entryPath: e.path })),
    ],
    [parsed.lines, entries, entryKind],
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
    return auditImport(picture, {
      kind,
      box: boxNums,
      threshold,
      seaGrey,
      blackM: black,
      whiteM: white,
    });
    // boxNums is rebuilt each render from the strings.
  }, [picture, kind, threshold, seaGrey, black, white, heightsOk, boxBad, partial, box]);

  async function choose(f: File | null) {
    setFile(f);
    setError(null);
    if (!f) return;
    try {
      const p = await decodePicture(f);
      setPicture(p);
      if (kind === "heightmap") startHeights(p);
    } catch {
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

  function planOf(assetId = "uploaded", hash = ""): AdoptPlan {
    const base = {
      assetId,
      name: file?.name ?? "",
      hash,
      box: boxNums,
      smooth: kind === "heightmap",
    };
    return {
      name: name.trim() || "My world",
      seed: 1 + Math.floor(Math.random() * 999_999),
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
    [have, picture, kind, takeMask, places, facts, heightsOk, black, white, seaGrey, name],
  );

  const problemHere = (): string | null => {
    if (step === "start") {
      if (!name.trim()) return "Give the world a name.";
      if (!have.picture && !have.places && !have.facts) return "Tick at least one thing you have.";
    }
    if (step === "picture") {
      if (!picture) return "Choose a picture.";
      if (boxBad) return boxBad;
      if (kind === "heightmap" && !heightsOk) return "White must be higher than black.";
    }
    if (step === "places") {
      if (parsed.problems.length > 0) return parsed.problems[0]!.message;
      if (places.length === 0) return "Write at least one place, or pick an entry.";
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
      if (have.picture && picture) {
        if (!file) throw new Error("Choose the picture again.");
        assetId = (await work.api.upload(file)).path;
        keepPicture(assetId, picture);
      }
      const adopted = adoptWorld(planOf(assetId, picture ? pictureHash(picture) : ""));
      const res = await api.createWorld(adopted.inputs.name, recordOf(adopted.inputs, false));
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

  return (
    <section className="ww-adopt" aria-label="Bring an existing world" data-testid="adopt-flow">
      <h1>Bring an existing world</h1>
      <p className="muted">
        Tell the wizard what you already have. What you bring is kept exactly as it is and marked
        <b> Given</b>; the wizard makes the rest to fit it. Nothing you bring is changed without
        asking.
      </p>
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
                  <b>Places</b>: a list of towns and landmarks, and entries of your library.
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
              from the library, and importing a map file with its own projection and colour key.
            </p>
          </>
        )}

        {step === "picture" && (
          <>
            <div className="ww-seg" role="group" aria-label="What the picture is">
              {(["landmask", "heightmap"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={kind === k}
                  onClick={() => {
                    setKind(k);
                    if (k === "heightmap" && picture) startHeights(picture);
                  }}
                >
                  {k === "landmask" ? "A land mask" : "A height map"}
                </button>
              ))}
            </div>
            <p className="ww-hint">
              {kind === "landmask"
                ? "White is land, black is sea. A coloured map image works too: it is read as greys."
                : "Greys are heights: black the lowest, white the highest."}
            </p>
            <div>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label="Picture (PNG, JPEG or WebP)"
                data-testid="adopt-file"
                onChange={(e) => void choose(e.target.files?.[0] ?? null)}
              />
            </div>
            {picture && (
              <>
                <Preview
                  picture={picture}
                  kind={kind}
                  cut={kind === "landmask" ? threshold : seaGrey}
                />
                {kind === "landmask" ? (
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
                      <span>Read the land and sea from it too (marked Inferred)</span>
                    </label>
                  </div>
                )}
                <label className="ww-adopt-checks">
                  <input
                    type="checkbox"
                    checked={partial}
                    onChange={(e) => setPartial(e.target.checked)}
                  />
                  <span>The picture covers only a part of the world</span>
                </label>
                {partial && (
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
                          onChange={(e) => setBox({ ...box, [k]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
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
                value={text}
                placeholder={"Aldmere, town\nThe Spire, mountain\nKaro, 31.2N, 12E"}
                data-testid="adopt-places"
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <p className="ww-hint">
              Write <code>Name</code>, <code>Name, kind</code> or{" "}
              <code>Name, latitude, longitude</code>. A place with a position goes exactly there. A
              place without one waits, and the wizard finds a place for it once the world is built.
            </p>
            {parsed.problems.map((p) => (
              <p key={p.line} className="ww-adopt-bad">
                Line {p.line}: {p.message}
              </p>
            ))}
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
            <p className="ww-hint">Fill in what you know; leave the rest blank to have it made.</p>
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
            <h2>Here is what the world will be built around</h2>
            {preview.length === 0 ? (
              <p>Nothing yet: go back and say what you have.</p>
            ) : (
              <ul className="ww-adopt-list" data-testid="adopt-review">
                {preview.map((g) => (
                  <li key={g.id} data-given-item={g.id}>
                    <span className={`ww-given is-${g.how}`}>
                      {g.how === "given" ? "Given" : "Inferred"}
                    </span>
                    <span>{g.label}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="ww-hint">
              Given things are locked: a picture&rsquo;s stage, your places, the facts on the solar
              system. A run never changes them. Everything else is made from the seed to fit them,
              and you can look at it, change it or run it again. The world is built when it opens.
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
        {step !== "review" ? (
          <button
            type="button"
            className="primary"
            data-testid="adopt-next"
            onClick={() => {
              const p = problemHere();
              if (p) return setError(p);
              setError(null);
              setStep(steps[at + 1]!);
            }}
          >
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
            {working ? "Making the world…" : "Make the world"}
          </button>
        )}
      </div>
    </section>
  );
}
