import { useEffect, useRef, useState } from "react";
import { duration } from "../../duration.ts";
import { lineOf, paced, STEPS, type Work, wordsOf } from "./aiWork.ts";
import "./AiWork.css";

/**
 * The AI at work (stage 85): which of four steps it is on, a line that says what it is doing now,
 * the entries it reads or what it has found, how long it has been, and Stop.
 */
export function AiWork({ work, onStop }: { work: Work; onStop: () => void }) {
  const latest = useRef(work);
  latest.current = work;
  const [now, setNow] = useState(() => Date.now());
  const [shown, setShown] = useState(() => ({ line: lineOf(work, now), at: now }));
  useEffect(() => {
    const tick = setInterval(() => {
      const at = Date.now();
      setNow(at);
      setShown((s) => paced(s, lineOf(latest.current, at), at));
    }, 250);
    return () => clearInterval(tick);
  }, []);

  const { line } = shown;
  const steps = STEPS[work.kind];
  const step = steps[line.step]!;
  const finds = work.kind === "missing" && line.step >= 2;
  const n = work.entries?.length ?? 0;
  return (
    <div className="aiw" aria-busy="true">
      <div
        className="aiw-steps"
        role="progressbar"
        aria-label={step}
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={line.step + 1}
      >
        {steps.map((name, i) => (
          <i key={name} className={i < line.step ? "is-done" : i === line.step ? "is-on" : ""} />
        ))}
      </div>
      {/* Only the steps are read out: every line would talk without a stop. */}
      <span className="sr-only" role="status">
        {step}
      </span>
      <p className="aiw-line">
        <span key={wordsOf(line)}>
          {line.parts.map((p, i) => (typeof p === "string" ? p : <b key={i}>{p.name}</b>))}
        </span>
      </p>
      {!finds && n > 0 && (
        <>
          <p className="aiw-label">
            {n === 1 ? "1 entry, given to the AI" : `${n} entries, given to the AI together`}
          </p>
          <ul className="aiw-chips">
            {work.entries!.map((title, i) => (
              <li
                key={`${i}:${title}`}
                className={
                  line.about.includes(title) ? "is-now" : work.seen.includes(title) ? "is-seen" : ""
                }
              >
                {title}
              </li>
            ))}
          </ul>
        </>
      )}
      {finds && (
        <>
          <p className="aiw-label">
            {work.found.length > 0 ? "Found so far" : "No missing entries found"}
          </p>
          <ul className="aiw-found">
            {work.found.map((f) => (
              <li key={f.name} className={f.exists ? "is-out" : ""}>
                {f.exists ? <s>{f.name}</s> : <b>{f.name}</b>}
                <small>{f.exists ? "exists already" : "new"}</small>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="aiw-foot">
        <span>
          Step {line.step + 1} of {steps.length} · {duration(now - work.started)}
        </span>
        <button type="button" className="quiet fh-btn" onClick={onStop}>
          Stop
        </button>
      </div>
    </div>
  );
}
