/** Small pieces the star and planet panels share. */
import { type ReactNode, useEffect, useId, useState } from "react";
import type { SystemInputs } from "../../../wizard/system/index.ts";
import type { WorldInputs } from "../../../wizard/index.ts";

/** One undoable change to the system (see `editSystem`). `key` merges a run of changes into one undo step. */
export type Change = (
  label: string,
  fn: (system: SystemInputs, draft: WorldInputs) => void,
  key?: string,
) => void;

/** A number typed in, committed when the field is left or Enter is pressed; out-of-range values are clamped. */
export function NumberField({
  label,
  value,
  min,
  max,
  step,
  unit,
  onCommit,
  digits = 3,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onCommit: (v: number) => void;
  digits?: number;
}) {
  const id = useId();
  const show = (v: number) => String(Number(v.toPrecision(digits)));
  const [text, setText] = useState(show(value));
  useEffect(() => setText(show(value)), [value]);
  const commit = () => {
    const v = Number(text);
    if (!Number.isFinite(v)) return setText(show(value));
    const c = Math.min(max, Math.max(min, v));
    setText(show(c));
    if (c !== value) onCommit(c);
  };
  return (
    <div className="ws-num">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={text}
        min={min}
        max={max}
        {...(step !== undefined ? { step } : { step: "any" })}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
      {unit && <span className="ws-unit">{unit}</span>}
    </div>
  );
}

/** A colour picker with a way back to the automatic colour. */
export function ColorField({
  label,
  value,
  automatic,
  onChange,
}: {
  label: string;
  /** The colour shown now. */
  value: string;
  /** True while the colour is the automatic one (nothing chosen). */
  automatic: boolean;
  /** A new colour, or null to go back to the automatic one. */
  onChange: (v: string | null) => void;
}) {
  const id = useId();
  return (
    <div className="ws-color">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <button
        type="button"
        className="ww-ghost"
        disabled={automatic}
        onClick={() => onChange(null)}
      >
        Automatic
      </button>
    </div>
  );
}

/** A label and its value in a list of facts. */
export function Fact({ k, children, title }: { k: string; children: ReactNode; title?: string }) {
  return (
    <div className="ws-fact" {...(title ? { title } : {})}>
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export const f2 = (v: number): string =>
  v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 0.01 ? v.toFixed(2) : v.toPrecision(2);
