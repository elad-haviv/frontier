import { useMemo, useState } from "react";
import { changedBlocks } from "./changedWords.ts";
import { Diff, WordDiff } from "./Diff.tsx";
import "./ChangeView.css";

/** How changes are shown: only the changed words, or whole lines with the old above the new. */
export type ChangeViewKind = "words" | "lines";

const KEPT = "frontier.change-view";

/** The view this device showed last; only the changes at first. */
export function useChangeView(): [ChangeViewKind, (view: ChangeViewKind) => void] {
  const [view, setView] = useState<ChangeViewKind>(() => {
    try {
      return localStorage.getItem(KEPT) === "lines" ? "lines" : "words";
    } catch {
      return "words";
    }
  });
  return [
    view,
    (next) => {
      setView(next);
      try {
        localStorage.setItem(KEPT, next);
      } catch {
        /* not remembered */
      }
    },
  ];
}

/** The switch between the two views. Real radio buttons, so the arrow keys move it. */
export function ChangeViewSwitch({
  view,
  onChange,
}: {
  view: ChangeViewKind;
  onChange: (view: ChangeViewKind) => void;
}) {
  const choice = (value: ChangeViewKind, label: string) => (
    <label>
      <input
        type="radio"
        name="change-view"
        checked={view === value}
        onChange={() => onChange(value)}
      />
      <span>{label}</span>
    </label>
  );
  return (
    <fieldset className="change-view">
      <legend>Show</legend>
      <div className="change-view-choices">
        {choice("words", "Only the changes")}
        {choice("lines", "Whole lines")}
      </div>
    </fieldset>
  );
}

/** What changed between two texts, in the chosen view. */
export function Changes({
  before,
  after,
  view,
}: {
  before: string;
  after: string;
  view: ChangeViewKind;
}) {
  return view === "lines" || before === after ? (
    <Diff before={before} after={after} />
  ) : (
    <ChangedWords before={before} after={after} />
  );
}

function ChangedWords({ before, after }: { before: string; after: string }) {
  const blocks = useMemo(() => changedBlocks(before, after), [before, after]);
  return (
    <div className="changed-words">
      {blocks.map((b, i) =>
        b.kind === "passage" ? (
          <p key={i} dir="auto">
            <WordDiff parts={b.parts} />
          </p>
        ) : b.kind === "heading" ? (
          <p key={i} className="changed-under" dir="auto">
            {b.text}
          </p>
        ) : (
          <p key={i} className="changed-gap">
            {b.kind === "spacing"
              ? "Only the spacing changed."
              : `${b.lines} unchanged ${b.lines === 1 ? "line" : "lines"}`}
          </p>
        ),
      )}
    </div>
  );
}
