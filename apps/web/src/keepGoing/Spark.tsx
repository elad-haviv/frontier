/**
 * Stage 75: the spark at the top of Home. One prompt from the person's own world, picked as
 * Frontier opens and kept for the visit, with a button that starts the work and "Another spark".
 * See docs/designs/stage-75-spark-on-home.md.
 */
import type { Spark as SparkData, SparkResponse } from "@frontier/schema";
import {
  CalendarDays,
  EyeOff,
  Hourglass,
  Link2,
  Map as MapIcon,
  MessageCircle,
  PenLine,
  Settings as Cog,
  Shuffle,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  api,
  ApiFailure,
  chronicleUrl,
  editUrl,
  entryUrl,
  imageUrl,
  mapUrl,
  talkUrl,
} from "../api.ts";
import { Link, useNavigate } from "../nav.tsx";
import { useCanWrite } from "../components/projectContext.ts";
import { ActionButton } from "../components/ui/ActionButton.tsx";
import { Icon } from "../components/ui/Icon.tsx";
import { Menu, MenuItem, MenuSeparator } from "../components/ui/Menu.tsx";
import { useToast } from "../components/ui/Toast.tsx";
import { shortcutText, useScope, useShortcut } from "../keys.ts";
import { projectKey } from "../projectStorage.ts";
import { useNeedsConnection } from "../sync/connection.ts";
import {
  editorSparkQuery,
  rememberSeen,
  sparkSwitchOf,
  SPARK_NOW,
  SPARK_SEEN,
  SPARK_SKIPPED,
  readList,
  writeList,
} from "./sparkModel.ts";
import { sparkLeaves } from "./sparkTravel.ts";
import "./Spark.css";

type StartWriting = NonNullable<SparkResponse["startWriting"]>;

/** Where a What if's "Start writing" goes, when it opens the New entry dialog. */
export interface NewEntryAsk {
  name: string;
  folder: string;
  /** Added to the editor's address once the entry is made. */
  query: string;
}

function readNow(): { spark: SparkData; startWriting: StartWriting } | null {
  try {
    const raw = sessionStorage.getItem(projectKey(SPARK_NOW));
    return raw ? (JSON.parse(raw) as { spark: SparkData; startWriting: StartWriting }) : null;
  } catch {
    return null;
  }
}
function writeNow(value: { spark: SparkData; startWriting: StartWriting } | null): void {
  try {
    const key = projectKey(SPARK_NOW);
    if (value) {
      sessionStorage.setItem(key, JSON.stringify(value));
      // Kept on the device too, to show again with no connection.
      localStorage.setItem(key, JSON.stringify(value));
    } else sessionStorage.removeItem(key);
  } catch {
    // Private mode: the spark is simply picked again next time.
  }
}
function lastKept(): { spark: SparkData; startWriting: StartWriting } | null {
  try {
    const raw = localStorage.getItem(projectKey(SPARK_NOW));
    return raw ? (JSON.parse(raw) as { spark: SparkData; startWriting: StartWriting }) : null;
  } catch {
    return null;
  }
}

/** Initials of a name, for the round badges. */
const initials = (name: string): string =>
  name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter((w) => w.length > 0 && w[0] === w[0]!.toUpperCase())
    .slice(0, 2)
    .map((w) => w[0])
    .join("") || name.slice(0, 1).toUpperCase();

/** A colour from a name, the same each time, from the app's own earthy set. */
const HUES = ["#2f5d8a", "#6b4a2f", "#5e4a7a", "#3f6b4a", "#8a3b2f", "#4a5f6b", "#7a5a1f"];
const hueOf = (name: string): string => {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length]!;
};

const KIND_LABEL: Record<SparkData["kind"], { icon: typeof Sparkles; label: string }> = {
  whatIf: { icon: Link2, label: "What if" },
  corner: { icon: MapIcon, label: "Unexplored corner" },
  voice: { icon: MessageCircle, label: "A word from" },
  name: { icon: Link2, label: "Loose thread" },
  next: { icon: Hourglass, label: "Loose thread" },
  day: { icon: CalendarDays, label: "On this day" },
  event: { icon: Hourglass, label: "From the chronicle" },
  first: { icon: Sparkles, label: "A first spark" },
};

// ---- The pictures on the left ----------------------------------------------------------------

function Badge({ title, sub }: { title: string; sub?: string | null }) {
  return (
    <div className="spark-tok">
      <div className="spark-disc" style={{ background: hueOf(title) }} aria-hidden="true">
        {initials(title)}
      </div>
      <span>{title}</span>
      {sub && <small>{sub}</small>}
    </div>
  );
}

/** The map under the empty part, cropped by an SVG in map units, with the part ringed. */
function MapCrop({ spark }: { spark: Extract<SparkData, { kind: "corner" }> }) {
  const [x0, y0, x1, y1] = spark.box;
  const w = x1 - x0;
  const h = y1 - y0;
  // Some of the land around it, for where it is.
  const pad = Math.max(w, h) * 0.6;
  const [mw, mh] = spark.size;
  // Kept inside the map, so the edge of its picture doesn't show.
  const vw = Math.min(w + pad * 2, mw);
  const vh = Math.min(h + pad * 2, mh);
  const clamp = (v: number, size: number, max: number) => Math.max(0, Math.min(v, max - size));
  const view = [clamp(x0 - pad, vw, mw), clamp(y0 - pad, vh, mh), vw, vh];
  const pic = spark.picture;
  return (
    <svg
      className="spark-map"
      viewBox={view.join(" ")}
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={`Part of the map ${spark.mapTitle}, with the empty part ringed`}
    >
      <rect x={view[0]} y={view[1]} width={view[2]} height={view[3]} className="spark-map-ground" />
      {pic && (
        <image
          href={imageUrl(pic.path, 1280)}
          x={pic.extent[0]}
          y={pic.extent[1]}
          width={pic.extent[2] - pic.extent[0]}
          height={pic.extent[3] - pic.extent[1]}
          preserveAspectRatio="none"
        />
      )}
      <ellipse
        cx={x0 + w / 2}
        cy={y0 + h / 2}
        rx={w * 0.62}
        ry={h * 0.62}
        className="spark-ring"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Art({ spark }: { spark: SparkData }) {
  switch (spark.kind) {
    case "whatIf":
      return (
        <div className="spark-pair">
          <Badge title={spark.a.title} sub={spark.a.type} />
          <div className="spark-gap" aria-hidden="true">
            <b>?</b>
          </div>
          <Badge title={spark.b.title} sub={spark.b.type} />
        </div>
      );
    case "corner":
      return <MapCrop spark={spark} />;
    case "voice":
      return (
        <div className="spark-voice">
          {spark.picture ? (
            <img className="spark-disc is-big is-face" src={imageUrl(spark.picture, 320)} alt="" />
          ) : (
            <div className="spark-disc is-big" style={{ background: hueOf(spark.title) }}>
              {initials(spark.title)}
            </div>
          )}
          <div className="spark-bubble" aria-hidden="true">
            …
          </div>
        </div>
      );
    case "name":
      return (
        <div className="spark-thread">
          {spark.examples.slice(0, 2).map((e, i) => (
            <div key={e.path} className={`spark-doc is-${i}`} aria-hidden="true">
              <b>{e.title}</b>
              <span>
                …<u>{spark.name}</u>…
              </span>
            </div>
          ))}
        </div>
      );
    case "next":
    case "event":
    case "day":
      if (spark.picture) {
        return <img className="spark-photo" src={imageUrl(spark.picture, 640)} alt="" />;
      }
      if (spark.kind === "next") {
        return (
          <div className="spark-chron" aria-hidden="true">
            <div className="spark-bar" style={{ marginLeft: "0%", width: "38%" }} />
            <div className="spark-bar" style={{ marginLeft: "22%", width: "40%" }} />
            <div className="spark-row">
              <div className="spark-bar is-hot" style={{ marginLeft: "50%", width: "30%" }}>
                {spark.spanName}
              </div>
              <div className="spark-after">?</div>
            </div>
          </div>
        );
      }
      return (
        <div className="spark-blank">
          <div className="spark-disc is-accent">
            <Icon icon={spark.kind === "day" ? CalendarDays : Hourglass} />
          </div>
        </div>
      );
    case "first":
      return (
        <div className="spark-blank">
          <div className="spark-disc is-accent">
            <Icon icon={Sparkles} />
          </div>
        </div>
      );
  }
}

/** The line under the prompt: where it came from, with links. */
function Source({ spark }: { spark: SparkData }) {
  const L = ({ path, title }: { path: string; title: string }) => (
    <Link to={entryUrl(path)}>{title}</Link>
  );
  switch (spark.kind) {
    case "whatIf":
      return (
        <>
          Neither mentions the other, and no Tree ties them. <L {...spark.a} /> · <L {...spark.b} />
          {spark.ai && " · Asked by AI."}
        </>
      );
    case "corner":
      return (
        <>
          No marker, label, zone or path there yet, on the map{" "}
          <Link to={mapUrl(spark.map)}>{spark.mapTitle}</Link>.
        </>
      );
    case "voice":
      return (
        <>
          <L path={spark.path} title={spark.title} />
          {spark.about ? `: ${spark.about}` : ""}{" "}
          {spark.line && "Written by AI in their voice, so it isn't canon until you write it in."}
        </>
      );
    case "name":
      return (
        <>
          In{" "}
          {spark.examples.map((e, i) => (
            <span key={e.path}>
              {i > 0 && (i === spark.examples.length - 1 ? " and " : ", ")}
              <L {...e} />
            </span>
          ))}
          {spark.mentions > spark.examples.length && " and more"}.
          {spark.folder && ` Likely folder: ${spark.folder}.`}
        </>
      );
    case "next":
      return (
        <>
          The last event in the chronicle{" "}
          <Link to={`${chronicleUrl(spark.chronicle)}?span=${encodeURIComponent(spark.span)}`}>
            {spark.chronicleTitle}
          </Link>
          .
          {spark.entry && (
            <>
              {" "}
              See <L {...spark.entry} />.
            </>
          )}
        </>
      );
    case "day":
      return <>{spark.firstLine ? <>“{spark.firstLine}”</> : <L {...spark} />}</>;
    case "event":
      return (
        <>
          In{" "}
          <Link to={`${chronicleUrl(spark.chronicle)}?span=${encodeURIComponent(spark.span)}`}>
            {spark.chronicleTitle}
          </Link>
          .{spark.firstLine && <> “{spark.firstLine}”</>}
        </>
      );
    case "first":
      return <>A question to start from, while the world is small.</>;
  }
}

// ---- The card -------------------------------------------------------------------------------

export function Spark({ onNewEntry }: { onNewEntry: (ask: NewEntryAsk) => void }) {
  const [now, setNow] = useState(readNow);
  const [busy, setBusy] = useState(false);
  const [fading, setFading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const offline = useNeedsConnection();
  const canWrite = useCanWrite();
  const navigate = useNavigate();
  const toast = useToast();
  const stop = useRef<AbortController | null>(null);
  useScope("home");
  useEffect(() => () => stop.current?.abort(), []);

  async function load(after?: string, extraNot: string[] = []) {
    stop.current?.abort();
    const control = new AbortController();
    stop.current = control;
    setBusy(true);
    setProblem(null);
    try {
      const not = [...readList(SPARK_SKIPPED), ...readList(SPARK_SEEN), ...extraNot];
      const r = await api.spark(not, after, control.signal);
      if (control.signal.aborted) return;
      if (!r.spark) {
        setHidden(true);
        writeNow(null);
        return;
      }
      const next = { spark: r.spark, startWriting: r.startWriting ?? "box" };
      rememberSeen(r.spark.id);
      writeNow(next);
      setNow(next);
      setHidden(false);
    } catch (err) {
      if (control.signal.aborted) return;
      const kept = lastKept();
      if (!now && kept) setNow(kept);
      else if (!now) setHidden(true);
      setProblem(err instanceof ApiFailure ? err.message : "Couldn't find another spark.");
    } finally {
      if (!control.signal.aborted) {
        setBusy(false);
        setFading(false);
      }
    }
  }

  // A spark is picked once a visit: coming back to Home shows the same one.
  useEffect(() => {
    if (!now) void load();
  }, []);

  function another() {
    if (busy) return;
    setFading(true);
    void load(now?.spark.kind);
  }
  useShortcut("home.spark", () => {
    if (!now || offline) return false;
    another();
  });

  if (hidden || !now) {
    return now === null && !hidden ? <div className="spark is-loading" aria-hidden="true" /> : null;
  }
  const { spark, startWriting } = now;
  const kind = KIND_LABEL[spark.kind];
  const label = spark.kind === "voice" ? `${kind.label} ${spark.title}` : kind.label;

  async function hear() {
    if (spark.kind !== "voice") return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.sparkVoice(spark.path);
      if (r.spark) {
        const next = { spark: r.spark, startWriting };
        writeNow(next);
        setNow(next);
      }
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "The note couldn't be written.");
    } finally {
      setBusy(false);
    }
  }

  async function whatIf() {
    if (spark.kind !== "whatIf") return;
    const other = spark.write === spark.a.path ? spark.b : spark.a;
    const query = editorSparkQuery(spark.question, [other.path]);
    if (startWriting === "newEntry") {
      const folder = spark.write.includes("/") ? spark.write.replace(/\/[^/]*$/, "") : "";
      onNewEntry({
        name: "",
        folder,
        query: editorSparkQuery(spark.question, [spark.a.path, spark.b.path]),
      });
      return;
    }
    if (startWriting === "note") {
      try {
        await api.addNote({
          path: spark.write,
          title: "What if",
          text: `${spark.question}\n\nSee [[${other.title}]].`,
        });
        toast({ message: "Added as a private note on the entry." });
        navigate(entryUrl(spark.write));
      } catch (err) {
        setProblem(err instanceof ApiFailure ? err.message : "The note couldn't be added.");
      }
      return;
    }
    sparkLeaves();
    navigate(`${editUrl(spark.write)}?${query}`);
  }

  /** The primary button: its words, its icon and what it does. */
  const primary: { text: string; icon: typeof PenLine; go: () => void } | null = (() => {
    switch (spark.kind) {
      case "whatIf":
        return canWrite
          ? { text: "Start writing", icon: PenLine, go: () => void whatIf() }
          : {
              text: `Read ${spark.a.title}`,
              icon: PenLine,
              go: () => navigate(entryUrl(spark.a.path)),
            };
      case "corner": {
        const [x0, y0, x1, y1] = spark.box;
        const w = Math.max(x1 - x0, y1 - y0);
        const k = Math.max(0.01, (Math.min(window.innerWidth, 1400) * 0.55) / (w * 2.2));
        const v = ["f", ((x0 + x1) / 2).toFixed(1), ((y0 + y1) / 2).toFixed(1), k.toFixed(4)].join(
          ",",
        );
        return {
          text: canWrite ? "Explore it" : "Show it on the map",
          icon: MapIcon,
          go: () => navigate(`${mapUrl(spark.map)}?v=${v}${canWrite ? "&edit=1&tool=marker" : ""}`),
        };
      }
      case "voice":
        if (!spark.line)
          return { text: `Hear from ${spark.title}`, icon: MessageCircle, go: () => void hear() };
        return {
          text: "Answer",
          icon: MessageCircle,
          go: () => navigate(`${talkUrl(spark.path)}?said=${encodeURIComponent(spark.line ?? "")}`),
        };
      case "name":
        return canWrite
          ? {
              text: "Write it",
              icon: PenLine,
              go: () =>
                onNewEntry({
                  name: spark.name,
                  folder: spark.folder ?? "",
                  query: editorSparkQuery(
                    spark.question,
                    spark.examples.map((e) => e.path),
                  ),
                }),
            }
          : null;
      case "next":
        return {
          text: canWrite ? "Add what came next" : "Open the chronicle",
          icon: Hourglass,
          go: () =>
            navigate(
              `${chronicleUrl(spark.chronicle)}?span=${encodeURIComponent(spark.span)}${canWrite ? "&after=1" : ""}`,
            ),
        };
      case "day":
        return canWrite
          ? { text: "Continue it", icon: PenLine, go: () => navigate(editUrl(spark.path)) }
          : {
              text: `Read ${spark.title}`,
              icon: PenLine,
              go: () => navigate(entryUrl(spark.path)),
            };
      case "event":
        return spark.entry && canWrite
          ? {
              text: "Start writing",
              icon: PenLine,
              go: () => {
                sparkLeaves();
                navigate(`${editUrl(spark.entry!.path)}?${editorSparkQuery(spark.question, [])}`);
              },
            }
          : {
              text: "Open the chronicle",
              icon: Hourglass,
              go: () =>
                navigate(`${chronicleUrl(spark.chronicle)}?span=${encodeURIComponent(spark.span)}`),
            };
      case "first":
        return canWrite
          ? {
              text: "Write it",
              icon: PenLine,
              go: () =>
                onNewEntry({ name: "", folder: "", query: editorSparkQuery(spark.question, []) }),
            }
          : null;
    }
  })();

  function skip() {
    writeList(SPARK_SKIPPED, [...readList(SPARK_SKIPPED), spark.id], 300);
    toast({ message: "Skipped. That spark won't come back." });
    another();
  }
  async function noMore() {
    const which = sparkSwitchOf(spark.kind);
    if (!which) return skip();
    try {
      await api.setKeepGoingSettings({ spark: { kinds: { [which]: false } } });
      toast({
        message: "That kind won't come up again. Turn it back on in Settings › Keep going.",
      });
      another();
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "The setting couldn't be saved.");
    }
  }

  const key = shortcutText("home.spark");
  const isQuote = spark.kind === "voice" && spark.line !== null;
  return (
    <section
      className={`spark is-${spark.kind}${fading ? " is-fading" : ""}`}
      aria-roledescription="spark"
      aria-labelledby="spark-q"
      aria-busy={busy}
    >
      <div className="spark-art">
        <Art spark={spark} />
      </div>
      <div className="spark-body">
        <div className="spark-kind">
          <Icon icon={kind.icon} size="sm" /> {label}
          {(spark.kind === "voice" || (spark.kind === "whatIf" && spark.ai)) && (
            <span className="spark-ai">AI</span>
          )}
        </div>
        <p id="spark-q" className={`spark-q${isQuote ? " is-quote" : ""}`} aria-live="polite">
          {isQuote ? <q>{spark.question}</q> : spark.question}
        </p>
        <p className="spark-ctx">
          <Source spark={spark} />
        </p>
        {problem && <p className="spark-problem">{problem}</p>}
        <div className="home-actions spark-actions">
          {primary && (
            <ActionButton className="home-btn is-primary" disabled={busy} onClick={primary.go}>
              <Icon icon={primary.icon} size="sm" /> {primary.text}
            </ActionButton>
          )}
          <ActionButton
            className="home-btn"
            disabled={busy || offline !== undefined}
            title={offline ?? (key ? `Another spark (${key})` : "Another spark")}
            onClick={another}
          >
            <Icon icon={Shuffle} size="sm" /> <span className="spark-long">Another spark</span>
            <span className="spark-short">Another</span>
            {key && <kbd className="home-kbd spark-key">{key}</kbd>}
          </ActionButton>
        </div>
      </div>
      <Menu label="More about this spark" className="spark-more">
        {sparkSwitchOf(spark.kind) && (
          <MenuItem icon={EyeOff} onSelect={() => void noMore()}>
            No more sparks of this kind
          </MenuItem>
        )}
        <MenuItem icon={X} onSelect={skip}>
          Not this one again
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon={Cog} onSelect={() => navigate("/settings/you/keep-going")}>
          Spark settings…
        </MenuItem>
      </Menu>
    </section>
  );
}
