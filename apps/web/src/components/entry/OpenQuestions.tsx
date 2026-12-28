import type { PrivateNote } from "@frontier/schema";
import { Check } from "lucide-react";
import { useState } from "react";
import { api, ApiFailure } from "../../api.ts";
import { ActionButton } from "../ui/ActionButton.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Problem } from "../ui/Problem.tsx";

/** The person's private notes on the entry, as the page holds them (`useNotes`). */
export interface EntryNotes {
  notes: PrivateNote[];
  set: (notes: PrivateNote[]) => void;
  reload: () => void;
}

/**
 * The open questions the AI found (stage 85), one a row. "Save as a note" keeps one as a private
 * note on the entry, where an answer can go under it; the notes themselves say which are kept.
 */
export function OpenQuestions({
  path,
  questions,
  notes,
}: {
  path: string;
  questions: readonly string[];
  notes: EntryNotes;
}) {
  /** The notes made here, by question: only these can be undone here. */
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(question: string, work: () => Promise<void>, fallback: string) {
    if (busy !== null) return;
    setBusy(question);
    setProblem(null);
    try {
      await work();
      notes.reload();
    } catch (err) {
      setProblem(err instanceof ApiFailure ? err.message : fallback);
    } finally {
      setBusy(null);
    }
  }
  const save = (question: string) =>
    run(
      question,
      async () => {
        const { note } = await api.addNote({ path, title: "Open question", text: question });
        setSaved((s) => ({ ...s, [question]: note.id }));
        notes.set([...notes.notes, note]);
      },
      "The question could not be saved.",
    );
  const undo = (question: string, id: string) =>
    run(
      question,
      async () => {
        await api.removeNote(id);
        notes.set(notes.notes.filter((n) => n.id !== id));
      },
      "The note could not be taken away.",
    );

  return (
    <section className="fh-questions" aria-labelledby="fh-questions">
      <h4 id="fh-questions">Open {questions.length === 1 ? "question" : "questions"}</h4>
      {problem && <Problem reason={problem} />}
      <ul>
        {questions.map((q) => {
          const kept = notes.notes.find((n) => n.id === saved[q] || n.text.trim() === q);
          // An answer written under it would go with it, so Undo is there only until then.
          const undoable =
            kept && kept.id === saved[q] && !notes.notes.some((n) => n.parent === kept.id);
          return (
            <li key={q}>
              <p>{q}</p>
              {kept ? (
                <span className="fh-kept" role="status">
                  <Icon icon={Check} size="sm" /> Saved in your notes
                  {undoable && (
                    <ActionButton
                      className="plain fh-undo"
                      disabled={busy === q}
                      aria-label={`Undo saving “${q}”`}
                      onClick={() => void undo(q, kept.id)}
                    >
                      Undo
                    </ActionButton>
                  )}
                </span>
              ) : (
                <ActionButton
                  className="quiet fh-btn"
                  disabled={busy === q}
                  aria-label={`Save as a note: ${q}`}
                  onClick={() => void save(q)}
                >
                  Save as a note
                </ActionButton>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
