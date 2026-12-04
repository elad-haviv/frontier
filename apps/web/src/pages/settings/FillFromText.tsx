import type { TypeLine, TypeUnreadResponse } from "@frontier/schema";
import { useEffect, useRef, useState } from "react";
import { api, ApiFailure } from "../../api.ts";
import { useRole } from "../../components/projectContext.ts";
import { useProposer } from "../../components/ProposedValue.tsx";
import { useRefresh } from "../../components/Shell.tsx";
import { forgetRun, runFolder, type RunProgress } from "../../folderRun.ts";
import { Link } from "../../nav.tsx";
import { projectWork } from "../../projectWork.ts";
import { connection } from "../../sync/connection.ts";
import { usd } from "./shared.tsx";
import "./fillFromText.css";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (words: string[]) =>
  words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "");

interface Shown extends RunProgress {
  end: "running" | "done" | "cancelled" | "stopped";
  why?: string;
  /** Property values proposed, and for how many entries. */
  values: number;
  entries: number;
}

/**
 * "Fill from the text" on a type's page (stage 38): how many entries of the type there are, how
 * many were never read for its properties, and the cost, then the run of Settings › Propose for a
 * folder over those entries: this device's key, one entry at a time, while the page is open.
 * Adding a property never starts it; the block says how many entries were not read for it.
 */
export function FillFromText({ type }: { type: TypeLine }) {
  // Reading entries for proposals is a writer's.
  const { canWrite } = useRole();
  return canWrite ? <Fill type={type} /> : null;
}

function Fill({ type }: { type: TypeLine }) {
  const refresh = useRefresh();
  const proposer = useProposer();
  const [unread, setUnread] = useState<TypeUnreadResponse | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const stop = useRef<AbortController | null>(null);
  const props = type.props.map((p) => p.key).join("\n");

  useEffect(() => {
    if (shown?.end === "running") return;
    let live = true;
    api.typeUnread(type.name).then(
      (u) => live && setUnread(u),
      (err: unknown) =>
        live &&
        setProblem(err instanceof ApiFailure ? err.message : "The entries could not be counted."),
    );
    return () => {
      live = false;
    };
  }, [type.name, props, shown?.end]);
  // Leaving the page ends the run between two entries; what is left can be continued in Settings.
  useEffect(() => () => stop.current?.abort(), []);

  if (!unread || unread.asked.length === 0) return null;
  const noun = (n: number) => plural(n, `${type.name}`, `${type.name}s`);

  async function start() {
    if (!unread || unread.paths.length === 0) return;
    if (connection.state !== "online") {
      setProblem("Proposing needs a connection.");
      return;
    }
    setProblem(null);
    const controller = new AbortController();
    stop.current = controller;
    const first: RunProgress = {
      folder: `${type.name} entries`,
      total: unread.paths.length,
      done: 0,
      made: 0,
      failed: [],
    };
    let values = 0;
    let entries = 0;
    setShown({ ...first, end: "running", values, entries });
    const work = projectWork();
    const end = await runFolder(
      first,
      unread.paths,
      async (path) => {
        const r = await work.api.proposeFields(path);
        if (r.props) {
          values += r.props;
          entries++;
        }
        return r;
      },
      controller.signal,
      (p) => setShown((now) => (now ? { ...now, ...p, values, entries } : now)),
    );
    if (stop.current === controller) stop.current = null;
    if (end.state === "done") forgetRun();
    setShown((now) =>
      now
        ? {
            ...now,
            values,
            entries,
            end: end.state,
            ...(end.state === "stopped" ? { why: end.why } : {}),
          }
        : now,
    );
    refresh();
  }

  const running = shown?.end === "running";
  const n = unread.paths.length;
  // "3 not read for title and age": the properties added since entries were read, by how many.
  const byCount = new Map<number, string[]>();
  for (const m of unread.missing)
    if (m.entries > 0) byCount.set(m.entries, [...(byCount.get(m.entries) ?? []), m.key]);
  const notRead = [...byCount]
    .sort((a, b) => b[0] - a[0])
    .map(([count, keys]) =>
      byCount.size === 1 && count === unread.entries
        ? "none read for these yet"
        : `${count} not read for ${list(keys)}`,
    )
    .join(", ");
  const review = `/inbox?show=properties&type=${encodeURIComponent(type.name)}`;

  return (
    <section className="fill-text" aria-label="Fill from the text">
      <h4>Fill from the text</h4>
      {!proposer.model ? (
        <p className="muted">
          <Link to="/settings/you/ai-models/extraction">Set up AI in Settings</Link> to fill these
          from your entries.
        </p>
      ) : shown ? (
        <>
          <div
            className="fill-bar"
            role="progressbar"
            aria-label="Read so far"
            aria-valuemin={0}
            aria-valuemax={shown.total}
            aria-valuenow={shown.done}
          >
            <i style={{ width: `${Math.round((shown.done / Math.max(1, shown.total)) * 100)}%` }} />
          </div>
          <p role="status" className="fill-status">
            {running
              ? `${shown.done} of ${shown.total} read · ${plural(shown.values, "value", "values")} so far. Keep this page open while it reads.`
              : shown.end === "stopped"
                ? `Stopped after ${shown.done} of ${shown.total}: ${shown.why ?? "the run stopped"}.`
                : shown.end === "cancelled"
                  ? `Stopped after ${shown.done} of ${shown.total}. What is left can be continued in Settings › Propose for a folder.`
                  : shown.values === 0
                    ? `Nothing in the text for ${list(unread.asked)} in ${plural(shown.total, "entry", "entries")}.`
                    : `${plural(shown.values, "value", "values")} proposed for ${plural(shown.entries, "entry", "entries")}.`}{" "}
            {!running && shown.made > 0 && <Link to={review}>Review in the inbox</Link>}
            {shown.failed.length > 0 &&
              ` ${plural(shown.failed.length, "entry", "entries")} could not be read.`}
          </p>
          {running && (
            <p className="change-actions">
              <button type="button" className="plain danger" onClick={() => stop.current?.abort()}>
                Stop
              </button>
            </p>
          )}
        </>
      ) : n === 0 ? (
        <p className="muted">
          {unread.entries === 0
            ? `No ${type.name} has been published yet.`
            : `All ${noun(unread.entries)} were read for these properties.`}
        </p>
      ) : (
        <>
          <p>
            The AI reads each {type.name}&rsquo;s text and proposes values for {list(unread.asked)},
            with the sentence each came from. Nothing changes until you accept it.
          </p>
          <div className="fill-cost">
            <div>
              <b>{plural(n, "entry", "entries")}</b>
              <span>
                to read of {noun(unread.entries)}
                {notRead && `; ${notRead}`}.
              </span>
            </div>
            <div>
              <b>
                {unread.estimateUsd === null
                  ? "price unknown"
                  : unread.estimateUsd < 0.01
                    ? usd(unread.estimateUsd)
                    : `about ${usd(unread.estimateUsd)}`}
              </b>
              <span>
                with {proposer.model}, on this device&rsquo;s key. Dates and relations come too.
              </span>
            </div>
          </div>
          <p className="change-actions">
            <button
              type="button"
              className="primary"
              disabled={!proposer.ready}
              onClick={() => void start()}
            >
              Fill from the text
            </button>
            {!proposer.ready && (
              <span className="muted"> Add a key for this model on this device first.</span>
            )}
          </p>
        </>
      )}
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
    </section>
  );
}
