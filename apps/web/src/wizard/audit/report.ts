/** The checks as a report the author can keep: Markdown for reading, CSV for a spreadsheet. Pure. */
import { LEVEL_TITLES, KIND_TITLES, keptWords } from "./schema.ts";
import { SEVERITY_ORDER, SEVERITY_TITLES, type Finding, type Severity } from "./types.ts";
import type { AuditMark } from "./schema.ts";
import { type CheckSummary, ruleById } from "./engine.ts";

const csv = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export interface ReportInput {
  world: string;
  open: readonly Finding[];
  aside: readonly { finding: Finding; mark: AuditMark }[];
  /** The titles of the checks switched off for this world (not their ids). */
  rulesOff: readonly string[];
  /** Whether the surface was built, so the surface rules could say something. */
  surfaceChecked: boolean;
  /** When the report was made. Absent: no date line. */
  date?: Date | undefined;
  seed?: number | undefined;
  /** What was looked at, level by level. */
  summary?: CheckSummary | undefined;
}

export const reportDate = (d: Date): string =>
  d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const SEV_LOWER: Record<Severity, string> = {
  problem: "cannot be true",
  warning: "probably not meant",
  note: "worth a look",
};

/** "3 things to look at: 2 cannot be true, 1 probably not meant." */
export function headline(open: readonly Finding[]): string {
  if (open.length === 0) return "Nothing to look at.";
  const parts = SEVERITY_ORDER.flatMap((s) => {
    const n = open.filter((f) => f.severity === s).length;
    return n ? [`${n} ${SEV_LOWER[s]}`] : [];
  });
  return `${plural(open.length, "thing")} to look at: ${parts.join(", ")}.`;
}

/** One line of the "What was checked" section: "Space 6 · Solar system 7 · Regions (nothing to check)". */
export function checkedLine(s: CheckSummary): string {
  return s.levels
    .filter((l) => l.ran > 0)
    .map((l) =>
      l.ran - l.nothing.length === 0 ? `${l.title} (nothing to check)` : `${l.title} ${l.passed}`,
    )
    .join(" · ");
}

export function reportMarkdown(r: ReportInput): string {
  const out: string[] = [`# Checks of ${r.world}`, ""];
  const total = r.summary ? r.summary.ran + r.summary.off : undefined;
  const meta = [
    r.date ? reportDate(r.date) : null,
    r.seed !== undefined ? `seed ${r.seed}` : null,
    r.summary && total !== undefined ? `${plural(total, "check")}, ${r.summary.ran} on` : null,
  ].filter((x): x is string => x !== null);
  if (meta.length) out.push(meta.join(" · "), "");
  out.push(headline(r.open));
  if (!r.surfaceChecked)
    out.push("", "The surface was not built, so the checks that need its maps did not run.");
  for (const sev of SEVERITY_ORDER) {
    const group = r.open.filter((f) => f.severity === sev);
    if (group.length === 0) continue;
    out.push("", `## ${SEVERITY_TITLES[sev]}`);
    for (const f of group)
      out.push(
        "",
        `### ${f.what}`,
        "",
        `- Level: ${LEVEL_TITLES[f.level]} · ${KIND_TITLES[f.kind]}`,
        `- Where: ${f.where.label}`,
        `- Why: ${f.why}`,
        ...(f.fix ? [`- The wizard can fix it: ${f.fix.label}.`] : []),
      );
  }
  if (r.aside.length) {
    out.push("", `## Kept as they are (${r.aside.length})`, "");
    for (const { finding, mark } of r.aside) {
      const where = mark.where || finding.where.label;
      out.push(
        `- ${finding.what} (${LEVEL_TITLES[finding.level]}${where ? ` › ${where}` : ""}) ${
          mark.note ? `Your reason: “${mark.note}”.` : keptWords(mark) + "."
        }`,
      );
    }
  }
  if (r.rulesOff.length)
    out.push("", "## Checks switched off for this world", "", ...r.rulesOff.map((x) => `- ${x}`));
  if (r.summary) out.push("", "## What was checked", "", checkedLine(r.summary));
  return `${out.join("\n")}\n`;
}

export function reportCsv(r: ReportInput): string {
  const date = r.date ? r.date.toISOString().slice(0, 10) : "";
  const head = [
    "status",
    "date",
    "level",
    "kind",
    "severity",
    "where",
    "what",
    "why",
    "fix",
    "rule",
    "note",
  ];
  const rows: string[][] = [];
  for (const f of r.open)
    rows.push([
      "open",
      date,
      LEVEL_TITLES[f.level],
      KIND_TITLES[f.kind],
      SEVERITY_TITLES[f.severity],
      f.where.label,
      f.what,
      f.why,
      f.fix?.label ?? "",
      ruleById(f.rule)?.title ?? f.rule,
      "",
    ]);
  for (const { finding: f, mark } of r.aside)
    rows.push([
      mark.as,
      date,
      LEVEL_TITLES[f.level],
      KIND_TITLES[f.kind],
      SEVERITY_TITLES[f.severity],
      mark.where || f.where.label,
      f.what,
      f.why,
      f.fix?.label ?? "",
      ruleById(f.rule)?.title ?? f.rule,
      mark.note,
    ]);
  return `${[head, ...rows].map((row) => row.map(csv).join(",")).join("\n")}\n`;
}
