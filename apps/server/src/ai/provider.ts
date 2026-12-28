/**
 * The one place that calls the AI providers. Every call is written to the cost log afterwards,
 * whether it worked or not. Which provider answers is read from the model id
 * ("anthropic:claude-…"); the wire formats are in `providers/`. The key a call uses is the one the
 * request carries from the person's own device (`keyring.ts`); none is kept here.
 */
import { AI_PROVIDER_KINDS, splitModelId, type ModelPrice } from "@frontier/schema";
import type { ZodType, ZodTypeDef } from "zod";
import { ApiError } from "../errors.js";
import type { SettingsStore } from "../state/settings.js";
import { Connections, type ConnectionsConfig, type ResolvedProvider } from "./connections.js";
import { costOf } from "./cost.js";
import { type AiLog, type LogViewer, monthOf } from "./log.js";
import { requestPerson } from "./keyring.js";
import type { ModelCatalogue } from "./models.js";
import {
  type ChatMessage,
  type ChatRequest,
  type ChatResult,
  type ImageInput,
  type ImageRequest,
  type ProviderAdapter,
  ProviderError,
  type Reasoning,
  type StreamEvent,
  type ToolSpec,
  type Usage,
  isCutOff,
} from "./providers/index.js";

export type { Reasoning, StreamEvent, ToolSpec, ChatMessage } from "./providers/index.js";

export type AiTask = "extraction" | "conversation" | "characters" | "art";

/** The model a task uses: its own, or for character chats the conversation model when none. */
export const modelFor = (
  models: {
    extraction: string | null;
    conversation: string | null;
    characters?: string | null;
    art: string | null;
  },
  task: AiTask,
): string | null =>
  task === "characters" ? (models.characters ?? models.conversation) : models[task];

export interface AnswerSchema<T> {
  name: string;
  /** The JSON Schema sent to the provider. */
  json: Record<string, unknown>;
  /** Checks the answer that came back. */
  check: ZodType<T, ZodTypeDef, unknown>;
}

export interface CompleteInput<T> {
  task: AiTask;
  system: string;
  user: string;
  schema: AnswerSchema<T>;
  /** The entry the call is about, for the log. */
  entry?: string;
  /** Pictures sent with the question, for a model that reads them. */
  images?: ImageInput[];
  /** Overrides the model set for the task. A bare id is OpenRouter's. */
  model?: string;
  /**
   * The room for the answer itself. A model that thinks first spends the same limit on its
   * thinking, so the provider is given this plus `THINKING_ROOM`.
   */
  maxTokens?: number;
  /** How long to wait for the provider; one minute when not given. */
  timeoutMs?: number;
  /** Whether a call that timed out is sent again. A timed-out call may still have been billed. */
  retryOnTimeout?: boolean;
  /**
   * When given, the answer is streamed: each piece of the model's reasoning, and of the answer as
   * it is written, is passed here as it arrives. The reasoning of models that reason is asked for.
   * `again` comes alone when a failed call is sent again: what came before it is void.
   */
  onStream?: (piece: { reasoning?: string; content?: string; again?: true }) => void;
  /** Stops the call, as the author's Stop button does. A stopped call is not sent again. */
  signal?: AbortSignal;
  /** How much the model thinks first, where it can; brief ("low") when not given. */
  reasoning?: Reasoning;
}

/** Where failed calls are written, so the server's own log says why an AI call failed. */
export interface AiWarnLog {
  warn(details: object, message: string): void;
}

/**
 * The tokens a reasoning model may think with, on top of the answer's own room. Providers count
 * thinking in the same limit, so a tight limit cut answers off midway. Thinking is asked to be
 * brief, so this is rarely used up, and what is not used is not billed.
 */
export const THINKING_ROOM = 8000;
/** Said when the answer stopped at the token limit before it was whole. */
export const CUT_OFF =
  "The model ran out of room before finishing its answer. Try again, or choose another model on the settings page.";
/** Said in the log of a call the author stopped. */
const STOPPED = "Stopped by the author.";

/** A streamed call. The text comes as it is written; with a schema it is the answer's JSON. */
export interface StreamInput {
  task: AiTask;
  system: string;
  /** The question; or give the whole conversation in `messages`. */
  user?: string;
  messages?: ChatMessage[];
  schema?: { name: string; json: Record<string, unknown> };
  tools?: ToolSpec[];
  entry?: string;
  model?: string;
  maxTokens?: number;
  /** For the whole stream; five minutes when not given. */
  timeoutMs?: number;
  signal?: AbortSignal;
  reasoning?: Reasoning;
}

export interface AiProviderDeps {
  config: ConnectionsConfig;
  settings: SettingsStore;
  log: AiLog;
  fetch?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  /** Shared with the settings routes; made here when not given. */
  connections?: Connections;
  /** For the prices that turn tokens into an estimated cost. */
  catalog?: ModelCatalogue;
}

interface Target {
  /** Provider-qualified. */
  id: string;
  provider: ResolvedProvider;
  model: string;
  adapter: ProviderAdapter;
  /**
   * Who the call is for and the prices they entered, taken when the call starts. The request's
   * holder is emptied when the client disconnects, which can be before the call is recorded; the
   * record still belongs to this person and is priced with their settings.
   */
  person: string | null;
  prices: Record<string, ModelPrice>;
}

/**
 * What a provider's failure becomes for the person: a key the provider turned away (401 or 403) is
 * named as such, with the provider, so the web app can ask for a new key in place.
 */
function failure(e: ProviderError, t: { provider: ResolvedProvider }): ApiError {
  if (e.opts.status === 401 || e.opts.status === 403) {
    return new ApiError(
      "ai_key_rejected",
      `${t.provider.name} did not accept the key on this device. Add a working key under AI keys.`,
      { provider: t.provider.kind, href: "/settings/ai/keys" },
    );
  }
  return new ApiError("ai_failed", e.message);
}

/** The error that tells the web app to ask this device for a key (it shows the field in place). */
export function keyMissing(kind: string): ApiError {
  const label = AI_PROVIDER_KINDS[kind as keyof typeof AI_PROVIDER_KINDS]?.label ?? kind;
  return new ApiError(
    "ai_key_missing",
    `No key on this device for ${label}. Add one under AI keys.`,
    {
      provider: kind,
      href: "/settings/ai/keys",
    },
  );
}

export class AiProvider {
  readonly connections: Connections;
  private readonly now: () => Date;
  private catalog: ModelCatalogue | null;
  private warnLog: AiWarnLog | null = null;

  constructor(private readonly d: AiProviderDeps) {
    this.now = d.now ?? (() => new Date());
    this.connections =
      d.connections ??
      new Connections({ config: d.config, ...(d.fetch ? { fetch: d.fetch } : {}) });
    this.catalog = d.catalog ?? null;
  }

  /** Failed calls are written to this log as well as to the cost log. */
  logFailuresTo(log: AiWarnLog): void {
    this.warnLog = log;
  }

  private warn(task: AiTask, model: string, error: string, entry?: string): void {
    this.warnLog?.warn({ task, model, entry: entry ?? null, error }, "AI call failed");
  }

  /**
   * Stage 66: writes a live voice call to the cost log. The browser talks to the provider itself,
   * so the cost is estimated from the call's length and the model's price a minute.
   */
  async logVoiceCall(call: {
    model: string;
    provider: string;
    usd: number;
    seconds: number;
    entry: string;
  }): Promise<void> {
    const person = requestPerson();
    await this.d.log.append({
      at: this.now().toISOString(),
      task: "voice",
      model: call.model,
      provider: call.provider,
      ...(person ? { person } : {}),
      promptTokens: 0,
      completionTokens: 0,
      costUsd: Math.round(call.usd * 1e6) / 1e6,
      costKind: "estimated",
      entry: call.entry,
      ok: true,
    });
  }

  /** Lets the catalogue, made after the provider, lend its prices. */
  useCatalog(catalog: ModelCatalogue): void {
    this.catalog = catalog;
  }

  /**
   * What the person making this request has spent this month, in US dollars. There is no cap: each
   * person pays their provider. Without a person (a task outside a request) it is everyone's.
   */
  async spending(viewer?: LogViewer): Promise<{ spentUsd: number }> {
    const month = monthOf(this.now());
    const person = requestPerson();
    const who = viewer ?? (person ? { id: person, admin: false } : null);
    return { spentUsd: who ? await this.d.log.spentBy(month, who) : await this.d.log.spent(month) };
  }

  /** The prices of the model chosen for a task, to estimate a call before it is made. */
  async priceForTask(task: AiTask): Promise<ModelPrice | null> {
    const chosen = modelFor((await this.d.settings.current()).ai.models, task);
    if (!chosen) return null;
    const { provider, model } = splitModelId(chosen);
    return this.priceOf(`${provider}:${model}`);
  }

  /** Whether a model is chosen for a task. Whether this device has the key for it shows on use. */
  async modelChosen(task: AiTask): Promise<boolean> {
    return Boolean(modelFor((await this.d.settings.current()).ai.models, task));
  }

  /**
   * Whether the model chosen for a task reads pictures, as its provider's list says: null when
   * the list does not say, or no model is chosen.
   */
  async readsPictures(task: AiTask): Promise<boolean | null> {
    const chosen = modelFor((await this.d.settings.current()).ai.models, task);
    if (!chosen) return null;
    const { provider, model } = splitModelId(chosen);
    const listed = await this.catalog?.find(`${provider}:${model}`);
    return listed?.abilities.imagesIn ?? null;
  }

  /** Says why a task cannot run for this request, if it cannot: no model, or no key on the device. */
  async assertCanRun(task: AiTask, what = "this task"): Promise<void> {
    await this.target(task, undefined, what);
  }

  /**
   * The model chosen for a task, or the reason there is none. A person with no key at all is told
   * about keys first, with the field to add one, since a model cannot be tried without one.
   */
  async chosenModel(task: AiTask, what: string): Promise<string> {
    const chosen = modelFor((await this.d.settings.current()).ai.models, task);
    if (chosen) return chosen;
    if (this.connections.list().length === 0) throw keyMissing("openrouter");
    throw new ApiError(
      "ai_off",
      `No model is chosen for ${what}. Choose one on the settings page.`,
      {
        href: `/settings/ai/models/${task}`,
      },
    );
  }

  /** The provider and model a call goes to, or the reason it cannot be made. */
  private async target(task: AiTask, override: string | undefined, what: string): Promise<Target> {
    const chosen = override ?? (await this.chosenModel(task, what));
    const { provider: id, model } = splitModelId(chosen);
    const provider = this.connections.get(id);
    if (!provider) {
      if (this.connections.known(id)) throw keyMissing(id);
      throw new ApiError(
        "ai_off",
        `The model chosen for ${what} is from ${id}, which Frontier cannot call. Choose another model on the settings page.`,
        { href: `/settings/ai/models/${task}` },
      );
    }
    return {
      id: `${id}:${model}`,
      provider,
      model,
      adapter: this.connections.adapter(provider),
      person: requestPerson(),
      prices: (await this.d.settings.current()).ai.modelPrices,
    };
  }

  /** Prices to estimate a cost with: the author's, else the provider's list. */
  private async priceOf(
    id: string,
    prices?: Record<string, ModelPrice>,
  ): Promise<ModelPrice | null> {
    const own = (prices ?? (await this.d.settings.current()).ai.modelPrices)[id];
    if (own) return own;
    const listed = await this.catalog?.find(id);
    return listed && listed.promptPrice !== null && listed.completionPrice !== null
      ? { promptPrice: listed.promptPrice, completionPrice: listed.completionPrice }
      : null;
  }

  private async record(
    task: AiTask,
    t: Target,
    usage: Usage | undefined,
    entry: string | undefined,
    error: string | undefined,
  ): Promise<number> {
    const u = usage ?? { promptTokens: 0, completionTokens: 0, costUsd: null };
    // A call that never reached the provider used nothing.
    const reached = usage !== undefined;
    const used = u.promptTokens > 0 || u.completionTokens > 0;
    const { costUsd, costKind } = reached
      ? costOf(u, u.costUsd === null && used ? await this.priceOf(t.id, t.prices) : null)
      : { costUsd: 0, costKind: "reported" as const };
    await this.d.log.append({
      at: this.now().toISOString(),
      task,
      model: t.id,
      provider: t.provider.id,
      ...(t.person ? { person: t.person } : {}),
      promptTokens: u.promptTokens,
      completionTokens: u.completionTokens,
      costUsd,
      costKind,
      entry: entry ?? null,
      ok: error === undefined,
      ...(error ? { error } : {}),
    });
    return costUsd;
  }

  private signal(timeoutMs: number, signal: AbortSignal | undefined): AbortSignal {
    const timeout = AbortSignal.timeout(timeoutMs);
    return signal ? AbortSignal.any([timeout, signal]) : timeout;
  }

  /** The request for an adapter: brief thinking by default, with room for it. */
  private request(
    t: Target,
    input: {
      system: string;
      messages: ChatMessage[];
      schema?: { name: string; json: Record<string, unknown> } | undefined;
      tools?: ToolSpec[] | undefined;
      maxTokens?: number | undefined;
      reasoning?: Reasoning | undefined;
    },
    signal: AbortSignal,
    showReasoning: boolean,
  ): ChatRequest {
    return {
      model: t.model,
      system: input.system,
      messages: input.messages,
      ...(input.schema ? { schema: input.schema } : {}),
      ...(input.tools ? { tools: input.tools } : {}),
      ...(input.maxTokens ? { maxTokens: input.maxTokens + THINKING_ROOM } : {}),
      reasoning: input.reasoning ?? "low",
      showReasoning,
      signal,
    };
  }

  /**
   * One request: whole, or streamed piece by piece to `onStream` when given. Logged either way,
   * and written to the warn log when it failed for any reason but the author's Stop.
   */
  private async attempt(
    task: AiTask,
    t: Target,
    req: ChatRequest,
    entry: string | undefined,
    onStream: CompleteInput<unknown>["onStream"],
    stopper: AbortSignal | undefined,
  ): Promise<ChatResult | ProviderError> {
    try {
      // Stopped before it was sent: nothing goes out.
      if (stopper?.aborted) throw new ProviderError(STOPPED, false, { aborted: true });
      let result: ChatResult;
      if (onStream && t.adapter.stream) {
        let text = "";
        let reasoning = "";
        let usage: Usage = { promptTokens: 0, completionTokens: 0, costUsd: null };
        let finishReason: string | null = null;
        const toolCalls: ChatResult["toolCalls"] = [];
        for await (const e of t.adapter.stream(req)) {
          if (e.type === "text") {
            text += e.text;
            onStream({ content: e.text });
          } else if (e.type === "reasoning") {
            reasoning += e.text;
            onStream({ reasoning: e.text });
          } else if (e.type === "tool_call") {
            toolCalls.push(e.call);
          } else {
            usage = e.usage;
            finishReason = e.finishReason;
          }
        }
        if (text === "" && toolCalls.length === 0 && !isCutOff(finishReason)) {
          throw new ProviderError("The AI provider sent an empty answer.", false, { usage });
        }
        result = { text, reasoning, toolCalls, usage, finishReason };
      } else {
        result = await t.adapter.complete(req);
        if (onStream && result.reasoning) onStream({ reasoning: result.reasoning });
        if (onStream && result.text) onStream({ content: result.text });
      }
      if (isCutOff(result.finishReason) && result.text.trim() === "") {
        throw new ProviderError(CUT_OFF, false, { usage: result.usage });
      }
      await this.record(task, t, result.usage, entry, undefined);
      return result;
    } catch (err) {
      let e =
        err instanceof ProviderError
          ? err
          : new ProviderError("The AI provider did not answer.", false);
      // The author's Stop, as opposed to the time running out.
      if (stopper?.aborted && !e.timedOut) {
        e = new ProviderError(STOPPED, false, {
          aborted: true,
          ...(e.opts.usage ? { usage: e.opts.usage } : {}),
        });
      }
      await this.record(task, t, e.opts.usage, entry, e.aborted ? STOPPED : e.message);
      if (!e.aborted) this.warn(task, t.id, e.message, entry);
      return e;
    }
  }

  async complete<T>(input: CompleteInput<T>): Promise<T> {
    const t = await this.target(input.task, input.model, "this task");

    const send = () => {
      const timeout = AbortSignal.timeout(input.timeoutMs ?? this.d.timeoutMs ?? 60_000);
      const signal = input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
      const req = this.request(
        t,
        {
          system: input.system,
          messages: [
            {
              role: "user",
              content: input.user,
              ...(input.images?.length ? { images: input.images } : {}),
            },
          ],
          schema: { name: input.schema.name, json: input.schema.json },
          maxTokens: input.maxTokens,
          reasoning: input.reasoning,
        },
        signal,
        input.onStream !== undefined,
      );
      return this.attempt(input.task, t, req, input.entry, input.onStream, input.signal);
    };

    let result = await send();
    if (
      result instanceof ProviderError &&
      result.retry &&
      !result.aborted &&
      !(result.timedOut && input.retryOnTimeout === false) &&
      !input.signal?.aborted
    ) {
      input.onStream?.({ again: true });
      result = await send();
    }
    if (result instanceof ProviderError) {
      if (result.aborted) throw new ApiError("ai_stopped", "Stopped.");
      throw failure(result, t);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(result.text);
    } catch {
      parsed = undefined;
    }
    const checked = input.schema.check.safeParse(parsed);
    if (!checked.success) {
      const problem = isCutOff(result.finishReason)
        ? CUT_OFF
        : "The model's answer did not have the form that was asked for.";
      this.warn(input.task, t.id, problem, input.entry);
      throw new ApiError("ai_bad_answer", problem);
    }
    return checked.data;
  }

  /**
   * A call whose answer comes as it is written: text, thinking and tool calls, then `done`. The
   * call is logged after, when the stream ends, fails or is left.
   * Not sent twice. Throws ApiError ("ai_off", "ai_key_missing", "ai_failed", "ai_stopped")
   * before or while streaming. Providers that cannot stream answer in one piece.
   */
  async *stream(input: StreamInput): AsyncGenerator<StreamEvent> {
    const t = await this.target(input.task, input.model, "this task");
    const timeout = AbortSignal.timeout(input.timeoutMs ?? 300_000);
    const signal = input.signal ? AbortSignal.any([timeout, input.signal]) : timeout;
    const req = this.request(
      t,
      {
        system: input.system,
        messages: input.messages ?? [{ role: "user", content: input.user ?? "" }],
        schema: input.schema,
        tools: input.tools,
        maxTokens: input.maxTokens,
        reasoning: input.reasoning,
      },
      signal,
      true,
    );
    let usage: Usage | undefined;
    let error: string | undefined = "The stream was left before it ended.";
    let stopped = false;
    try {
      if (t.adapter.stream) {
        for await (const event of t.adapter.stream(req)) {
          if (event.type === "done") usage = event.usage;
          yield event;
        }
      } else {
        const r = await t.adapter.complete(req);
        usage = r.usage;
        if (r.reasoning) yield { type: "reasoning", text: r.reasoning };
        if (r.text) yield { type: "text", text: r.text };
        for (const call of r.toolCalls) yield { type: "tool_call", call };
        yield { type: "done", usage: r.usage, finishReason: r.finishReason };
      }
      error = undefined;
    } catch (err) {
      const e =
        err instanceof ProviderError
          ? err
          : new ProviderError("The AI provider did not answer.", false);
      usage = e.opts.usage ?? usage;
      stopped = e.aborted || (input.signal?.aborted === true && !e.timedOut);
      error = stopped ? STOPPED : e.message;
      if (stopped) throw new ApiError("ai_stopped", "Stopped.");
      this.warn(input.task, t.id, e.message, input.entry);
      throw failure(e, t);
    } finally {
      await this.record(input.task, t, usage, input.entry, error);
    }
  }

  /**
   * One picture made from a description, as PNG or JPEG bytes. Logged like every call. Not sent twice: a picture that timed out may still be billed.
   */
  async image(
    prompt: string,
    entry?: string,
    aspect?: ImageRequest["aspect"],
  ): Promise<{ bytes: Buffer; costUsd: number }> {
    const t = await this.target("art", undefined, "concept art");
    if (!t.adapter.image) {
      throw new ApiError(
        "ai_failed",
        `${t.provider.name} makes no pictures. Choose an image model for concept art.`,
      );
    }
    try {
      const r = await t.adapter.image({
        model: t.model,
        prompt,
        ...(aspect ? { aspect } : {}),
        signal: AbortSignal.timeout(180_000),
      });
      const costUsd = await this.record("art", t, r.usage, entry, undefined);
      return { bytes: r.bytes, costUsd };
    } catch (err) {
      const e =
        err instanceof ProviderError
          ? err.timedOut
            ? new ProviderError("The image model did not answer in time.", false, err.opts)
            : err
          : new ProviderError("No picture came back.", false);
      await this.record("art", t, e.opts.usage, entry, e.message);
      this.warn("art", t.id, e.message, entry);
      throw failure(e, t);
    }
  }
}
