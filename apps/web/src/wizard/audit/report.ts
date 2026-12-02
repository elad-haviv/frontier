/** The audit as a report the author can keep: Markdown for reading, CSV for a spreadsheet. Pure. */
import { LEVEL_TITLES, KIND_TITLES } from "./schema.ts";
import { SEVERITY_TITLES, type Finding } from "./types.ts";
import type { AuditMark } from "./schema.ts";

const csv = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export interface ReportInput {
  world: string;
  open: readonly Finding[];
  aside: readonly { finding: Finding; mark: AuditMark }[];
  rulesOff: readonly string[];
  /** Whether the surface was built, so the surface rules could say something. */
  surfaceChecked: boolean;
}

export function reportMarkdown(r: ReportInput): string {
  const out: string[] = [`# Audit of ${r.world}`, ""];
  out.push(
    r.open.length === 0
      ? "Nothing to report."
      : `${r.open.length} ${r.open.length === 1 ? "finding" : "findings"} to look at.`,
  );
  if (!r.surfaceChecked)
    out.push("", "The surface was not built, so the checks that need its maps did not run.");
  for (const f of r.open) {
    out.push(
      "",
      `## ${f.what}`,
      "",
      `- Level: ${LEVEL_TITLES[f.level]}`,
      `- Kind: ${KIND_TITLES[f.kind]}`,
      `- Severity: ${SEVERITY_TITLES[f.severity]}`,
      `- Where: ${f.where.label}`,
      `- Why: ${f.why}`,
    );
  }
  if (r.aside.length) {
    out.push("", "## Set aside by the author");
    for (const { finding, mark } of r.aside)
      out.push(
        "",
        `- ${mark.as === "intentional" ? "Intentional" : "Accepted"}: ${finding.what}${mark.note ? ` (${mark.note})` : ""}`,
      );
  }
  if (r.rulesOff.length)
    out.push("", "## Rules switched off", "", ...r.rulesOff.map((x) => `- ${x}`));
  return `${out.join("\n")}\n`;
}

export function reportCsv(r: ReportInput): string {
  const head = ["status", "level", "kind", "severity", "where", "what", "why", "note"];
  const rows: string[][] = [];
  for (const f of r.open)
    rows.push([
      "open",
      LEVEL_TITLES[f.level],
      KIND_TITLES[f.kind],
      SEVERITY_TITLES[f.severity],
      f.where.label,
      f.what,
      f.why,
      "",
    ]);
  for (const { finding: f, mark } of r.aside)
    rows.push([
      mark.as,
      LEVEL_TITLES[f.level],
      KIND_TITLES[f.kind],
      SEVERITY_TITLES[f.severity],
      f.where.label,
      f.what,
      f.why,
      mark.note,
    ]);
  return `${[head, ...rows].map((row) => row.map(csv).join(",")).join("\n")}\n`;
}
