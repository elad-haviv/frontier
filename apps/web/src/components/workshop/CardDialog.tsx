import { CARD_KIND_NAMES, CARD_KINDS, CARD_TEXT_MAX, type CardKind } from "@frontier/schema";
import { useRef, useState } from "react";
import { ApiFailure, imageUrl } from "../../api.ts";
import { DialogFrame } from "../Dialogs.tsx";
import { ImagePicker } from "../images/ImagePicker.tsx";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Problem } from "../ui/Problem.tsx";
import { KIND_ICONS } from "./CardFace.tsx";

export interface CardWords {
  kind: CardKind;
  text: string;
  picture: string | null;
}

/** Writes a new card, or changes one. What was typed is kept by the caller if it is closed. */
export function CardDialog({
  title,
  action,
  start,
  onSave,
  onClose,
}: {
  title: string;
  action: string;
  start: CardWords;
  onSave: (words: CardWords) => Promise<void>;
  onClose: (left: CardWords) => void;
}) {
  const [words, setWords] = useState(start);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const empty = words.text.trim() === "" && !words.picture;

  const save = async () => {
    if (busy || empty) return;
    setBusy(true);
    try {
      await onSave({ ...words, text: words.text.trim() });
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : "The card was not saved. Try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <DialogFrame
        title={title}
        className="ws-dialog"
        onCancel={() => onClose(words)}
        onSubmit={() => void save()}
        initialFocus={field}
      >
        <div className="ws-kinds" role="group" aria-label="Kind of card">
          {CARD_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={`ws-${k}`}
              aria-pressed={words.kind === k}
              onClick={() => {
                setWords({ ...words, kind: k });
                if (k === "picture" && !words.picture) setPicking(true);
              }}
            >
              <Icon icon={KIND_ICONS[k]} size="sm" /> {CARD_KIND_NAMES[k]}
            </button>
          ))}
        </div>
        {words.picture && (
          <p className="ws-picked">
            <img src={imageUrl(words.picture, 320)} alt="" />
            <button
              type="button"
              className="ws-button is-quiet"
              onClick={() => setWords({ ...words, picture: null })}
            >
              Take the picture out
            </button>
          </p>
        )}
        <label className="dialog-field">
          <span>{words.picture ? "Words, if any" : "One thought"}</span>
          <textarea
            ref={field}
            rows={5}
            dir="auto"
            maxLength={CARD_TEXT_MAX}
            value={words.text}
            onChange={(e) => setWords({ ...words, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void save();
              }
            }}
          />
        </label>
        {problem && <Problem reason={problem} />}
        <p className="dialog-actions">
          <button type="button" className="quiet" onClick={() => onClose(words)}>
            Cancel
          </button>
          <ActionButton type="submit" className="primary" disabled={busy || empty}>
            {action}
          </ActionButton>
        </p>
      </DialogFrame>
      {picking && (
        <ImagePicker
          title="A picture for the card"
          onPick={(paths) => {
            setPicking(false);
            if (paths[0]) setWords({ ...words, kind: "picture", picture: paths[0] });
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
