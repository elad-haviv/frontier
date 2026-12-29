/**
 * The consent page (stage 62): an AI app (Claude, ChatGPT, Gemini…) asks to work in Frontier as
 * the person logged in. They choose, project by project, no access, read only, or read and write,
 * then go back to the app. A project where they are a reader offers read only.
 */
import { roleAtLeast, type AiAccess, type ConnectRequestView } from "@frontier/schema";
import { useEffect, useState } from "react";
import { api, ApiFailure } from "../api.ts";
import { ProjectMark } from "../components/ui/ProjectMark.tsx";
import { Progress } from "../components/ui/Progress.tsx";
import { useMe } from "../me.ts";
import { Link, useLocation } from "../nav.tsx";
import "./Connect.css";

type Choice = AiAccess | "none";

const CHOICES: { value: Choice; label: string }[] = [
  { value: "none", label: "No access" },
  { value: "read", label: "Read only" },
  { value: "write", label: "Read and write" },
];

/** Why the app's request could not be shown, in words, for `?problem=`. */
const PROBLEMS: Record<string, string> = {
  unknown_app: "Frontier could not tell which app this is. Try adding Frontier in the app again.",
  wrong_return:
    "The app asked to be sent back to an address it did not register, so Frontier stopped here.",
};

/** The first choice for each project: what the app had before, else write where one can. */
export function startingChoices(view: ConnectRequestView): Record<string, Choice> {
  const known = Object.keys(view.current).length > 0;
  return Object.fromEntries(
    view.projects.map((p) => {
      const before = view.current[p.id];
      if (known) return [p.id, before ?? "none"];
      // The first time, nothing is given that the person did not choose, except in a lone project.
      if (view.projects.length === 1)
        return [p.id, roleAtLeast(p.role, "writer") ? "write" : "read"];
      return [p.id, "none"];
    }),
  );
}

export function ConnectPage() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const id = params.get("request");
  const problem = params.get("problem");
  const me = useMe();
  const [view, setView] = useState<ConnectRequestView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    let live = true;
    api.connectRequest(id).then(
      (v) => {
        if (!live) return;
        setView(v);
        setChoices(startingChoices(v));
      },
      (err: unknown) => {
        if (live)
          setError(err instanceof ApiFailure ? err.message : "The request could not be read.");
      },
    );
    return () => {
      live = false;
    };
  }, [id]);

  const decide = async (allow: boolean) => {
    if (!id || !view) return;
    setBusy(true);
    setError(null);
    try {
      const grants = Object.fromEntries(
        Object.entries(choices).filter((e): e is [string, AiAccess] => e[1] !== "none"),
      );
      const answer = await api.decideConnect(
        id,
        allow ? { allow: true, grants } : { allow: false },
      );
      window.location.assign(answer.redirect);
    } catch (err) {
      setBusy(false);
      setError(err instanceof ApiFailure ? err.message : "That did not work. Try again.");
    }
  };

  const any = Object.values(choices).some((c) => c !== "none");
  const name = view?.name ?? "The app";

  return (
    <main className="login connect">
      <div className="login-card connect-card">
        <p className="wordmark connect-wordmark">Frontier</p>
        {problem || !id ? (
          <>
            <h1 className="connect-title">This app can't connect</h1>
            <p className="error" role="alert">
              {PROBLEMS[problem ?? ""] ?? "Start from the app you are connecting to Frontier."}
            </p>
            <Link to="/settings/ai/apps">How to connect an AI app</Link>
          </>
        ) : !view && !error ? (
          <Progress label="Opening the request" />
        ) : !view ? (
          <>
            <h1 className="connect-title">This app can't connect</h1>
            <p className="error" role="alert">
              {error}
            </p>
          </>
        ) : (
          <>
            <h1 className="connect-title">{name} wants to work in your Frontier</h1>
            <p className="connect-as">
              Signed in as <b>{me?.name || me?.email || "you"}</b>
            </p>
            {view.projects.length === 0 ? (
              <p className="muted">You are not in any project yet, so there is nothing to allow.</p>
            ) : (
              <ul className="connect-projects">
                {view.projects.map((p) => {
                  const canWrite = roleAtLeast(p.role, "writer");
                  return (
                    <li key={p.id} className="connect-project">
                      <ProjectMark name={p.name} colour={p.colour} size="sm" />
                      <span className="connect-project-name">
                        {p.name}
                        <small>You're {p.role === "owner" ? "an owner" : `a ${p.role}`} here</small>
                      </span>
                      <span
                        className="connect-seg"
                        role="radiogroup"
                        aria-label={`Access to ${p.name}`}
                      >
                        {CHOICES.map((c) => {
                          const off = c.value === "write" && !canWrite;
                          const on = choices[p.id] === c.value;
                          return (
                            <button
                              key={c.value}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              className={on ? "on" : undefined}
                              disabled={off || busy}
                              title={off ? "You can only read in this project." : undefined}
                              onClick={() => setChoices((now) => ({ ...now, [p.id]: c.value }))}
                            >
                              {c.label}
                            </button>
                          );
                        })}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <ul className="connect-can">
              <li>
                <b>Read only:</b> entries, fields, links, Trees, maps, chronicles and history as
                last saved. Not private notes.
              </li>
              <li>
                <b>Read and write:</b> also your unsaved changes, and your private notes that are on
                for AI help. Changes {name} makes wait in your unpublished changes until you publish
                them; notes are saved at once.
              </li>
              <li>You can change this or disconnect in Settings › AI apps.</li>
            </ul>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="connect-actions">
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void decide(false)}
              >
                Cancel
              </button>
              <button type="button" disabled={!any || busy} onClick={() => void decide(true)}>
                Allow
              </button>
            </div>
            <p className="connect-site">
              Access goes to <b>{view.site}</b>
            </p>
          </>
        )}
      </div>
    </main>
  );
}
