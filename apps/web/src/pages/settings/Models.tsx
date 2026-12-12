/**
 * You › AI models: one model per task, chosen through the model picker. A choice saves as it is
 * made, with "✓ Saved" and Undo. `/settings/you/ai-models/:task` opens that task's picker. The
 * choice is kept on the server and holds no secret; the models listed are those of the providers
 * this device has a key for.
 */
import type { AiProviderKind, AiTaskName, CatalogModel, ModelsResponse } from "@frontier/schema";
import {
  splitModelId,
  VOICE_MODELS,
  VoiceProvider,
  voiceModel,
  voiceModelFor,
} from "@frontier/schema";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "../../nav.tsx";
import { api } from "../../api.ts";
import { useDeviceKeys } from "../../aiKeys.ts";
import { ModelPicker, needsPrice, type Price } from "../../components/ModelPicker.tsx";
import { useDialogs } from "../../components/Dialogs.tsx";
import { useRefresh } from "../../components/Shell.tsx";
import { ActionButton } from "../../components/ui/ActionButton.tsx";
import { useToast } from "../../components/ui/Toast.tsx";
import { ArtStyles } from "./ArtStyles.tsx";
import {
  message,
  kindLabel,
  perMillion,
  ProviderMark,
  Saved,
  TASKS,
  tokens,
  usd,
  useAutoSave,
  useSettingsData,
  useWide,
} from "./shared.tsx";

function Chip({ id, m }: { id: string; m: CatalogModel | undefined }) {
  const { model } = splitModelId(id);
  if (!m) {
    return (
      <span className="model-chip">
        <span className="model-chip-name mono">{model}</span>
      </span>
    );
  }
  return (
    <span className="model-chip">
      <ProviderMark kind={m.providerKind} size="sm" />
      <span className="model-chip-name">{m.name}</span>
      <span className="muted small">{m.providerName}</span>
      <span className="model-chip-right">
        {m.contextLength !== null && `${tokens(m.contextLength)} · `}
        {m.promptPrice !== null
          ? `${m.costReported ? "" : "≈ "}${perMillion(m.promptPrice)} in, ${perMillion(m.completionPrice)} out`
          : m.costReported
            ? "cost reported"
            : "price unknown"}
      </span>
    </span>
  );
}

function TaskRow({
  task,
  title,
  about,
  catalog,
  catalogState,
  open,
  onOpen,
  onClose,
}: {
  task: AiTaskName;
  title: string;
  about: string;
  catalog: ModelsResponse | null;
  catalogState: { loading: boolean; error: string | null; retry: () => void };
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { settings, reload } = useSettingsData();
  const refresh = useRefresh();
  const toast = useToast();
  const dialogs = useDialogs();
  const wide = useWide();
  const saving = useAutoSave();
  const trying = useAutoSave();
  const [tried, setTried] = useState<{ ok: boolean; text: string; image?: string } | null>(null);
  const publishSave = useAutoSave();
  if (!settings) return null;
  const ai = settings.ai;
  const id = ai.models[task] ?? null;
  // Character chats borrow the Lore conversations model until one is chosen for them.
  const borrows = task === "characters";
  const chosen = id ? catalog?.models.find((m) => m.id === id) : undefined;
  const { keys } = useDeviceKeys();
  const providerId = id ? splitModelId(id).provider : null;
  const listed = catalog?.providers.find((p) => p.id === providerId);
  const lacksKey = providerId !== null && !(providerId in keys);
  const gone = id && catalog && listed?.ok && !chosen;
  const recommended = catalog?.models.find(
    (m) => m.recommendedFor.includes(task) && !needsPrice(m),
  );
  const anyKey = Object.keys(keys).length > 0;

  async function choose(next: string | null, undo = true) {
    const before = id;
    onClose();
    const ok = await saving.run(() => api.saveAi({ models: { [task]: next } }));
    if (!ok) return;
    await reload();
    refresh();
    if (undo && before !== next) {
      toast({
        message: next
          ? `${title} now uses ${catalog?.models.find((m) => m.id === next)?.name ?? next}.`
          : borrows
            ? `${title} use the Lore conversations model.`
            : `${title} is off.`,
        action: {
          label: "Undo",
          run: () => void choose(before, false),
        },
      });
    }
  }

  async function tryIt() {
    setTried(null);
    if (task === "art") {
      const ok = await dialogs.confirm({
        title: "Make a test picture?",
        body: "A picture costs a few cents.",
        action: "Make it",
      });
      if (!ok) return;
    }
    await trying.run(async () => {
      const r = await api.testAi({ task });
      setTried({
        ok: r.ok,
        text: `${r.message} Cost: ${usd(r.costUsd)}.`,
        ...(r.image ? { image: r.image } : {}),
      });
      await reload();
    });
  }

  return (
    <li className={`task-row ${gone ? "is-gone" : ""}`} id={`task-${task}`}>
      <div className="task-label">
        <strong>{title}</strong>
        <small>{about}</small>
      </div>
      <div className="task-choice">
        {id ? (
          <button
            type="button"
            className="model-chip-button"
            aria-expanded={open}
            onClick={open ? onClose : onOpen}
            aria-label={`Model for ${title}: ${chosen?.name ?? id}. Change`}
          >
            <Chip id={id} m={chosen} />
          </button>
        ) : !anyKey ? (
          <p className="muted">
            <Link to="/settings/device/ai-keys">Add an AI key to this device first.</Link>
          </p>
        ) : (
          <div className="task-off">
            <span>{borrows ? "Uses the Lore conversations model" : "Off"}</span>
            {recommended && (
              <button type="button" className="quiet" onClick={() => void choose(recommended.id)}>
                Use {recommended.name}, recommended
              </button>
            )}
            <button
              type="button"
              className="plain"
              aria-expanded={open}
              onClick={open ? onClose : onOpen}
            >
              Choose a model
            </button>
          </div>
        )}
        {gone && (
          <p className="field-warn">
            Not listed by {listed?.name ?? "its provider"} any more; calls may fail. Choose another
            model.
          </p>
        )}
        {id && lacksKey && (
          <p className="field-warn">
            There is no key on this device for {kindLabel(providerId as AiProviderKind)}.{" "}
            <Link to="/settings/device/ai-keys">Add one</Link> or choose another model.
          </p>
        )}
        {id && !lacksKey && listed && !listed.ok && (
          <p className="field-warn">
            {listed.name} did not answer with the key on this device:{" "}
            <Link to="/settings/device/ai-keys">check it in AI keys</Link>.
          </p>
        )}
        {saving.error && <p className="field-error">{saving.error}</p>}
        <p className="task-actions">
          <Saved at={saving.savedAt} />
          {id && (
            <>
              <button type="button" className="plain" onClick={open ? onClose : onOpen}>
                Change
              </button>
              <ActionButton
                type="button"
                className="quiet"
                disabled={trying.busy}
                onClick={() => void tryIt()}
              >
                {trying.busy ? "Trying…" : "Try it"}
              </ActionButton>
              <button type="button" className="plain danger" onClick={() => void choose(null)}>
                {borrows ? "Use Lore conversations" : "Turn off"}
              </button>
            </>
          )}
        </p>
        {trying.error && <p className="field-error">{trying.error}</p>}
        {tried && (
          <div className={tried.ok ? "field-ok" : "field-error"} role="status">
            <p>{tried.text}</p>
            {tried.image && (
              <img src={tried.image} alt="The test picture" className="task-test-picture" />
            )}
          </div>
        )}
        {task === "extraction" && (
          <label className="check">
            <input
              type="checkbox"
              checked={ai.proposeOnPublish}
              onChange={(e) =>
                void publishSave
                  .run(() => api.saveAi({ proposeOnPublish: e.target.checked }))
                  .then(() => reload())
              }
            />
            <span>
              Propose fields for the entries of each publish <Saved at={publishSave.savedAt} />
            </span>
          </label>
        )}
        {publishSave.error && <p className="field-error">{publishSave.error}</p>}
      </div>
      {task === "art" && <ArtStyles />}
      {open && (
        <div className="task-picker">
          <ModelPicker
            task={task}
            title={title}
            catalog={catalog}
            loading={catalogState.loading}
            error={catalogState.error}
            onRetry={catalogState.retry}
            current={id}
            sheet={!wide}
            onChoose={(m) => void choose(m.id)}
            onPrice={async (m: CatalogModel, p: Price) => {
              await api.savePrices({ [m.id]: p });
              catalogState.retry();
              await choose(m.id);
            }}
            onTry={
              task === "art"
                ? null
                : async (typed) => {
                    const full = typed.includes(":")
                      ? typed
                      : `${catalog?.providers[0]?.id ?? "openrouter"}:${typed}`;
                    const r = await api
                      .testAi({ task, model: full })
                      .catch((err: unknown) => ({ ok: false, message: message(err), costUsd: 0 }));
                    if (r.ok) await choose(full);
                    else setTried({ ok: false, text: r.message });
                    return r.ok;
                  }
            }
            onClose={onClose}
          />
        </div>
      )}
    </li>
  );
}

const VOICE_PROVIDERS: Record<VoiceProvider, string> = {
  google: "Google",
  openai: "OpenAI",
  xai: "xAI",
};
const perMinute = (usd: number) => `about ${Math.round(usd * 100)}¢ a minute`;

/**
 * Stage 66: the live voice model for talking out loud with characters. Only Google, OpenAI and xAI
 * have one, so it is a short list of its own, not the model picker; with no choice, Frontier uses
 * the suggestion for a provider this device has a key for.
 */
function VoiceRow() {
  const { settings, reload } = useSettingsData();
  const { keys } = useDeviceKeys();
  const saving = useAutoSave();
  const [open, setOpen] = useState(false);
  if (!settings) return null;
  const chosen = voiceModel(settings.ai.voiceModel);
  const inUse = voiceModelFor(settings.ai.voiceModel, (k) => Boolean(keys[k]));
  const anyVoiceKey = VoiceProvider.options.some((k) => keys[k]);

  async function choose(id: string | null) {
    setOpen(false);
    if (await saving.run(() => api.saveAi({ voiceModel: id }))) await reload();
  }

  return (
    <li className="task-row" id="task-voice">
      <div className="task-label">
        <strong>Voice conversations</strong>
        <small>Talking out loud with a character. Needs a live voice model.</small>
      </div>
      <div className="task-choice">
        {inUse ? (
          <button
            type="button"
            className="model-chip-button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            aria-label={`Model for voice conversations: ${inUse.name}. Change`}
          >
            <span className="model-chip">
              <ProviderMark kind={inUse.provider} size="sm" />
              <span className="model-chip-name">{inUse.name}</span>
              <span className="muted small">{VOICE_PROVIDERS[inUse.provider]}</span>
              <span className="model-chip-right">
                {chosen
                  ? perMinute(inUse.usdPerMinute)
                  : `Suggested · ${perMinute(inUse.usdPerMinute)}`}
              </span>
            </span>
          </button>
        ) : (
          <p className="muted">
            Needs a Google, OpenAI or xAI key. OpenRouter can&apos;t do live voice.{" "}
            <Link to="/settings/device/ai-keys">Add a key</Link>
          </p>
        )}
        {chosen && !keys[chosen.provider] && (
          <p className="field-warn">
            There is no key on this device for {VOICE_PROVIDERS[chosen.provider]}, so calls use{" "}
            {inUse ? inUse.name : "nothing"} here.{" "}
            <Link to="/settings/device/ai-keys">Add one</Link> or choose another model.
          </p>
        )}
        {saving.error && <p className="field-error">{saving.error}</p>}
        <p className="task-actions">
          <Saved at={saving.savedAt} />
          {anyVoiceKey && (
            <button type="button" className="plain" onClick={() => setOpen(!open)}>
              {open ? "Close" : "Change"}
            </button>
          )}
          {chosen && (
            <button type="button" className="plain" onClick={() => void choose(null)}>
              Use the suggestion
            </button>
          )}
        </p>
        {open && (
          <ul className="voice-models" role="listbox" aria-label="Voice model">
            {VoiceProvider.options.map((kind) => (
              <li key={kind} role="presentation">
                <p className="voice-models-group">{VOICE_PROVIDERS[kind]}</p>
                <ul role="presentation">
                  {VOICE_MODELS.filter((m) => m.provider === kind).map((m) => (
                    <li key={m.id} role="presentation">
                      <button
                        type="button"
                        role="option"
                        aria-selected={inUse?.id === m.id}
                        disabled={!keys[kind]}
                        onClick={() => void choose(m.id)}
                      >
                        <span>
                          {m.name}
                          <small>{m.note}</small>
                        </span>
                        <em>
                          {keys[kind]
                            ? perMinute(m.usdPerMinute)
                            : `add a ${VOICE_PROVIDERS[kind]} key`}
                        </em>
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
            <li role="presentation">
              <p className="voice-models-group">OpenRouter</p>
              <p className="muted small voice-models-none">No live voice models</p>
            </li>
          </ul>
        )}
        <p className="muted small">
          Costs are estimates from each provider&apos;s published prices. Your voice goes straight
          from this browser to the provider, never through Frontier.
        </p>
      </div>
    </li>
  );
}

export function Models() {
  const { settings } = useSettingsData();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const asked = /\/settings\/you\/ai-models\/(extraction|conversation|characters|art)$/.exec(
    pathname,
  )?.[1] as AiTaskName | undefined;
  const [catalog, setCatalog] = useState<ModelsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    try {
      setCatalog(await api.models(refresh ? { refresh: true } : {}));
      setError(null);
    } catch (err) {
      setError(message(err));
    } finally {
      setLoading(false);
    }
  }, []);
  // The lists are of the providers this device has keys for: read again when the keys change.
  const { keys } = useDeviceKeys();
  const keysSeen = JSON.stringify(keys);
  useEffect(() => void load(tick > 0), [load, tick, keysSeen]);

  // A deep link to a task scrolls to it with its picker open.
  useEffect(() => {
    if (asked) document.getElementById(`task-${asked}`)?.scrollIntoView({ block: "start" });
  }, [asked]);

  if (!settings) return null;
  const failing = catalog?.providers.filter((p) => !p.ok) ?? [];
  return (
    <section className="settings-block">
      <p className="muted">
        Each task uses one model, from any provider you have a key for on this device. A choice is
        saved as you make it.
      </p>
      {failing.map((p) => (
        <p key={p.id} className="field-warn">
          {p.error}{" "}
          <button type="button" className="plain" onClick={() => setTick(tick + 1)}>
            Retry
          </button>
        </p>
      ))}
      <ul className="task-list">
        {TASKS.map((t) => (
          <TaskRow
            key={t.task}
            {...t}
            catalog={catalog}
            catalogState={{ loading, error, retry: () => setTick((n) => n + 1) }}
            open={asked === t.task}
            onOpen={() =>
              navigate(`/settings/you/ai-models/${t.task}`, { replace: asked !== undefined })
            }
            onClose={() => navigate("/settings/you/ai-models", { replace: true })}
          />
        ))}
        <VoiceRow />
      </ul>
    </section>
  );
}
