/**
 * The small controls every stage uses. A parameter is a slider with its value written beside it
 * and a dice button that picks a sensible random value; a parameter is never required, since every
 * one has a default.
 */
import { Dices } from "lucide-react";
import { type ReactNode, useId } from "react";
import { Icon } from "../../components/ui/Icon.tsx";
import "./fields.css";

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** "log" spreads the slider over orders of magnitude (river threshold, day length). */
  scale?: "linear" | "log";
  format?: (v: number) => string;
  onChange: (v: number) => void;
  /** A value to pick for the dice, in the range that makes a sensible world. Omit for no dice. */
  random?: () => number;
  hint?: ReactNode;
  disabled?: boolean;
  /** The pointer or key was let go after changing the value (for a quick stage that follows the slider). */
  onCommit?: () => void;
}

const STEPS = 1000;

export function Slider({
  label,
  value,
  min,
  max,
  step,
  scale = "linear",
  format = (v) => String(v),
  onChange,
  random,
  hint,
  disabled,
  onCommit,
}: SliderProps) {
  const id = useId();
  const log = scale === "log";
  const toPos = (v: number) =>
    log ? (Math.log(Math.max(v, min) / min) / Math.log(max / min)) * STEPS : v;
  const fromPos = (p: number) => {
    const raw = log ? min * Math.pow(max / min, p / STEPS) : p;
    if (log) return Number(raw.toPrecision(3));
    const s = step ?? 0.01;
    return Math.round(raw / s) * s;
  };
  return (
    <div className="ww-field">
      <div className="ww-field-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{format(value)}</output>
        {random && (
          <button
            type="button"
            className="ww-dice"
            aria-label={`Random ${label.toLowerCase()}`}
            title="Pick a random value"
            disabled={disabled}
            onClick={() => onChange(random())}
          >
            <Icon icon={Dices} size="md" />
            <span className="ww-dice-word">Random</span>
          </button>
        )}
      </div>
      <input
        id={id}
        type="range"
        min={log ? 0 : min}
        max={log ? STEPS : max}
        step={log ? 1 : (step ?? 0.01)}
        value={toPos(value)}
        disabled={disabled}
        aria-valuetext={format(value)}
        onChange={(e) => onChange(fromPos(Number(e.target.value)))}
        onPointerUp={onCommit}
        onKeyUp={
          onCommit
            ? (e) =>
                e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End"
                  ? onCommit()
                  : undefined
            : undefined
        }
      />
      {hint && <p className="ww-hint">{hint}</p>}
    </div>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  twoRows,
}: {
  label: string;
  value: T;
  options: readonly { id: T; title: string; note?: string }[];
  onChange: (v: T) => void;
  /** Five options on two rows (three, then two) so none is left alone on a row of its own. */
  twoRows?: boolean;
}) {
  return (
    <fieldset className="ww-choice">
      <legend>{label}</legend>
      <div className={`ww-segment${twoRows ? " is-two-rows" : ""}`}>
        {options.map((o) => (
          <label key={o.id} className={value === o.id ? "on" : ""} title={o.note}>
            <input
              type="radio"
              name={label}
              checked={value === o.id}
              onChange={() => onChange(o.id)}
            />
            <span>{o.title}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Check({
  label,
  checked,
  onChange,
  note,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  note?: string;
}) {
  return (
    <label className="ww-check" title={note}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** A section the beginner can leave closed. */
export function Advanced({
  children,
  title = "Advanced",
}: {
  children: ReactNode;
  title?: string;
}) {
  return (
    <details className="ww-advanced">
      <summary>{title}</summary>
      <div className="ww-advanced-body">{children}</div>
    </details>
  );
}

export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
export const pct = (v: number): string => `${Math.round(v * 100)}%`;
