/**
 * Settings › You › AI apps (stage 62): the address to paste into Claude, ChatGPT or Gemini, the
 * steps for each, and the apps connected, with their access per project, changed or ended here.
 */
import {
  roleAtLeast,
  type AiAccess,
  type AiAppsResponse,
  type AiConnectionView,
  type AiGrants,
} from "@frontier/schema";
import { useState } from "react";
import { api, ApiFailure } from "../../api.ts";
import { useDialogs } from "../../components/Dialogs.tsx";
import { Problem } from "../../components/ui/Problem.tsx";
import { useProjects } from "../../projects.ts";
import { useAsync } from "../../useAsync.ts";
import "./aiApps.css";
import { Loading } from "../../components/ui/Loading.tsx";

type AppKey = "claude" | "chatgpt" | "gemini";

const STEPS: Record<AppKey, { title: string; steps: string[] }> = {
  claude: {
    title: "Claude",
    steps: [
      "In Claude, open Settings › Connectors.",
      "Choose Add custom connector, name it Frontier and paste the address.",
      "Choose Connect, and allow access on the Frontier page that opens.",
      "Once added, it works in Claude on the web, in the desktop app and on your phone.",
    ],
  },
  chatgpt: {
    title: "ChatGPT",
    steps: [
      "In ChatGPT on the web, open Settings › Apps and turn on Developer mode.",
      "Create an app named Frontier with the address, signing in with OAuth.",
      "Allow access on the Frontier page that opens.",
      "ChatGPT asks you before each change Frontier makes.",
    ],
  },
  gemini: {
    title: "Gemini",
    steps: [
      "In the Gemini app, open Settings › Connected apps.",
      "Under Custom apps, add the address and allow access.",
      "For now Google offers this only to personal accounts in the US, in English.",
    ],
  },
};

const when = (iso: string | null): string => {
  if (!iso) return "not used yet";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 2) return "used just now";
  if (minutes < 60) return `used ${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `used ${hours} hour${hours === 1 ? "" : "s"} ago`;
  return `used ${new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" })}`;
};

const connected = (iso: string) =>
  `Connected ${new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" })}`;

export function AiApps() {
  const load = useAsync(() => api.aiApps(), "settings-ai-apps");
  const [data, setData] = useState<AiAppsResponse | null>(null);
  const [tab, setTab] = useState<AppKey>("claude");
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dialogs = useDialogs();

  if (load.state === "loading") return <Loading kind="list" label="Loading AI apps" rows={3} />;
  if (load.state === "failed") return <Problem reason={load.error.message} onRetry={load.retry} />;
  const shown = data ?? load.value;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* the address is on the page to copy by hand */
    }
  };

  const disconnect = async (c: AiConnectionView) => {
    const ok = await dialogs.confirm({
      title: `Disconnect ${c.name}?`,
      body: `${c.name} will no longer reach your projects. Changes it already made stay in your Unsaved changes.`,
      action: "Disconnect",
      danger: true,
    });
    if (!ok) return;
    try {
      setData(await api.disconnectAiApp(c.id));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "That did not work. Try again.");
    }
  };

  const save = async (c: AiConnectionView, grants: AiGrants) => {
    try {
      setData(await api.setAiAppAccess(c.id, grants));
      setEditing(null);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.message : "That did not work. Try again.");
    }
  };

  return (
    <section className="settings-block ai-apps">
      <p className="muted ai-apps-intro">
        Work on your world from Claude, ChatGPT or Gemini. The app signs in as you, reaches only the
        projects you choose, and its changes wait in your Unsaved changes until a version is saved.
      </p>
      <div className="ai-apps-card">
        <b>Frontier's address for AI apps</b>
        <div className="ai-apps-address">
          <code>{shown.address}</code>
          <button type="button" className="quiet" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="ai-apps-tabs" role="tablist" aria-label="Steps for each app">
          {(Object.keys(STEPS) as AppKey[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "on" : undefined}
              onClick={() => setTab(k)}
            >
              {STEPS[k].title}
            </button>
          ))}
        </div>
        <ol className="ai-apps-steps" role="tabpanel">
          {STEPS[tab].steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="field-hint">
          Every app is given Frontier's guide to how worlds fit together when it connects.
        </p>
      </div>

      <h2 className="ai-apps-heading">Connected</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="ai-apps-card">
        {shown.connections.length === 0 ? (
          <div className="ai-apps-empty">
            <b>No apps yet</b>
            <span className="muted">
              Add Frontier in an app with the address above. It shows here once you've allowed it.
            </span>
          </div>
        ) : (
          <ul className="ai-apps-list">
            {shown.connections.map((c) => (
              <li key={c.id} className="ai-app">
                <span className="ai-app-mark" aria-hidden="true">
                  {c.name.slice(0, 1).toUpperCase()}
                </span>
                <div className="ai-app-who">
                  <b>{c.name}</b>
                  <span className="muted">
                    {connected(c.connectedAt)} · {when(c.lastUsedAt)} · {c.site}
                  </span>
                  {editing === c.id ? (
                    <AccessEditor
                      connection={c}
                      onCancel={() => setEditing(null)}
                      onSave={(g) => void save(c, g)}
                    />
                  ) : (
                    <span className="ai-app-chips">
                      {c.grants.length === 0 && <span className="ai-app-chip">No projects</span>}
                      {c.grants.map((g) => (
                        <span
                          key={g.projectId}
                          className={`ai-app-chip${g.access === "write" ? " write" : ""}`}
                        >
                          {g.name}: {g.access === "write" ? "Read and write" : "Read only"}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
                {editing !== c.id && (
                  <span className="ai-app-actions">
                    <button type="button" className="quiet" onClick={() => setEditing(c.id)}>
                      Change access
                    </button>
                    <button
                      type="button"
                      className="quiet danger"
                      onClick={() => void disconnect(c)}
                    >
                      Disconnect
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

type Choice = AiAccess | "none";

/** Access per project for one connection, as on the consent page. */
function AccessEditor({
  connection,
  onCancel,
  onSave,
}: {
  connection: AiConnectionView;
  onCancel: () => void;
  onSave: (grants: AiGrants) => void;
}) {
  const projects = useProjects().list?.projects ?? [];
  const [choices, setChoices] = useState<Record<string, Choice>>(() =>
    Object.fromEntries(
      projects.map((p) => [
        p.id,
        connection.grants.find((g) => g.projectId === p.id)?.access ?? "none",
      ]),
    ),
  );
  const grants = Object.fromEntries(
    Object.entries(choices).filter((e): e is [string, AiAccess] => e[1] !== "none"),
  );
  return (
    <div className="ai-app-editor">
      {projects.map((p) => (
        <div key={p.id} className="ai-app-editor-row">
          <span>{p.name}</span>
          <select
            aria-label={`Access to ${p.name}`}
            value={choices[p.id] ?? "none"}
            onChange={(e) => setChoices((now) => ({ ...now, [p.id]: e.target.value as Choice }))}
          >
            <option value="none">No access</option>
            <option value="read">Read only</option>
            {roleAtLeast(p.role, "writer") && <option value="write">Read and write</option>}
          </select>
        </div>
      ))}
      <span className="ai-app-actions">
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          disabled={Object.keys(grants).length === 0}
          onClick={() => onSave(grants)}
        >
          Save
        </button>
      </span>
    </div>
  );
}
