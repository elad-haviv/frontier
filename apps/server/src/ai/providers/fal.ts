/**
 * fal.ai: a host of picture models from many makers, used for concept art only. Each model is its
 * own endpoint with its own input form, so what a model takes (a ratio, a size, how many) is read
 * from the form fal publishes for it. Running a model is on fal.run; the lists are on api.fal.ai.
 */
import { noUsage, num, readJson, refused, saidIn, send } from "./http.js";
import {
  type ChatResult,
  type Connection,
  type ImageRequest,
  type ImageResult,
  type ListedModel,
  type ProviderAdapter,
  ProviderError,
  type Usage,
} from "./types.js";

const PLATFORM = "https://api.fal.ai/v1";
/** The size of the pages asked for; prices are given for at most 50 models at a time. */
const PAGE = 50;
/** Far more than fal has text-to-image models: only a stop for a list that never ends. */
const MAX_PAGES = 30;
const FORM_TTL = 60 * 60 * 1000;
/** A model any key can ask the price of, to check a key without paying. */
const PRICED_MODEL = "fal-ai/flux/dev";

/** About one megapixel in each shape, which every size-taking model accepts and few charge more for. */
const PIXELS = {
  "1:1": { width: 1024, height: 1024 },
  "3:2": { width: 1248, height: 832 },
  "2:3": { width: 832, height: 1248 },
} as const;
/** fal's named sizes nearest each shape, for models that take no other. */
const NAMED = {
  "1:1": ["square_hd", "square"],
  "3:2": ["landscape_4_3", "landscape_16_9"],
  "2:3": ["portrait_4_3", "portrait_16_9"],
} as const;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);

/** One input of a model: the values it names, and whether it also takes a width and a height. */
interface Input {
  values: string[];
  pixels: boolean;
}
type Form = Map<string, Input>;

/** The inputs in a model's OpenAPI document, or null when it holds none. */
export function formOf(openapi: unknown): Form | null {
  const doc = obj(openapi);
  const schemas = obj(obj(doc.components).schemas);
  /** A schema and everything it may be instead, with references followed. */
  const forms = (v: unknown, depth = 0): Json[] => {
    if (depth > 6) return [];
    const s = obj(v);
    const ref = typeof s.$ref === "string" ? schemas[s.$ref.split("/").pop()!] : undefined;
    return [
      s,
      ...(ref ? forms(ref, depth + 1) : []),
      ...[s.anyOf, s.oneOf, s.allOf].flatMap(list).flatMap((x) => forms(x, depth + 1)),
    ];
  };
  for (const path of Object.values(obj(doc.paths))) {
    const content = obj(obj(obj(obj(path).post).requestBody).content);
    const props = forms(obj(content["application/json"]).schema).flatMap((s) =>
      Object.entries(obj(s.properties)),
    );
    if (props.length === 0) continue;
    return new Map(
      props.map(([name, schema]) => {
        const all = forms(schema);
        return [
          name,
          {
            values: all
              .flatMap((s) => [...list(s.enum), s.const])
              .filter((x): x is string => typeof x === "string"),
            pixels: all.some((s) => "width" in obj(s.properties) && "height" in obj(s.properties)),
          },
        ];
      }),
    );
  }
  return null;
}

/** What is sent for a picture: only inputs the model has, since they differ from one to the next. */
export function falInput(
  prompt: string,
  aspect: ImageRequest["aspect"],
  form: Form | null,
): Record<string, unknown> {
  const body: Record<string, unknown> = { prompt };
  if (!form) return body;
  // Some models make four pictures (and charge for them) unless told otherwise.
  if (form.has("num_images")) body.num_images = 1;
  // The picture comes in the answer, and fal keeps no copy at a public address.
  if (form.has("sync_mode")) body.sync_mode = true;
  if (!aspect) return body;
  const size = form.get("image_size");
  const named = NAMED[aspect].find((n) => size?.values.includes(n));
  if (form.get("aspect_ratio")?.values.includes(aspect)) body.aspect_ratio = aspect;
  else if (size?.pixels) body.image_size = PIXELS[aspect];
  else if (named) body.image_size = named;
  return body;
}

/** fal's own words about a failure: a model's are in `detail`, the lists' in `error`. */
function said(b: Json): string | null {
  if (typeof b.detail === "string") return b.detail;
  const messages = list(b.detail)
    .map((d) => obj(d).msg)
    .filter((m): m is string => typeof m === "string");
  return messages.length > 0 ? messages.join("; ") : saidIn(b);
}

/** Where fal keeps the pictures it makes. Nothing is fetched from any other address. */
function isFalFile(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    /^(?:(?:[a-z0-9-]+\.)*fal\.(?:media|ai|run)|storage\.googleapis\.com)$/.test(url.hostname)
  );
}

interface Price {
  usd: number;
  perImage: boolean;
}

/** Each model's form, kept for an hour. It is public and the same for everyone. */
const kept = new Map<string, { at: number; form: Form }>();

export class FalAdapter implements ProviderAdapter {
  readonly kind = "fal" as const;

  constructor(private readonly c: Connection) {}

  private headers(): Record<string, string> {
    return this.c.key ? { authorization: `Key ${this.c.key}` } : {};
  }

  complete(): Promise<ChatResult> {
    return Promise.reject(
      new ProviderError("fal.ai is used for pictures only. Choose another model for text.", false),
    );
  }

  /** What a model takes, or null when it cannot be learned: then only the description is sent. */
  private async form(model: string, signal: AbortSignal): Promise<Form | null> {
    const have = kept.get(model);
    if (have && Date.now() - have.at < FORM_TTL) return have.form;
    try {
      const query = new URLSearchParams({ endpoint_id: model, expand: "openapi-3.0" });
      // Sent without the key on purpose: with one, fal answers an error in place of the form.
      const res = await send(this.c.fetch, `${PLATFORM}/models?${query}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      });
      const b = await readJson(res);
      const form = res.ok ? formOf(obj(list(b.models)[0]).openapi) : null;
      if (form) kept.set(model, { at: Date.now(), form });
      return form;
    } catch {
      return null;
    }
  }

  /** The prices of up to 50 models for this key's account, by model. */
  private async prices(models: string[], signal: AbortSignal): Promise<Map<string, Price>> {
    const query = new URLSearchParams(models.map((m): [string, string] => ["endpoint_id", m]));
    const res = await send(this.c.fetch, `${PLATFORM}/models/pricing?${query}`, {
      headers: this.headers(),
      signal,
    });
    const b = await readJson(res);
    if (!res.ok) throw refused(res.status, said(b));
    const out = new Map<string, Price>();
    for (const p of list(b.prices).map(obj)) {
      if (typeof p.endpoint_id !== "string" || typeof p.unit_price !== "number") continue;
      if (p.currency !== "USD") continue;
      out.set(p.endpoint_id, {
        usd: p.unit_price,
        perImage: typeof p.unit === "string" && /^images?$/i.test(p.unit),
      });
    }
    return out;
  }

  async image(req: ImageRequest): Promise<ImageResult> {
    const form = await this.form(req.model, req.signal);
    const path = req.model.split("/").map(encodeURIComponent).join("/");
    // Asked for alongside, so that knowing the cost takes no longer; the picture never waits on it.
    const priced = this.prices([req.model], AbortSignal.timeout(15_000)).then(
      (p) => p.get(req.model) ?? null,
      () => null,
    );
    const res = await send(this.c.fetch, `${this.c.baseUrl}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...this.headers() },
      body: JSON.stringify(falInput(req.prompt, req.aspect, form)),
      signal: req.signal,
    });
    const b = await readJson(res);
    if (!res.ok) {
      const words = said(b);
      throw new ProviderError(
        `The image model refused the call (${res.status})${words ? `: ${words}` : "."}`,
        false,
        { status: res.status, usage: noUsage() },
      );
    }
    const usage = this.usage(res.headers.get("x-fal-billable-units"), await priced);
    if (list(b.has_nsfw_concepts)[0] === true) {
      throw new ProviderError(
        "The image model's safety filter blanked the picture. Try other words.",
        false,
        { usage },
      );
    }
    const file = obj(list(b.images)[0] ?? b.image);
    const url = typeof file.url === "string" ? file.url : null;
    if (!url) throw new ProviderError("The image model sent no picture.", false, { usage });
    return { ...(await this.picture(url, usage, req.signal)), usage };
  }

  /** The units fal says it billed, at the account's price for one. */
  private usage(units: string | null, price: Price | null): Usage {
    const billed = units === null || units.trim() === "" ? NaN : Number(units);
    const count = Number.isFinite(billed) ? billed : price?.perImage ? 1 : null;
    if (!price || count === null) return noUsage();
    return { ...noUsage(), costUsd: Math.round(num(count * price.usd) * 1e8) / 1e8 };
  }

  private async picture(
    url: string,
    usage: Usage,
    signal: AbortSignal,
  ): Promise<{ bytes: Buffer; mime: string }> {
    const inline = /^data:([^;,]+);base64,/.exec(url);
    if (inline) {
      return { bytes: Buffer.from(url.slice(inline[0].length), "base64"), mime: inline[1]! };
    }
    const lost = () =>
      new ProviderError("The picture was made but could not be fetched.", false, { usage });
    if (!URL.canParse(url) || !isFalFile(new URL(url))) throw lost();
    try {
      const res = await this.c.fetch(url, { signal, redirect: "error" });
      if (!res.ok) throw lost();
      return {
        bytes: Buffer.from(await res.arrayBuffer()),
        mime: res.headers.get("content-type")?.split(";")[0] ?? "image/png",
      };
    } catch {
      throw lost();
    }
  }

  async listModels(signal: AbortSignal): Promise<ListedModel[]> {
    const pages: { found: Json[]; prices: Promise<Map<string, Price>> }[] = [];
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({
        category: "text-to-image",
        status: "active",
        limit: String(PAGE),
        ...(cursor ? { cursor } : {}),
      });
      const res = await send(this.c.fetch, `${PLATFORM}/models?${query}`, {
        headers: this.headers(),
        signal,
      });
      const b = await readJson(res);
      if (!res.ok) throw refused(res.status, said(b));
      const found = list(b.models)
        .map(obj)
        .filter((m) => typeof m.endpoint_id === "string");
      const prices =
        found.length > 0
          ? this.prices(
              found.map((m) => m.endpoint_id as string),
              signal,
            ).catch((err: unknown) => {
              // The list itself is public, so a bad key shows only here. Else: listed, unpriced.
              if (err instanceof ProviderError && err.opts.status === 401) throw err;
              return new Map<string, Price>();
            })
          : Promise.resolve(new Map<string, Price>());
      // Awaited after the last page; until then a refusal must not count as unhandled.
      prices.catch(() => undefined);
      pages.push({ found, prices });
      cursor =
        b.has_more === true && typeof b.next_cursor === "string" && b.next_cursor !== ""
          ? b.next_cursor
          : null;
    } while (cursor && pages.length < MAX_PAGES);

    const out = new Map<string, ListedModel>();
    for (const { found, prices } of pages) {
      const priced = await prices;
      for (const m of found) {
        const model = m.endpoint_id as string;
        const about = obj(m.metadata);
        const price = priced.get(model);
        out.set(model, {
          model,
          name: typeof about.display_name === "string" ? about.display_name : model,
          description: typeof about.description === "string" ? about.description : null,
          contextLength: null,
          maxOutput: null,
          promptPrice: null,
          completionPrice: null,
          imagePrice: price?.perImage ? price.usd : null,
          abilities: {
            structuredOutput: false,
            imagesIn: false,
            imageOut: true,
            reasoning: false,
            tools: false,
          },
          textOut: false,
        });
      }
    }
    return [...out.values()];
  }

  async testKey(signal: AbortSignal): Promise<void> {
    await this.prices([PRICED_MODEL], signal);
  }
}
