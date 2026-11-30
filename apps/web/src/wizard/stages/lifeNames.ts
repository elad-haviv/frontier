/**
 * Common names for the species the Life stage makes: a plain two-word name like "Grey burrower" or
 * "Reef hunter", an adjective and the noun of the creature's form, so a list of species reads like a
 * field guide and the food web can say what eats what. Deterministic from the seed, the species' id
 * and its form alone (not its range, which changes with the grid), so a species keeps its name from
 * the preview to the full size; unique within a world.
 */
import { makeRng } from "../core/util.ts";
import { isUnfortunate } from "../features/names.ts";

/** What the name is made from: the species' id and its form ("tall grass"). */
export interface NameItem {
  id: string;
  form: string;
}

/** Colours and looks, for when a place word is taken or the world has few places. */
const LOOKS = [
  "Grey",
  "Russet",
  "Amber",
  "Pale",
  "Dun",
  "Ashen",
  "Red",
  "Green",
  "Silver",
  "Black",
  "White",
  "Golden",
  "Brown",
  "Blue",
  "Copper",
  "Ochre",
  "Slate",
  "Rust",
  "Striped",
  "Spotted",
  "Banded",
  "Long-tailed",
  "Broad",
  "Slender",
  "Shaggy",
  "Spiny",
  "Hooded",
  "Crested",
  "Smooth",
  "Horned",
  "Velvet",
  "Little",
  "Great",
  "Swift",
  "Lesser",
  "Common",
  "Dappled",
  "Pied",
  "Tawny",
  "Sable",
];

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The noun of a form and its modifier: "rainforest tree" is "tree" and "Rainforest". */
function splitForm(form: string): { noun: string; modifier: string | null } {
  const words = form.trim().split(/\s+/);
  const noun = words[words.length - 1] ?? form;
  return { noun, modifier: words.length > 1 ? cap(words.slice(0, -1).join(" ")) : null };
}

/**
 * A unique name for each item. The first choice depends only on the seed and the id, so a species
 * keeps its name unless another species (taken in the order of their ids) has it already.
 */
export function speciesNames(seed: number, items: readonly NameItem[]): Map<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  for (const item of [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const rng = makeRng(seed, "life", "name", item.id);
    const { noun, modifier } = splitForm(item.form);
    // The form's own modifier first when it has one ("Reef hunter"), then looks.
    const adjectives: string[] = [];
    if (modifier) adjectives.push(modifier);
    const looks = [...LOOKS];
    for (let k = looks.length - 1; k > 0; k--) {
      const j = rng.int(k + 1);
      [looks[k], looks[j]] = [looks[j]!, looks[k]!];
    }
    // Sometimes a look comes before the modifier, so two species of one kind do not both take it.
    if (modifier && rng.next() < 0.4) adjectives.unshift(looks.shift()!);
    adjectives.push(...looks);
    let name = "";
    for (const adj of adjectives) {
      const candidate = `${adj} ${noun}`;
      if (!taken.has(candidate.toLowerCase()) && !isUnfortunate(candidate)) {
        name = candidate;
        break;
      }
    }
    if (!name) name = `${cap(noun)} ${out.size + 1}`;
    taken.add(name.toLowerCase());
    out.set(item.id, name);
  }
  return out;
}
