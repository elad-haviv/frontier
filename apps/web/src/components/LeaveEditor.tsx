import { useRef } from "react";
import { DialogFrame } from "./Dialogs.tsx";
import "./LeaveEditor.css";

/** Asked by the editor's back arrow when the text was changed since the editor opened. */
export function LeaveEditor({
  back,
  blocked,
  onKeep,
  onDiscard,
  onStay,
}: {
  /** What discarding goes back to, in a sentence. */
  back: string;
  /** Why discarding cannot be done now. */
  blocked?: string | undefined;
  onKeep: () => void;
  onDiscard: () => void;
  onStay: () => void;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <DialogFrame
      title="Keep your changes?"
      body={blocked ? `${back} ${blocked}` : back}
      onCancel={onStay}
      onSubmit={onKeep}
      initialFocus={keep}
      className="leave-editor"
    >
      <p className="dialog-actions">
        <button type="button" className="quiet" onClick={onStay}>
          Keep writing
        </button>
        <button
          type="button"
          className="quiet leave-discard"
          disabled={blocked !== undefined}
          onClick={onDiscard}
        >
          Discard these changes
        </button>
        <button ref={keep} type="submit" className="primary">
          Keep as draft
        </button>
      </p>
    </DialogFrame>
  );
}
