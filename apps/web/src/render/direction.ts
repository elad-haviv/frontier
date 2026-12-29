/** The parts of the HTML tree this reads and sets. */
interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

const BLOCKS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "blockquote",
  "table",
]);

const textOf = (node: Node): string =>
  node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join("");

/** The way a text goes, by its first letter; null when it has none, as with a number alone. */
export function directionOf(text: string): "rtl" | "ltr" | null {
  const first = /\p{L}/u.exec(text)?.[0];
  if (!first) return null;
  return /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u.test(
    first,
  )
    ? "rtl"
    : "ltr";
}

/**
 * A rehype plugin: gives each block the direction of its own words, so a Hebrew list has its
 * bullets on the right. `dir="auto"` would not do for a list whose items hold paragraphs, as it
 * skips the parts that have a direction of their own. Code always goes left to right.
 */
export function direction() {
  const walk = (node: Node) => {
    if (node.tagName === "pre") {
      node.properties = { ...node.properties, dir: "ltr" };
      return;
    }
    if (node.tagName && BLOCKS.has(node.tagName)) {
      const dir = directionOf(textOf(node));
      if (dir) node.properties = { ...node.properties, dir };
    }
    node.children?.forEach(walk);
  };
  return walk;
}
