/**
 * The quick start: pick a kind of world, see eight seeds as small satellite pictures, pick one and
 * the world is built from it. The pictures are made by the real stages at a tiny size in an engine
 * of their own (a worker where there is one), one after another, so the page never waits for them.
 * The same gallery opens later from the seed's "Browse seeds…" button.
 */
import { useEffect, useRef, useState } from "react";
import { DialogFrame, useDialogs } from "../../../components/Dialogs.tsx";
import { NOISE_PRESETS, presetById } from "../../../wizard/index.ts";
import { type WizardEngine, createEngine } from "../../../wizard/engine/index.ts";
import { hasManualWork, importRefs, type SessionState, type WizardSession } from "../session.ts";
import {
  SEEDS_PER_PAGE,
  THUMB_N,
  THUMB_PX,
  seedsFor,
  thumbPixels,
  withSeedAndPreset,
} from "./quickStart.ts";
import { openImport, setTools, useTools } from "./toolsStore.ts";

type Thumbs = Record<number, Uint8ClampedArray>;

function Thumb({ pixels }: { pixels: Uint8ClampedArray | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !pixels) return;
    ctx.putImageData(
      new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, THUMB_PX, THUMB_PX),
      0,
      0,
    );
  }, [pixels]);
  return (
    <canvas
      ref={canvas}
      className="ww-thumb"
      width={THUMB_PX}
      height={THUMB_PX}
      aria-hidden="true"
    />
  );
}

/** The gallery itself: the preset choice, eight cards, More seeds. */
export function SeedGallery({
  session,
  state,
  onPicked,
}: {
  session: WizardSession;
  state: SessionState;
  /** Called after a card was chosen and the world is being built. */
  onPicked?: () => void;
}) {
  const dialogs = useDialogs();
  const [presetId, setPresetId] = useState(state.inputs.stages.crust.presetId);
  const [page, setPage] = useState(0);
  const [thumbs, setThumbs] = useState<Thumbs>({});
  const seeds = seedsFor(presetId, page);
  const base = useRef(state.inputs);
  base.current = state.inputs;

  // One engine for the whole gallery; its work is queued, so thumbnails come one after another.
  const engine = useRef<WizardEngine | null>(null);
  useEffect(
    () => () => {
      engine.current?.dispose();
      engine.current = null;
    },
    [],
  );

  useEffect(() => {
    let live = true;
    setThumbs({});
    void (async () => {
      engine.current ??= createEngine();
      const eng = engine.current;
      for (const seed of seeds) {
        if (!live) return;
        try {
          await eng.setInputs(withSeedAndPreset(base.current, seed, presetId));
          await eng.run({ scope: "all", n: THUMB_N });
          const frame = await eng.frame(THUMB_N);
          if (!live) return;
          const pixels = thumbPixels(frame, base.current.planet.seaLevelM);
          setThumbs((t) => ({ ...t, [seed]: pixels }));
        } catch {
          // A card that cannot be made stays empty; the others go on.
        }
        // Let the page breathe between cards.
        await new Promise((r) => setTimeout(r, 0));
      }
    })();
    return () => {
      live = false;
    };
    // `seeds` follows presetId and page.
  }, [presetId, page]);

  async function pick(seed: number) {
    const inputs = state.inputs;
    if (state.built && (hasManualWork(inputs) || importRefs(inputs).length > 0)) {
      const ok = await dialogs.confirm({
        title: "Start from this seed?",
        body: "Your manual edits, locked areas and imported pictures would be thrown away with the old world.",
        action: "Use this seed",
        danger: true,
      });
      if (!ok) return;
    }
    const next = withSeedAndPreset(inputs, seed, presetId);
    await session.edit("Quick start", (d) => {
      d.seed = next.seed;
      d.edits = next.edits;
      d.locks = next.locks;
      d.stages.crust = next.stages.crust;
      d.stages.height = next.stages.height;
    });
    onPicked?.();
    await session.runAll();
  }

  const preset = presetById(presetId);
  return (
    <div className="ww-gallery">
      <label className="ww-gallery-preset">
        <span>Kind of world</span>
        <select
          value={presetId}
          aria-label="Kind of world"
          onChange={(e) => {
            setPresetId(e.target.value);
            setPage(0);
          }}
        >
          {NOISE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className="ww-hint ww-gallery-blurb">{preset.blurb}</p>
      <ul className="ww-seeds" aria-label="Seeds to choose from">
        {seeds.map((seed) => (
          <li key={seed}>
            <button
              type="button"
              className="ww-seed-card"
              data-ready={thumbs[seed] ? "true" : "false"}
              aria-label={`Use seed ${seed}`}
              aria-current={state.built && seed === state.inputs.seed ? "true" : undefined}
              disabled={state.busy !== null}
              onClick={() => void pick(seed)}
            >
              <Thumb pixels={thumbs[seed]} />
              <span>{seed}</span>
              {state.built && seed === state.inputs.seed && (
                <span className="ww-seed-now">This world</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="ww-gallery-actions">
        <button
          type="button"
          className="ww-ghost"
          onClick={() => setPage((p) => p + 1)}
          title={`Eight more worlds of the kind ${preset.name}`}
        >
          More seeds
        </button>
        {page > 0 && (
          <button type="button" className="ww-ghost" onClick={() => setPage((p) => p - 1)}>
            Earlier seeds
          </button>
        )}
      </div>
    </div>
  );
}

/** On a new, empty world, over the map: the gallery and the two other ways in. */
export function QuickStart({ session, state }: { session: WizardSession; state: SessionState }) {
  return (
    <section className="ww-quick" data-nodrag aria-label="Quick start">
      <h2>Start a world</h2>
      <p className="ww-hint">
        Pick a kind of world and one of {SEEDS_PER_PAGE} seeds. Each picture is made by the same
        stages that will build it, only smaller.
      </p>
      <SeedGallery session={session} state={state} />
      <div className="ww-gallery-actions ww-quick-alt">
        <button
          type="button"
          className="ww-ghost"
          title="All sea, ready to paint land on. The other stages stay empty."
          onClick={() => {
            setTools({ quickDismissed: true });
            // A blank world is all sea: something to paint land on at once.
            void session.edit("Blank world", (d) => void (d.stages.crust.landFraction = 0));
            void session.runStage("crust");
          }}
        >
          Start from a blank world
        </button>
        {!state.body && (
          <button type="button" className="ww-ghost" onClick={() => openImport("landmask")}>
            Import a map instead
          </button>
        )}
      </div>
    </section>
  );
}

/** "Browse seeds…" from the seed's button: the same gallery in a dialog. */
export function SeedBrowser({ session, state }: { session: WizardSession; state: SessionState }) {
  const tools = useTools();
  if (!tools.browsing) return null;
  const close = () => setTools({ browsing: false });
  return (
    <DialogFrame
      title="Browse seeds"
      body="Pick a kind of world and a seed. Choosing one builds the world again from it."
      className="ww-browse"
      onCancel={close}
      onSubmit={close}
    >
      <SeedGallery session={session} state={state} onPicked={close} />
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={close}>
          Close
        </button>
      </p>
    </DialogFrame>
  );
}
