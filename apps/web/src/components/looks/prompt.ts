import { type LookSheet, PROMPT_PARTS, type PromptPart } from "@frontier/schema";

/** The lines of a sheet that hold for a variant: those of every variant, then its own. */
export function linesFor(sheet: Pick<LookSheet, "lines">, variant: string | null) {
  return sheet.lines.filter((l) => l.variant === null || l.variant === variant);
}

/** A line as it reads: links as their names. */
export const plainLine = (text: string): string =>
  text
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]#]*)(#[^\]]*)?\]\]/g, (_m, target: string) => target.split("/").pop()!)
    .replace(/[*_`]/g, "");

const closed = (text: string) => {
  const t = text.trim().replace(/\s+/g, " ");
  return t === "" || /[.!?…]$/.test(t) ? t : `${t}.`;
};

/**
 * The Subject of a prompt: the sheet's lines word for word, under the entry's name. Improvised
 * lines the author has not accepted are left out.
 */
export function subjectOf(
  title: string,
  sheet: Pick<LookSheet, "lines">,
  variant: string | null,
): string {
  const lines = linesFor(sheet, variant)
    .filter((l) => l.source !== "improvised")
    .map((l) =>
      plainLine(l.text)
        .trim()
        .replace(/[.;,]+$/, ""),
    );
  if (lines.length === 0) return title;
  return `${title}${variant ? ` (${variant})` : ""}: ${lines.join("; ")}.`;
}

/** The parts joined in their order, as the text sent to a picture model. Empty parts are left out. */
export function assemble(parts: Record<PromptPart, string>, skip: PromptPart[] = []): string {
  return PROMPT_PARTS.filter((p) => !skip.includes(p) && parts[p].trim() !== "")
    .map((p) => (p === "avoid" ? `Avoid: ${closed(parts[p])}` : closed(parts[p])))
    .join(" ");
}
