/**
 * Editing a noise stack as plain data: add, remove, reorder and change layers, each giving a new
 * array (the inputs are immutable). The editor in the Crust stage's Advanced section uses these.
 */
import { type LayerMask, type NoiseLayer, type NoiseStack, layer } from "../../wizard/index.ts";

let counter = 0;
/** An id that is unique inside one stack, for the editor's keys. */
export const newLayerId = (): string => `layer-${Date.now().toString(36)}-${counter++}`;

/** A stack from a preset, with an id given to each layer (presets leave them empty). */
export function withIds(stack: readonly NoiseLayer[]): NoiseStack {
  return stack.map((l) => (l.id ? { ...l } : { ...l, id: newLayerId() }));
}

export function addLayer(stack: readonly NoiseLayer[]): NoiseStack {
  return [
    ...stack,
    layer({ kind: "perlin", id: newLayerId(), scale: 2, strength: 0.5, blend: "add" }),
  ];
}

export function removeLayer(stack: readonly NoiseLayer[], index: number): NoiseStack {
  return stack.filter((_, i) => i !== index);
}

/** Moves a layer by `by` places (negative is up); a move off either end changes nothing. */
export function moveLayer(stack: readonly NoiseLayer[], index: number, by: number): NoiseStack {
  const to = index + by;
  if (to < 0 || to >= stack.length || by === 0) return [...stack];
  const out = [...stack];
  const [item] = out.splice(index, 1);
  out.splice(to, 0, item!);
  return out;
}

export function changeLayer(
  stack: readonly NoiseLayer[],
  index: number,
  patch: Partial<NoiseLayer>,
): NoiseStack {
  return stack.map((l, i) => (i === index ? { ...l, ...patch } : l));
}

export const MASK_CHOICES = [
  "none",
  "lat",
  "poles",
  "equator",
  "north",
  "south",
  "east",
  "west",
  "blob",
] as const;
export type MaskChoice = (typeof MASK_CHOICES)[number];

export const MASK_LABELS: Record<MaskChoice, string> = {
  none: "No mask",
  lat: "A band of latitudes",
  poles: "The poles",
  equator: "The equator",
  north: "The north",
  south: "The south",
  east: "The east",
  west: "The west",
  blob: "A random patch",
};

export const maskChoiceOf = (m: LayerMask | null): MaskChoice =>
  m === null ? "none" : m.kind === "lat" ? "lat" : m.name;

export function maskFor(choice: MaskChoice, old: LayerMask | null): LayerMask | null {
  if (choice === "none") return null;
  const invert = old?.invert ?? false;
  if (choice === "lat") return { kind: "lat", fromDeg: -30, toDeg: 30, featherDeg: 10, invert };
  return { kind: "named", name: choice, invert };
}
