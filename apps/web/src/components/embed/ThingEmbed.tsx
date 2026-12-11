/**
 * A map, a chronicle or a tree shown in the page of an entry (stage 44), where the text says
 * `![[Name]]`. It only looks: the picture opens the real page, and nothing inside it pans, zooms
 * or edits, so reading an entry can never change one.
 */
import { initialView } from "@frontier/geo";
import { type ChronicleFile, planarSpace, type MapFile } from "@frontier/schema";
import { formatYears } from "@frontier/time";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { chronicleUrl, mapImageUrl, mapUrl, treeUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { drawOverlayPicture } from "./mapPicture.ts";
import { MapArt } from "../maps/MapArt.tsx";
import { useProjectWork } from "../../projectWork.ts";
import { THING_WORD, type Thing, type ThingKind, useThings } from "../../render/things.ts";
import { treeGraph, useRelations, useTrees } from "../../trees/data.ts";
import { bounds, CARD_H, CARD_W, layoutTree, title } from "../../trees/model.ts";
import { gensFor, stripOf } from "./embedLayout.ts";
import "./ThingEmbed.css";

const urlOf = (t: Pick<Thing, "kind" | "id">) =>
  t.kind === "map" ? mapUrl(t.id) : t.kind === "chronicle" ? chronicleUrl(t.id) : treeUrl(t.id);

function Card({
  kind,
  title: name,
  url,
  width,
  children,
  foot,
}: {
  kind: ThingKind;
  title: string;
  url: string;
  width: number | null;
  children: ReactNode;
  foot?: ReactNode;
}) {
  const word = THING_WORD[kind];
  return (
    <span
      className="embed"
      role="group"
      aria-label={`${word}: ${name}`}
      style={width ? { maxWidth: width } : undefined}
    >
      <span className="embed-head">
        <span className="embed-kind">{word}</span>
        <span className="embed-title">{name}</span>
        <Link to={url} className="embed-open">
          Open {word.toLowerCase()} ↗
        </Link>
      </span>
      <Link to={url} className="embed-view" aria-label={`Open ${word.toLowerCase()} ${name}`}>
        {children}
      </Link>
      {foot && <span className="embed-foot">{foot}</span>}
    </span>
  );
}

function Missing({ children }: { children: ReactNode }) {
  return <span className="embed embed-missing">{children}</span>;
}

export function ThingEmbed({ target, width }: { target: string; width: number | null }) {
  const [kind, id = ""] = target.split(":") as [string, string?];
  const { things, ready } = useThings();
  if (kind === "missing") {
    return (
      <Missing>
        <span>
          <b>No {id} of that name.</b> It may have been renamed or deleted.
        </span>
      </Missing>
    );
  }
  const thing = things.find((t) => t.kind === kind && t.id === id);
  if (!thing) {
    return ready ? (
      <Missing>
        <span>A {kind} you cannot see here.</span>
      </Missing>
    ) : (
      <Missing>
        <span>Loading…</span>
      </Missing>
    );
  }
  if (thing.kind === "map") return <MapEmbed thing={thing} width={width} />;
  if (thing.kind === "chronicle") return <ChronicleEmbed thing={thing} width={width} />;
  return <TreeEmbed thing={thing} width={width} />;
}

/* ---------------------------------------------------------------- maps */

function MapEmbed({ thing, width }: { thing: Thing; width: number | null }) {
  const work = useProjectWork();
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "picture"; url: string; year: string | null }
    | { kind: "art" }
    | { kind: "offline" }
  >({ kind: "loading" });
  const wide = Math.min(width ?? 760, 760);

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    (async () => {
      let loaded;
      try {
        loaded = await work.api.map(thing.id);
      } catch {
        if (live) setState({ kind: "offline" });
        return;
      }
      const map: MapFile = loaded.map;
      if (map.space.kind === "stars" || map.space.kind === "system") {
        if (live) setState({ kind: "art" });
        return;
      }
      try {
        const space = planarSpace(map.space);
        const high =
          map.space.kind === "flat"
            ? Math.round(Math.min(520, Math.max(200, (wide * map.space.height) / map.space.width)))
            : Math.min(wide, 420);
        const blob = await drawOverlayPicture({
          map,
          view: initialView(space, wide, high),
          width: wide,
          height: high,
          images: map.images
            .filter((i) => i.visible)
            .map((i) => ({ ...i, url: mapImageUrl(i.path, 2560) })),
          names: loaded.entries,
        });
        if (!live) return;
        made = URL.createObjectURL(blob);
        setState({ kind: "picture", url: made, year: null });
      } catch {
        if (live) setState({ kind: "art" });
      }
    })();
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [work, thing.id, wide]);

  const row = useMemo(
    () => ({
      id: thing.id,
      title: thing.title,
      kind: thing.mapKind ?? "flat",
      schematic: false,
      features: 0,
      state: "published" as const,
      under: null,
      edited: null,
      preview: null,
      tags: [],
    }),
    [thing],
  );

  return (
    <Card
      kind="map"
      title={thing.title}
      url={urlOf(thing)}
      width={width}
      foot={
        state.kind === "offline" ? (
          <span>Needs a connection to draw.</span>
        ) : (
          <span>Click the picture to open it</span>
        )
      }
    >
      {state.kind === "picture" ? (
        <img src={state.url} alt="" className="embed-img" loading="lazy" />
      ) : state.kind === "art" ? (
        <span className="embed-art">
          <MapArt row={row} />
        </span>
      ) : (
        <span className="embed-wait">
          {state.kind === "offline" ? "This map is not on this device yet." : "Drawing the map…"}
        </span>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------- chronicles */

const W = 760;
const LABEL = 96;
const BAR = 20;
const GAP = 6;

function ChronicleEmbed({ thing, width }: { thing: Thing; width: number | null }) {
  const work = useProjectWork();
  const [chronicle, setChronicle] = useState<ChronicleFile | "offline" | null>(null);
  useEffect(() => {
    let live = true;
    work.api.chronicle(thing.id).then(
      (r) => live && setChronicle(r.chronicle),
      () => live && setChronicle("offline"),
    );
    return () => {
      live = false;
    };
  }, [work, thing.id]);

  const strip = useMemo(
    () => (chronicle && chronicle !== "offline" ? stripOf(chronicle) : null),
    [chronicle],
  );
  if (!strip) {
    return (
      <Card kind="chronicle" title={thing.title} url={urlOf(thing)} width={width}>
        <span className="embed-wait">
          {chronicle === "offline" ? "This chronicle is not on this device yet." : "Loading…"}
        </span>
      </Card>
    );
  }
  let y = 8;
  const lanes = strip.lanes.map((l) => {
    const top = y;
    y += l.rows * (BAR + GAP) + GAP;
    return { ...l, top };
  });
  const H = y + 22;
  const span = W - LABEL - 8;
  const [y0, y1] = strip.years ?? [0, 1];
  return (
    <Card
      kind="chronicle"
      title={thing.title}
      url={urlOf(thing)}
      width={width}
      foot={
        <>
          <span>
            {strip.years
              ? `${formatYears(Math.round(y0), Math.round(y0))} to ${formatYears(Math.round(y1), Math.round(y1))}`
              : "No dates yet"}
          </span>
          {strip.undated > 0 && strip.years && <span>{strip.undated} without dates</span>}
        </>
      }
    >
      <svg
        className="embed-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Chronicle ${thing.title}`}
      >
        {lanes.map((l) => (
          <g key={l.id}>
            <text x={8} y={l.top + BAR - 5} className="embed-lane">
              {l.name.length > 14 ? `${l.name.slice(0, 13)}…` : l.name}
            </text>
            {l.bars.map((b) => {
              const x = LABEL + b.from * span;
              const w = Math.max(b.point ? 10 : 6, (b.to - b.from) * span);
              const by = l.top + b.row * (BAR + GAP);
              return (
                <g key={b.id}>
                  <rect
                    x={x}
                    y={by}
                    width={w}
                    height={BAR}
                    rx={b.point ? BAR / 2 : 4}
                    fill={l.color}
                    fillOpacity={0.22}
                    stroke={l.color}
                  />
                  {w > 40 && (
                    <text x={x + 6} y={by + BAR - 6} className="embed-bar">
                      {b.name.length * 6.2 > w - 10
                        ? `${b.name.slice(0, Math.max(1, Math.floor((w - 16) / 6.2)))}…`
                        : b.name}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
        <line x1={LABEL} x2={W - 8} y1={H - 20} y2={H - 20} className="embed-rule" />
        {strip.years &&
          [0, 0.25, 0.5, 0.75, 1].map((f) => (
            <text
              key={f}
              x={LABEL + f * span}
              y={H - 6}
              textAnchor={f === 0 ? "start" : f === 1 ? "end" : "middle"}
              className="embed-tick"
            >
              {formatYears(Math.round(y0 + f * (y1 - y0)), Math.round(y0 + f * (y1 - y0)))}
            </text>
          ))}
      </svg>
    </Card>
  );
}

/* --------------------------------------------------------------- trees */

function TreeEmbed({ thing, width }: { thing: Thing; width: number | null }) {
  const trees = useTrees();
  const relations = useRelations();
  const line = trees.value?.trees.find((t) => t.id === thing.id);
  const response = relations.response;
  // Stage 63: drawn from the tree's own ties. A board has no layout here: its cards in a row.
  const g = useMemo(() => (line && response ? treeGraph(response, line) : null), [line, response]);

  const shown = useMemo(() => {
    if (!line || !g) return null;
    const whole = layoutTree(g, { ...line, gens: undefined, folded: [], opened: [] });
    const gens = gensFor(
      (n) => layoutTree(g, { ...line, gens: n, folded: [], opened: [] }).nodes.size,
    );
    const L =
      whole.nodes.size <= 12 ? whole : layoutTree(g, { ...line, gens, folded: [], opened: [] });
    return { L, total: whole.nodes.size };
  }, [line, g]);

  if (!shown || !g) {
    return (
      <Card kind="tree" title={thing.title} url={urlOf(thing)} width={width}>
        <span className="embed-wait">
          {relations.state === "failed" ? "This tree is not on this device yet." : "Loading…"}
        </span>
      </Card>
    );
  }
  const { L, total } = shown;
  const b = bounds(L);
  const pad = 12;
  const cut = total > L.nodes.size;
  return (
    <Card
      kind="tree"
      title={thing.title}
      url={urlOf(thing)}
      width={width}
      foot={
        <>
          <span>
            {cut
              ? `${L.nodes.size} of ${total} people shown`
              : `${total} ${total === 1 ? "person" : "people"}`}
          </span>
          {cut && <span>Open the page for the whole tree</span>}
        </>
      }
    >
      <svg
        className="embed-svg embed-tree"
        viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`}
        style={{ maxHeight: 360 }}
        role="img"
        aria-label={`Tree ${thing.title}`}
      >
        {L.edges.map((e, i) => {
          if (e.type === "couple") {
            const A = L.nodes.get(e.from)!;
            const B = L.nodes.get(e.to)!;
            const [x1, y1] = L.at(Math.min(A.b, B.b), A.d + (L.down ? CARD_H : CARD_W) / 2);
            const [x2, y2] = L.at(Math.max(A.b, B.b), A.d + (L.down ? CARD_H : CARD_W) / 2);
            return <path key={i} d={`M${x1},${y1} L${x2},${y2}`} className="embed-edge" />;
          }
          const m = e.ad + (e.kd - e.ad) * 0.55;
          const [x0, y0] = L.at(e.ab, e.ad);
          const [c1x, c1y] = L.at(e.ab, m);
          const [c2x, c2y] = L.at(e.kb, m);
          const [x1, y1] = L.at(e.kb, e.kd);
          return (
            <path
              key={i}
              d={`M${x0},${y0} C${c1x},${c1y} ${c2x},${c2y} ${x1},${y1}`}
              className="embed-edge"
            />
          );
        })}
        {[...L.nodes.keys()].map((key) => {
          const r = L.rect(key);
          const name = title(g, key);
          return (
            <g key={key}>
              <rect x={r.x} y={r.y} width={CARD_W} height={CARD_H} rx={10} className="embed-card" />
              <text
                x={r.x + CARD_W / 2}
                y={r.y + CARD_H / 2 + 5}
                textAnchor="middle"
                className="embed-name"
              >
                {name.length > 20 ? `${name.slice(0, 19)}…` : name}
              </text>
            </g>
          );
        })}
      </svg>
    </Card>
  );
}
