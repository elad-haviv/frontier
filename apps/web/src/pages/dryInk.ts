import { isStub } from "@frontier/schema";
import { api } from "../api.ts";
import { type FreshInk, freshPassages } from "../editor/freshInk.ts";
import { isStill } from "../motion.ts";

const DRY_MS = 1100;
/** Where nothing may move, a rule in the margin stays this long instead. */
const STILL_MS = 2500;

/** Shows the passages just published, coloured for a moment, at the one edited last. */
export function dryInk(root: HTMLElement, ink: FreshInk): void {
  // The innermost blocks of words: a list row with a paragraph in it counts once.
  const blocks = [
    ...root.querySelectorAll<HTMLElement>("p, li, h1, h2, h3, h4, h5, h6, td, th, dd, dt"),
  ].filter((el) => !el.querySelector("p, li, td"));
  const { marked, land } = freshPassages(
    blocks.map((el) => el.textContent ?? ""),
    ink,
  );
  const at = land === null ? null : blocks[land]!;
  if (at) {
    const { top, bottom } = at.getBoundingClientRect();
    if (top < 80 || bottom > window.innerHeight - 80) at.scrollIntoView({ block: "center" });
  }
  const wet = marked.map((i) => blocks[i]!);
  for (const el of wet) el.classList.add("is-wet-ink");
  window.setTimeout(
    () => {
      for (const el of wet) el.classList.remove("is-wet-ink");
    },
    isStill() ? STILL_MS : DRY_MS,
  );
}

/** "2 left in People.", by the entry's top folder; null for an entry in none, or with no answer. */
export async function stubsLeft(path: string): Promise<string | null> {
  const folder = path.includes("/") ? path.split("/")[0]! : null;
  if (!folder) return null;
  try {
    const { notes } = await api.tree();
    const left = notes.filter(
      (n) => n.path.startsWith(`${folder}/`) && n.words !== undefined && isStub(n.words),
    ).length;
    const name = folder.replace(/^\d+\s+/, "");
    return left === 0 ? `None left in ${name}.` : `${left} left in ${name}.`;
  } catch {
    return null;
  }
}
