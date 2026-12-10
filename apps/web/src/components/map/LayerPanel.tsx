import {
  extentProblem,
  type MapFeature,
  type MapFile,
  type MapPaint,
  wholeExtent,
} from "@frontier/schema";
import { type Dispatch, type ReactNode, type SetStateAction, useEffect, useState } from "react";
import {
  Blend,
  CircleDot,
  FileUp,
  Flame,
  ImagePlus,
  PaintBucket,
  Paintbrush,
  Waves,
  X,
} from "lucide-react";
import type { Names } from "../../map/useMapFile.ts";
import { HeatFields } from "./HeatFields.tsx";
import { HeatNew } from "./HeatNew.tsx";
import { NEW_PAINT, noiseDefaults, PATTERN_FAMILIES } from "../../map/paint.ts";
import { LookFields, PaintFields } from "./PaintFields.tsx";
import { newItemId } from "../../map/viewUrl.ts";
import { MapImagePicker } from "../images/MapImagePicker.tsx";
import { useRefresh } from "../Shell.tsx";
import { useDialogs } from "../Dialogs.tsx";
import { HoldMenu } from "../ui/HoldMenu.tsx";
import { IconButton } from "../ui/IconButton.tsx";
import { MenuHeading, MenuItem, MenuSeparator } from "../ui/Menu.tsx";
import { type GroupTreeProps, LayerTree } from "./LayerTree.tsx";

const EXTENT_LABELS = {
  sphere: ["West", "South", "East", "North"],
  flat: ["Left", "Top", "Right", "Bottom"],
} as const;

/** Where an image sits in the map's space: four numbers, taken when they make an extent. */
function ExtentForm({
  map,
  image,
  onChange,
}: {
  map: MapFile;
  image: MapFile["images"][number];
  onChange: (extent: MapFile["images"][number]["extent"]) => void;
}) {
  const [text, setText] = useState(() => image.extent.map(String));
  const [problem, setProblem] = useState<string | null>(null);
  // Undo, or a change from another device, shows in the boxes; typing in them does not reset them.
  const stored = image.extent.join(",");
  useEffect(() => {
    setText((now) => (now.map(Number).join(",") === stored ? now : stored.split(",")));
    setProblem(null);
  }, [stored]);

  function edit(at: number, value: string) {
    const next = text.map((t, i) => (i === at ? value : t));
    setText(next);
    const numbers = next.map((t) => (t.trim() === "" ? Number.NaN : Number(t)));
    const wrong = extentProblem(map.space, numbers);
    setProblem(wrong);
    if (!wrong && numbers.join(",") !== stored) {
      onChange(numbers as MapFile["images"][number]["extent"]);
    }
  }

  const whole = wholeExtent(map.space);
  return (
    <div className="extent-form" role="group" aria-label={`Where ${image.name} sits`}>
      {EXTENT_LABELS[map.space.kind === "sphere" ? "sphere" : "flat"].map((label, i) => (
        <label key={label}>
          <span>{label}</span>
          <input type="text" value={text[i] ?? ""} onChange={(e) => edit(i, e.target.value)} />
        </label>
      ))}
      <button
        type="button"
        className="quiet"
        disabled={stored === whole.join(",")}
        onClick={() => onChange(whole)}
      >
        {map.space.kind === "sphere" ? "The whole globe" : "The whole map"}
      </button>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Images and layers: what is shown, and while editing, what there is. */
export function LayerPanel({
  map,
  hidden,
  shownImages,
  editing,
  activeLayer,
  onHidden,
  onShownImages,
  onActive,
  onChange,
  timeLine,
  setup,
  legend,
  selected,
  onSelect,
  titleOf,
  placing,
  onPlace,
  onAddShapes,
  names,
  onPaintHeat,
  onClimate,
  ...groupProps
}: {
  /** The entries the map's features stand for, by id: their titles and types (heat maps). */
  names?: Names;
  /** Starts painting a heat map's values on the map (stage 57). */
  onPaintHeat?: (id: string) => void;
  /** Opens Suggest biomes on its temperature or rain, to keep it as a heat map (stage 57). */
  onClimate?: (view: "temp" | "rain") => void;
  /** The feature selected on the map, shown picked in the layers. */
  selected: string | null;
  /** Selects a feature from the layers, and centres the map on it. */
  onSelect: (id: string) => void;
  titleOf: (feature: MapFeature) => string;
  /** The legend of the styles drawn now, at the top. */
  legend?: ReactNode;
  /** The map's own settings while editing: what it lies under, and whether it is schematic. */
  setup?: ReactNode;
  /** How the features stand to the chosen chronicle, while the map is seen in time. */
  timeLine?: string | null;
  map: MapFile;
  hidden: Set<string>;
  shownImages: Set<string>;
  editing: boolean;
  activeLayer: string;
  /** Changes which layers and features are hidden, and which images are shown. */
  onHidden: Dispatch<SetStateAction<Set<string>>>;
  onShownImages: Dispatch<SetStateAction<Set<string>>>;
  onActive: (id: string) => void;
  onChange: (next: MapFile) => void;
  /** The image whose frame is on the map (stage 48), and showing one. */
  placing: string | null;
  onPlace: (id: string | null) => void;
  /** Opens an SVG file of shapes to place (stage 52); left out where a map cannot have them. */
  onAddShapes?: () => void;
} & GroupTreeProps) {
  const dialogs = useDialogs();
  const refresh = useRefresh();
  const [picking, setPicking] = useState(false);
  /** The image whose exact place is open under the layers. */
  const [exact, setExact] = useState<string | null>(null);
  /** The image or paint whose look is open under the layers (stage 56). */
  const [look, setLook] = useState<string | null>(null);
  /** The New heat map sheet is open (stage 57). */
  const [newHeat, setNewHeat] = useState(false);
  /**
   * Adds paint over the whole map, in the current layer, and opens its look (stage 56): a warm
   * wash, or the kind chosen from the Paint button's list.
   */
  const onAddPaint = (kind: MapPaint = NEW_PAINT, base = "Paint") => {
    const layer = map.layers.some((l) => l.id === activeLayer) ? activeLayer : map.layers[0]!.id;
    const names = new Set(map.images.map((i) => i.name));
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    const paint = {
      id: newItemId(),
      name,
      path: "",
      extent: wholeExtent(map.space),
      visible: true,
      layer,
      paint: kind,
      blend: "multiply" as const,
    };
    onChange({ ...map, images: [...map.images, paint] });
    onShownImages((shown) => new Set(shown).add(paint.id));
    setExact(null);
    setLook(paint.id);
  };
  /** Adds the vault's image at this path to the map, in the current layer, and shows it. */
  const onAddImage = (path: string) => {
    const layer = map.layers.some((l) => l.id === activeLayer) ? activeLayer : map.layers[0]!.id;
    const image = {
      id: newItemId(),
      name: path
        .split("/")
        .pop()!
        .replace(/\.[^.]+$/, ""),
      path,
      extent: wholeExtent(map.space),
      visible: true,
      layer,
    };
    onChange({ ...map, images: [...map.images, image] });
    onShownImages((shown) => new Set(shown).add(image.id));
  };
  const onKeepAsOpening = () =>
    onChange({
      ...map,
      layers: map.layers.map((l) => ({ ...l, visible: !hidden.has(l.id) })),
      images: map.images.map((i) => ({ ...i, visible: shownImages.has(i.id) })),
    });
  const setImage = (id: string, change: Partial<MapFile["images"][number]>) =>
    onChange({ ...map, images: map.images.map((i) => (i.id === id ? { ...i, ...change } : i)) });

  async function removeImage(id: string) {
    const image = map.images.find((i) => i.id === id);
    if (!image) return;
    const ok = await dialogs.confirm(
      image.paint || image.heat
        ? {
            title: `Delete "${image.name}"?`,
            body: image.heat
              ? "The heat map is taken off this map. Its numbers stay in the library."
              : "The paint is taken off this map.",
            action: "Delete",
            danger: true,
          }
        : {
            title: `Take "${image.name}" off the map?`,
            body: "The image stays in the library; only this map stops showing it.",
            action: "Take it off",
            danger: true,
          },
    );
    if (!ok) return;
    if (placing === id) onPlace(null);
    if (exact === id) setExact(null);
    if (look === id) setLook(null);
    onChange({ ...map, images: map.images.filter((i) => i.id !== id) });
  }
  const exactImage = editing ? map.images.find((i) => i.id === exact) : undefined;
  const lookImage = editing ? map.images.find((i) => i.id === look) : undefined;
  return (
    <aside className="layer-panel" aria-label="Images and layers">
      {timeLine && <p className="time-line">{timeLine}</p>}
      {legend}
      {setup}
      <LayerTree
        map={map}
        editing={editing}
        hidden={hidden}
        onHidden={onHidden}
        activeLayer={activeLayer}
        onActive={onActive}
        onChange={onChange}
        selected={selected}
        onSelect={onSelect}
        titleOf={titleOf}
        shownImages={shownImages}
        onShownImages={onShownImages}
        placing={placing}
        onPlace={onPlace}
        onExact={(id) => {
          setLook(null);
          setExact(id);
        }}
        onLook={(id) => {
          setExact(null);
          setLook(id);
        }}
        onRemoveImage={(id) => void removeImage(id)}
        onFitImage={(id) => setImage(id, { extent: wholeExtent(map.space), rotate: undefined })}
        {...groupProps}
      />
      {exactImage && (
        <div className="exact-place">
          <div className="lt-head">
            <h3>Where {exactImage.name} lies</h3>
            <IconButton
              label="Close"
              icon={X}
              size="sm"
              className="plain"
              onClick={() => setExact(null)}
            />
          </div>
          <ExtentForm
            map={map}
            image={exactImage}
            onChange={(extent) => setImage(exactImage.id, { extent })}
          />
          <TurnFields image={exactImage} onChange={(change) => setImage(exactImage.id, change)} />
        </div>
      )}
      {lookImage && (
        <div className="exact-place look-place">
          <div className="lt-head">
            <h3>
              {lookImage.paint
                ? `Paint: ${lookImage.name}`
                : lookImage.heat
                  ? `Heat map: ${lookImage.name}`
                  : `Look of ${lookImage.name}`}
            </h3>
            <IconButton
              label="Close"
              icon={X}
              size="sm"
              className="plain"
              onClick={() => setLook(null)}
            />
          </div>
          {lookImage.heat && (
            <HeatFields
              map={map}
              image={lookImage}
              names={names ?? {}}
              onChange={(next) =>
                onChange({ ...map, images: map.images.map((i) => (i.id === next.id ? next : i)) })
              }
              onPaint={() => onPaintHeat?.(lookImage.id)}
              {...(onClimate ? { onClimate } : {})}
            />
          )}
          {lookImage.paint && (
            <PaintFields
              paint={lookImage.paint}
              onChange={(paint) => setImage(lookImage.id, { paint })}
            />
          )}
          <LookFields
            map={map}
            image={lookImage}
            hidden={hidden}
            titleOf={titleOf}
            onChange={(change) => setImage(lookImage.id, change)}
          />
        </div>
      )}
      {newHeat && (
        <HeatNew
          map={map}
          names={names ?? {}}
          layer={map.layers.some((l) => l.id === activeLayer) ? activeLayer : map.layers[0]!.id}
          onCancel={() => setNewHeat(false)}
          onMade={(image) => {
            setNewHeat(false);
            refresh();
            onChange({ ...map, images: [...map.images, image] });
            onShownImages((shown) => new Set(shown).add(image.id));
            setExact(null);
            setLook(image.id);
          }}
          {...(onClimate
            ? {
                onClimate: (view: "temp" | "rain") => {
                  setNewHeat(false);
                  onClimate(view);
                },
              }
            : {})}
        />
      )}
      {picking && (
        <MapImagePicker
          onClose={() => setPicking(false)}
          onPick={(path) => {
            setPicking(false);
            // An image added in the dialog is a new unpublished upload.
            refresh();
            onAddImage(path);
          }}
        />
      )}
      {editing && (
        <p className="change-actions">
          <button type="button" className="quiet" onClick={onKeepAsOpening}>
            Open the map like this
          </button>
        </p>
      )}
      {editing && (
        <div className="layer-adds" role="toolbar" aria-label="Add to the map">
          <IconButton
            label="Add an image…"
            icon={ImagePlus}
            size="sm"
            tipSide="top"
            onClick={() => setPicking(true)}
          />
          <HoldMenu
            side="top"
            align="center"
            onPress={() => onAddPaint()}
            items={<PaintKinds onPick={onAddPaint} />}
          >
            <IconButton
              label="Add paint…"
              icon={Paintbrush}
              size="sm"
              tipSide="top"
              note="Hold for a gradient or noise"
            />
          </HoldMenu>
          {map.space.kind !== "stars" && map.space.kind !== "system" && (
            <IconButton
              label="Add a heat map…"
              icon={Flame}
              size="sm"
              tipSide="top"
              onClick={() => setNewHeat(true)}
            />
          )}
          {onAddShapes && (
            <IconButton
              label="Add shapes from an SVG file…"
              icon={FileUp}
              size="sm"
              tipSide="top"
              onClick={onAddShapes}
            />
          )}
        </div>
      )}
    </aside>
  );
}

/** An image's turn and how solid it is, as numbers (stage 48). */
export function TurnFields({
  image,
  onChange,
}: {
  image: MapFile["images"][number];
  onChange: (change: { rotate?: number | undefined; opacity?: number | undefined }) => void;
}) {
  const turn = Math.round((image.rotate ?? 0) * 10) / 10;
  const solid = Math.round((image.opacity ?? 1) * 100);
  return (
    <div className="turn-fields">
      <label>
        <span>Turned</span>
        <input
          type="number"
          step="1"
          min="-360"
          max="360"
          aria-label="Turned, in degrees"
          value={turn}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n) && Math.abs(n) <= 360) onChange({ rotate: n || undefined });
          }}
        />
        <span aria-hidden="true">°</span>
      </label>
      <label>
        <span>Opacity</span>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          aria-label="Opacity"
          value={solid}
          onChange={(e) => {
            const n = Number(e.target.value) / 100;
            onChange({ opacity: n >= 1 ? undefined : n });
          }}
        />
      </label>
    </div>
  );
}

/** The kinds of paint, in the Paint button's list: a colour, two gradients, and each noise. */
function PaintKinds({ onPick }: { onPick: (paint: MapPaint, name: string) => void }) {
  const from = NEW_PAINT.kind === "colour" ? NEW_PAINT.colour : "#c9a26b";
  const stops = [
    { at: 0, colour: from },
    { at: 1, colour: "#ffffff" },
  ];
  const seed = () => Math.floor(Math.random() * 1_000_000);
  return (
    <>
      <MenuHeading>Add paint</MenuHeading>
      <MenuItem icon={PaintBucket} onSelect={() => onPick(NEW_PAINT, "Colour")}>
        Solid colour
      </MenuItem>
      <MenuItem
        icon={Blend}
        onSelect={() => onPick({ kind: "gradient", shape: "linear", angle: 0, stops }, "Gradient")}
      >
        Linear gradient
      </MenuItem>
      <MenuItem
        icon={CircleDot}
        onSelect={() => onPick({ kind: "gradient", shape: "radial", stops }, "Gradient")}
      >
        Radial gradient
      </MenuItem>
      <MenuSeparator />
      <MenuHeading>Noise</MenuHeading>
      {PATTERN_FAMILIES.flatMap(({ patterns }) => patterns).map(([pattern, words]) => (
        <MenuItem
          key={pattern}
          icon={Waves}
          onSelect={() =>
            onPick({ ...noiseDefaults(pattern, seed()), colours: ["#ffffff", from] }, words)
          }
        >
          {words}
        </MenuItem>
      ))}
    </>
  );
}
