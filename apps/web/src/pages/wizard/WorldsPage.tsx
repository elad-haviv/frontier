/** `/worlds`: the project's worlds. Each is a few kilobytes of the author's inputs. */
import { Globe2, PackageOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, ApiFailure } from "../../api.ts";
import { useDialogs } from "../../components/Dialogs.tsx";
import { useCanWrite } from "../../components/projectContext.ts";
import { KIND_PICTURES } from "../../components/maps/KindPictures.tsx";
import { Icon } from "../../components/ui/Icon.tsx";
import { Problem } from "../../components/ui/Problem.tsx";
import { Progress } from "../../components/ui/Progress.tsx";
import { ago } from "../../keepGoing/homeModel.ts";
import { Link, useNavigate } from "../../nav.tsx";
import { failureOf, useAsync } from "../../useAsync.ts";
import { makeWorld } from "./newWorld.ts";
import { AdoptFlow } from "./audit/AdoptFlow.tsx";
import "./worlds.css";

export function WorldsPage() {
  const worlds = useAsync(() => api.worlds(), "worlds");
  const dialogs = useDialogs();
  const navigate = useNavigate();
  const canWrite = useCanWrite();
  const [problem, setProblem] = useState<string | null>(null);
  const [adopting, setAdopting] = useState(false);
  const list = worlds.state === "ready" ? worlds.value.worlds : [];

  const say = (e: unknown) =>
    setProblem(e instanceof ApiFailure ? e.message : "Something went wrong.");

  async function create() {
    const name = await dialogs.prompt({
      title: "New world",
      label: "Name",
      initial: "Untitled world",
      action: "Create the world",
    });
    if (name === null) return;
    try {
      navigate(`/world/${await makeWorld(api, name)}`);
    } catch (e) {
      say(e);
    }
  }

  async function rename(id: string, current: string) {
    const name = await dialogs.prompt({
      title: `Rename "${current}"`,
      label: "Name",
      initial: current,
      action: "Rename",
    });
    if (!name?.trim() || name.trim() === current) return;
    try {
      const { world } = await api.world(id);
      await api.saveWorld(id, {
        name: name.trim(),
        inputs: world.inputs,
        revision: world.revision,
      });
      worlds.retry();
    } catch (e) {
      say(e);
    }
  }

  async function remove(id: string, name: string) {
    const ok = await dialogs.confirm({
      title: `Delete "${name}"?`,
      body: "The world and its settings are removed. This cannot be undone.",
      action: "Delete the world",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteWorld(id);
      worlds.retry();
    } catch (e) {
      say(e);
    }
  }

  if (adopting)
    return (
      <article className="entry wide worlds-page">
        <AdoptFlow
          onCancel={() => setAdopting(false)}
          onDone={(id) => navigate(`/world/${id}?adopt=1`)}
        />
      </article>
    );

  return (
    <article className="entry wide worlds-page">
      <header className="worlds-head">
        <h1>Worlds</h1>
        <span className="worlds-grow" />
        {canWrite && (
          <button
            type="button"
            className="worlds-adopt"
            data-testid="adopt-start"
            title="Build a world around a map, places or facts you already have"
            onClick={() => setAdopting(true)}
          >
            <Icon icon={PackageOpen} /> Bring an existing world
          </button>
        )}
        {canWrite && (
          <button type="button" className="primary worlds-new" onClick={() => void create()}>
            <Icon icon={Plus} /> New world
          </button>
        )}
      </header>
      {worlds.reloading && <Progress />}
      {failureOf(worlds) && <Problem reason={failureOf(worlds)!.message} onRetry={worlds.retry} />}
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {worlds.state === "loading" ? (
        <Progress />
      ) : list.length === 0 ? (
        <section className="worlds-empty">
          <Icon icon={Globe2} size="lg" />
          <p>
            <b>No worlds yet.</b> The World Wizard builds a planet&rsquo;s surface in stages: land
            and sea, heights, climate, water and biomes.
          </p>
          <p className="muted">
            You can build it all in one go and then change what you like, one stage at a time.
          </p>
          <p>
            Already have a world, a map, a list of towns? <b>Bring an existing world</b> and the
            wizard builds around it.
          </p>
        </section>
      ) : (
        <ul className="worlds-list">
          {list.map((w) => (
            <li key={w.id}>
              <Link to={`/world/${w.id}`} className="worlds-open">
                <span className="worlds-thumb" aria-hidden="true">
                  {KIND_PICTURES.sphere}
                </span>
                <span className="worlds-name">{w.name}</span>
                <span className="muted worlds-when">Changed {ago(Date.parse(w.updatedAt))}</span>
              </Link>
              {canWrite && (
                <span className="worlds-actions">
                  <button
                    type="button"
                    className="ww-icon"
                    aria-label={`Rename ${w.name}`}
                    title="Rename"
                    onClick={() => void rename(w.id, w.name)}
                  >
                    <Icon icon={Pencil} size="sm" />
                  </button>
                  <button
                    type="button"
                    className="ww-icon"
                    aria-label={`Delete ${w.name}`}
                    title="Delete"
                    onClick={() => void remove(w.id, w.name)}
                  >
                    <Icon icon={Trash2} size="sm" />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
