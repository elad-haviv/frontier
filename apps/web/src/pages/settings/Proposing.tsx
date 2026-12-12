/**
 * AI › Proposing fields (stage 67): where the AI proposes dates, types and relations for entries.
 * The switch for the entries of each publish (it sat under the model's row before) and the run
 * over a folder (its own section before) are together here. One field for every entry of a type
 * is Fill from text, on that type in Types and dates, which the page points to.
 */
import { useEffect, useState } from "react";
import { Link } from "../../nav.tsx";
import { api } from "../../api.ts";
import { useProjectOrNull } from "../../components/projectContext.ts";
import { useNeedsConnection } from "../../sync/connection.ts";
import { FolderRun } from "./FolderRun.tsx";
import { Saved, useAutoSave, useSettingsData } from "./shared.tsx";

export function Proposing() {
  const { settings, reload } = useSettingsData();
  const project = useProjectOrNull();
  const offline = useNeedsConnection();
  const saving = useAutoSave();
  // Shown as changed at once; put back if the save fails.
  const stored = settings?.ai.proposeOnPublish ?? false;
  const [each, setEach] = useState(stored);
  useEffect(() => setEach(stored), [stored]);
  if (!settings) return null;

  function change(on: boolean) {
    setEach(on);
    void saving
      .run(() => api.saveAi({ proposeOnPublish: on }))
      .then(async (ok) => {
        if (ok) await reload();
        else setEach(stored);
      });
  }
  return (
    <>
      <section className="settings-block">
        <p className="muted">
          The AI reads entries and proposes dates, types and relations. What it finds waits in the
          inbox until you accept it. It uses the{" "}
          <Link to="/settings/ai/models/extraction">Proposing fields model</Link>.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={each}
            disabled={offline !== undefined}
            onChange={(e) => change(e.target.checked)}
          />
          <span>
            Propose fields for the entries of each publish <Saved at={saving.savedAt} />
          </span>
        </label>
        {saving.error && <p className="field-error">{saving.error}</p>}
      </section>
      <h2>For a whole folder</h2>
      <FolderRun />
      {project && (
        <p className="settings-note">
          To fill one field for every entry of a type, such as each person&rsquo;s birth year, use{" "}
          <b>Fill from text</b> on that type in <Link to="/settings/types">Types and dates</Link>.
        </p>
      )}
    </>
  );
}
