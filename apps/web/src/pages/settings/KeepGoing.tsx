/**
 * You › Keep going: the spark at the top of Home (stage 75) and which rules put an entry on Home's
 * "Needs love" list. Each switch saves as it changes.
 */
import {
  NEEDS_LOVE_LABELS,
  NEEDS_LOVE_RULES,
  type NeedsLoveRule,
  SPARK_KIND_LABELS,
  SPARK_KINDS,
  type KeepGoingSettingsRequest,
  type SparkKindSwitch,
  type SparkSettings,
} from "@frontier/schema";
import { useEffect, useState } from "react";
import { api } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { useNeedsConnection } from "../../sync/connection.ts";
import { Saved, useAutoSave, useSettingsData } from "./shared.tsx";

/** The choices with two or three ways, each with what it is called. */
const CHOICES: {
  key: "startWriting" | "questions" | "voice" | "onThisDay";
  label: string;
  only?: SparkKindSwitch;
  ways: { value: string; label: string }[];
}[] = [
  {
    key: "startWriting",
    label: "“Start writing” on a What if",
    only: "whatIf",
    ways: [
      { value: "box", label: "Opens the thinner entry, with the question above the text" },
      { value: "newEntry", label: "Makes a new entry, with the question above the text" },
      { value: "note", label: "Adds the question as a private note on the thinner entry" },
    ],
  },
  {
    key: "questions",
    label: "What if questions",
    only: "whatIf",
    ways: [
      { value: "patterns", label: "From fixed patterns: free and instant" },
      { value: "ai", label: "Written by AI (uses the Lore conversations model)" },
    ],
  },
  {
    key: "voice",
    label: "A character's note",
    only: "voice",
    ways: [
      { value: "daily", label: "Written once a day, as Home opens" },
      { value: "click", label: "Only when you ask for it" },
    ],
  },
  {
    key: "onThisDay",
    label: "On this day",
    only: "onThisDay",
    ways: [
      { value: "mine", label: "What you wrote on this date, a month, six months or a year ago" },
      { value: "chronicle", label: "An event from a chronicle, with its picture" },
    ],
  },
];

export function KeepGoing() {
  const { settings, reload } = useSettingsData();
  const offline = useNeedsConnection();
  const saving = useAutoSave();
  const stored = settings?.keepGoing?.needsLove;
  const storedSpark = settings?.keepGoing?.spark;
  const [rules, setRules] = useState(stored);
  const [spark, setSpark] = useState<SparkSettings | undefined>(storedSpark);
  useEffect(() => setRules(stored), [stored]);
  useEffect(() => setSpark(storedSpark), [storedSpark]);
  if (!settings || !rules) return null;
  const off = saving.busy || offline !== undefined;

  function save(change: KeepGoingSettingsRequest, undo: () => void) {
    void saving
      .run(() => api.setKeepGoingSettings(change))
      .then(async (ok) => {
        if (ok) await reload();
        else undo();
      });
  }

  function change(rule: NeedsLoveRule, on: boolean) {
    setRules((r) => r && { ...r, [rule]: on });
    save({ needsLove: { [rule]: on } }, () => setRules(stored));
  }

  function changeSpark(
    next: SparkSettings,
    request: NonNullable<KeepGoingSettingsRequest["spark"]>,
  ) {
    setSpark(next);
    save({ spark: request }, () => setSpark(storedSpark));
  }

  return (
    <>
      {spark && (
        <section className="settings-block" aria-labelledby="spark-settings">
          <h2 id="spark-settings">Spark</h2>
          <p className="muted">
            Home opens on one prompt from your world, a new one each time Frontier opens.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={spark.on}
              disabled={off}
              onChange={(e) =>
                changeSpark({ ...spark, on: e.target.checked }, { on: e.target.checked })
              }
            />
            <span>Show a spark when Frontier opens</span>
          </label>
          <fieldset className="keep-going-rules" disabled={!spark.on}>
            <legend>Kinds of spark</legend>
            {SPARK_KINDS.map((kind) => (
              <label key={kind} className="check">
                <input
                  type="checkbox"
                  checked={spark.kinds[kind]}
                  disabled={off}
                  onChange={(e) =>
                    changeSpark(
                      { ...spark, kinds: { ...spark.kinds, [kind]: e.target.checked } },
                      { kinds: { [kind]: e.target.checked } },
                    )
                  }
                />
                <span>{SPARK_KIND_LABELS[kind]}</span>
              </label>
            ))}
          </fieldset>
          {CHOICES.map((c) => (
            <fieldset
              key={c.key}
              className="keep-going-rules"
              disabled={!spark.on || (c.only !== undefined && !spark.kinds[c.only])}
            >
              <legend>{c.label}</legend>
              {c.ways.map((w) => (
                <label key={w.value} className="check">
                  <input
                    type="radio"
                    name={`spark-${c.key}`}
                    value={w.value}
                    checked={spark[c.key] === w.value}
                    disabled={off}
                    onChange={() =>
                      changeSpark(
                        { ...spark, [c.key]: w.value } as SparkSettings,
                        {
                          [c.key]: w.value,
                        } as NonNullable<KeepGoingSettingsRequest["spark"]>,
                      )
                    }
                  />
                  <span>{w.label}</span>
                </label>
              ))}
            </fieldset>
          ))}
          <p className="muted">
            A character&rsquo;s note and AI questions use your{" "}
            <Link to="/settings/ai/models">AI models</Link>; a character&rsquo;s note costs about a
            cent a day.
          </p>
        </section>
      )}
      <section className="settings-block" aria-labelledby="needs-love-settings">
        <h2 id="needs-love-settings">Needs love</h2>
        <p className="muted">
          Home lists the entries that need the most work. An entry is listed when it trips any of
          these rules; switch off the ones you do not care about. Entries that more entries link to
          come first.
        </p>
        <div
          className="keep-going-rules"
          role="group"
          aria-label="Rules for entries that need love"
        >
          {NEEDS_LOVE_RULES.map((rule) => (
            <label key={rule} className="check">
              <input
                type="checkbox"
                checked={rules[rule]}
                disabled={off}
                onChange={(e) => change(rule, e.target.checked)}
              />
              <span>{NEEDS_LOVE_LABELS[rule]}</span>
            </label>
          ))}
        </div>
      </section>
      <p aria-live="polite">
        <Saved at={saving.savedAt} />
        {saving.error && <span className="error">{saving.error}</span>}
      </p>
    </>
  );
}
