/**
 * AI › Question me (stage 80): the three choices of a session, each the person's own. They hold
 * from the next session on; a session already begun keeps the choices it started with.
 */
import type { QuestioningSettings } from "@frontier/schema";
import { useEffect, useState } from "react";
import { api } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { useNeedsConnection } from "../../sync/connection.ts";
import { Saved, useAutoSave, useSettingsData } from "./shared.tsx";

const DEFAULTS: QuestioningSettings = { reveal: "each", reading: "each", climb: true };

const CHOICES: {
  key: "reveal" | "reading";
  label: string;
  ways: { value: "each" | "end"; label: string }[];
}[] = [
  {
    key: "reveal",
    label: "When you see what your entries say",
    ways: [
      { value: "each", label: "After each answer" },
      { value: "end", label: "After the last answer, all at once" },
    ],
  },
  {
    key: "reading",
    label: "When the AI reads your answers",
    ways: [
      { value: "each", label: "Each answer as it comes. It may ask one thing back" },
      { value: "end", label: "At the end, for the notes only" },
    ],
  },
];

export function QuestionMeSettings() {
  const { settings, reload } = useSettingsData();
  const offline = useNeedsConnection();
  const saving = useAutoSave();
  const stored = settings?.ai.questioning ?? DEFAULTS;
  // Shown as changed at once; put back if the save fails.
  const [now, setNow] = useState(stored);
  const key = JSON.stringify(stored);
  useEffect(() => setNow(JSON.parse(key) as QuestioningSettings), [key]);
  if (!settings) return null;
  const off = offline !== undefined;

  function change(patch: Partial<QuestioningSettings>) {
    setNow({ ...now, ...patch });
    void saving
      .run(() => api.saveAi({ questioning: patch }))
      .then(async (ok) => {
        if (ok) await reload();
        else setNow(stored);
      });
  }

  return (
    <section className="settings-block">
      <p className="muted">
        <Link to="/ask/question">Question me</Link> asks you about your own lore and shows your
        answer beside what the entries say. It never marks an answer right or wrong. It uses the{" "}
        <Link to="/settings/ai/models/conversation">Lore conversations model</Link>.{" "}
        <Saved at={saving.savedAt} />
      </p>
      {CHOICES.map((c) => (
        <fieldset key={c.key} className="keep-going-rules">
          <legend>{c.label}</legend>
          {c.ways.map((w) => (
            <label key={w.value} className="check">
              <input
                type="radio"
                name={`question-me-${c.key}`}
                value={w.value}
                checked={now[c.key] === w.value}
                disabled={off}
                onChange={() => change({ [c.key]: w.value })}
              />
              <span>{w.label}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <fieldset className="keep-going-rules">
        <legend>The climb</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={now.climb}
            disabled={off}
            onChange={(e) => change({ climb: e.target.checked })}
          />
          <span>Show how hard each question is, and where your footing gave</span>
        </label>
      </fieldset>
      <p className="settings-note">There is no score, with the climb shown or hidden.</p>
      {saving.error && <p className="field-error">{saving.error}</p>}
    </section>
  );
}
