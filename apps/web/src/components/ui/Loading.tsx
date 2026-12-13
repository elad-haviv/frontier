import { useEffect, useState, type CSSProperties } from "react";
import "./Loading.css";

/**
 * What a first load shows while there is nothing to show yet (stage 72). Nothing for the first
 * 0.2 s, so quick loads never flash; then grey bars shaped like what is coming, with a soft light
 * sweeping across them. Pages also say "still loading" after 4 s and offer Try again after 15 s.
 * A reload keeps the old content under <Progress> instead.
 */
export type LoadingKind = "list" | "doc" | "form" | "panel" | "tree" | "tiles" | "screen";

/** Kinds that fill a page and so say something when the wait gets long. */
const PAGE_KINDS: LoadingKind[] = ["list", "doc", "screen"];

export function Loading({
  kind = "panel",
  label = "Loading",
  caption,
  rows,
  onRetry,
  delay = 200,
  className,
}: {
  kind?: LoadingKind;
  /** Read out by screen readers. */
  label?: string;
  /** For kind "screen": the words under the mark, such as "Opening the map…". */
  caption?: string;
  /** How many rows, lines or fields. */
  rows?: number;
  /** Tries the load again; without it Try again reloads the page. */
  onRetry?: () => void;
  delay?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(delay <= 0);
  const [slow, setSlow] = useState<0 | 1 | 2>(0);
  const page = PAGE_KINDS.includes(kind);
  useEffect(() => {
    const timers = [window.setTimeout(() => setShown(true), delay)];
    if (page) {
      timers.push(window.setTimeout(() => setSlow(1), 4000));
      timers.push(window.setTimeout(() => setSlow(2), 15000));
    }
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [delay, page]);

  const cls = `ui-loading ui-loading-${kind}${shown ? " shown" : ""}${className ? ` ${className}` : ""}`;
  return (
    <div className={cls} role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {shown && (
        <>
          {kind === "screen" ? (
            <div className="ui-loading-mark" aria-hidden="true">
              <span className="ui-loading-word">Frontier</span>
              <span className="ui-loading-line" />
              {caption && <span className="ui-loading-caption">{caption}</span>}
            </div>
          ) : (
            <div className="ui-loading-shapes" aria-hidden="true">
              <Shapes kind={kind} rows={rows} />
            </div>
          )}
          {slow > 0 && (
            <p className="ui-loading-slow">
              {slow === 1 ? (
                "Still loading. The connection seems slow."
              ) : (
                <>
                  This is taking longer than usual.{" "}
                  <button
                    type="button"
                    className="link"
                    onClick={() => (onRetry ? onRetry() : window.location.reload())}
                  >
                    Try again
                  </button>
                </>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}

// Widths vary so the bars read as text, not as a grid.
const LINE = [100, 96, 88, 92, 70, 94, 98, 60];
const ROW = [
  [62, 30],
  [48, 24],
  [70, 34],
  [55, 28],
  [40, 22],
  [66, 30],
];

function Bar({
  w,
  style,
  className,
}: {
  w: number | string;
  style?: CSSProperties;
  className?: string | undefined;
}) {
  return (
    <span
      className={`ui-sk${className ? ` ${className}` : ""}`}
      style={{ width: typeof w === "number" ? `${w}%` : w, ...style }}
    />
  );
}

function Shapes({ kind, rows }: { kind: LoadingKind; rows?: number | undefined }) {
  if (kind === "list") {
    const n = rows ?? 6;
    return (
      <>
        {Array.from({ length: n }, (_, i) => {
          const [a, b] = ROW[i % ROW.length]!;
          return (
            <div className="ui-sk-row" key={i}>
              <Bar w="3.5rem" className="ui-sk-chip" />
              <span className="ui-sk-lines">
                <Bar w={a!} />
                <Bar w={b!} className="faint" />
              </span>
              <Bar w="4.5rem" className="ui-sk-meta" />
            </div>
          );
        })}
      </>
    );
  }
  if (kind === "doc") {
    const n = rows ?? 8;
    return (
      <>
        <Bar w={55} className="ui-sk-title" />
        <span className="ui-sk-chips">
          <Bar w="4.5rem" className="ui-sk-chip" />
          <Bar w="6rem" className="ui-sk-chip" />
          <Bar w="4rem" className="ui-sk-chip" />
        </span>
        <span className="ui-sk-text">
          {Array.from({ length: n }, (_, i) => (
            <Bar w={LINE[i % LINE.length]!} key={i} className={i === 4 ? "para-end" : undefined} />
          ))}
        </span>
      </>
    );
  }
  if (kind === "form") {
    const n = rows ?? 3;
    return (
      <>
        {Array.from({ length: n }, (_, i) => (
          <span className="ui-sk-field" key={i}>
            <Bar w={`${6 + ((i * 3) % 7)}rem`} className="ui-sk-label" />
            <Bar w={100} className="ui-sk-input" />
          </span>
        ))}
      </>
    );
  }
  if (kind === "tree") {
    const n = rows ?? 8;
    return (
      <>
        {Array.from({ length: n }, (_, i) => (
          <Bar
            key={i}
            w={[70, 55, 60, 48, 66, 52, 58, 44][i % 8]!}
            className={i % 3 === 0 ? "ui-sk-node" : "ui-sk-node child"}
          />
        ))}
      </>
    );
  }
  if (kind === "tiles") {
    const n = rows ?? 8;
    return (
      <span className="ui-sk-tiles">
        {Array.from({ length: n }, (_, i) => (
          <Bar w="auto" key={i} className="ui-sk-tile" />
        ))}
      </span>
    );
  }
  const n = rows ?? 3;
  return (
    <span className="ui-sk-text">
      {Array.from({ length: n }, (_, i) => (
        <Bar w={[90, 75, 55, 82, 64][i % 5]!} key={i} />
      ))}
    </span>
  );
}
