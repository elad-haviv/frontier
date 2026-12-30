/**
 * Adds a piece of text at the end of a heading's section, or at the end of the entry when no
 * heading is given. Null when the entry has no such heading.
 */
export function addUnder(text: string, add: string, heading?: string): string | null {
  const piece = add.replace(/\s+$/, "");
  if (!heading) return `${text.replace(/\s+$/, "")}\n\n${piece}\n`;
  const nameOf = (line: string) =>
    line
      .replace(/^#+\s*/, "")
      .trim()
      .toLowerCase();
  const lines = text.split("\n");
  const at = lines.findIndex((l) => /^#{1,6}\s/.test(l) && nameOf(l) === nameOf(heading));
  if (at < 0) return null;
  const level = /^(#+)/.exec(lines[at]!)![1]!.length;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) {
    const m = /^(#+)\s/.exec(lines[i]!);
    if (m && m[1]!.length <= level) {
      end = i;
      break;
    }
  }
  while (end > at + 1 && lines[end - 1]!.trim() === "") end--;
  lines.splice(end, 0, "", piece);
  return lines.join("\n");
}
