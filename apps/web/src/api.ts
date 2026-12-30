import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import {
  AI_KEYS_HEADER,
  type AiAppsResponse,
  type AiGrants,
  type AiProviderKind,
  type ConnectAnswer,
  type ConnectDecision,
  type ConnectRequestView,
  CLIENT_API,
  type NewPrivateNote,
  type PrivateNote,
  type PrivateNoteChange,
  type PrivateNoteHit,
  type PrivateNoteMove,
  type PrivateNotesResponse,
} from "@frontier/schema";
import type {
  AppearsIn,
  LanguagesResponse,
  NamesInResponse,
  LedgerChange,
  MarginEntry,
  NewLedgerRow,
  NewPart,
  NewWork,
  PartChange,
  Work,
  LookDraft,
  LookSheet,
  LooksResponse,
  LookView,
  SceneParts,
  WorkChange,
  WorkKind,
  WorkOffer,
  WorkPart,
  WorkStanding,
  WorkSummary,
  BoardChange,
  BoardSummary,
  BoardView,
  CardChange,
  GroupChange,
  NewBoard,
  NewTask,
  TaskChange,
  NewCard,
  SessionChange,
} from "@frontier/schema";
import { keysHeaderValue, recordCheck } from "./aiKeys.ts";
import { currentSlug } from "./project.ts";
import { connection } from "./sync/connection.ts";
import { randomId } from "./sync/db.ts";
import type {
  EntryMarksResponse,
  QuestioningSettings,
  QuestionSessionView,
  QuestionsResponse,
  QuestionSubject,
  Sureness,
  Tap,
  PropValue,
  TypeUnreadResponse,
  RelationsResponse,
  AfterPublishResponse,
  AttentionResponse,
  CreateRenameResponse,
  DraftCompareResponse,
  DraftKind,
  DraftVersionsResponse,
  EntryResponse,
  ErrorBody,
  FromHereResponse,
  GraphResponse,
  ModelsResponse,
  AiLogResponse,
  AiTaskName,
  PictureShape,
  PictureTry,
  ArtStylesResponse,
  PicturesResponse,
  PinsResponse,
  QueueResponse,
  QuestionResponse,
  SparkResponse,
  RandomQuery,
  RandomResponse,
  KeyCheckResponse,
  SettingsResponse,
  SessionResponse,
  VoiceProvider,
  VoiceSession,
  VoicesResponse,
  MeResponse,
  InboxResponse,
  AiWorkEvent,
  KeepGoingSettings,
  KeepGoingSettingsRequest,
  CreateProjectRequest,
  ConfirmResponse,
  CreateInviteResponse,
  EmailChangeResponse,
  InvitesResponse,
  JoinedResponse,
  JoinInfo,
  MembersResponse,
  ProjectResponse,
  ProjectRole,
  ProjectsResponse,
  SlugFreeResponse,
  UpdateProjectRequest,
  LibraryFileName,
  LinkItResponse,
  LinkItUndo,
  MapFile,
  MapPreview,
  ChronicleFile,
  SchemaResponse,
  RenameTypesRequest,
  RenameTypesResponse,
  PublishConfirmResponse,
  PublishPlan,
  RemoveMemberResponse,
  StatusSnapshot,
  TreeResponse,
  TypeTableResponse,
  UnpublishedResponse,
  WeekResponse,
  WhatsMissingResponse,
} from "@frontier/schema";

/** An image of the library, as the gallery and the image dialog show it. */
export interface GalleryImage {
  path: string;
  /** In the marker icons' folder. */
  icon: boolean;
  usedBy: { path: string; title: string }[];
  /** Uploaded, and not yet published. */
  unpublished?: boolean;
  /** Its size in pixels, when it could be read. */
  width?: number;
  height?: number;
  /** A rename or delete of one's own waiting to be published; `id` is what undoes it. */
  pending?: { kind: "rename" | "delete"; id: string; to?: string };
}

/** What a file of the Media library is (stage 73). */
export type MediaKind = "image" | "video" | "audio" | "model" | "web";

/** A file of the Media library, as its page shows it. */
export interface MediaItem {
  path: string;
  kind: MediaKind;
  /** The file's name, or for a bundle (a page made from a .zip) its page's name. */
  name: string;
  bytes: number | null;
  width?: number;
  height?: number;
  icon: boolean;
  bundle?: boolean;
  /** A 3D model's still picture, when the server holds one: a mark that changes with the file. */
  still?: string;
  usedBy: { path: string; title: string }[];
  unpublished?: boolean;
  pending?: { kind: "rename" | "delete"; id: string; to?: string };
}

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiFailure";
  }

  /** With `stale_revision`: the id of the draft the server holds for the file. */
  draftId?: string;
  /** Where in the app the problem is put right, such as "/settings/ai/keys". */
  href?: string;
  /** With `ai_key_missing`: the provider whose key this device lacks. */
  provider?: AiProviderKind;
  /** With a dead invite link: the name of the person who made it, to ask for a new one. */
  inviter?: string;
  /** With `already_member`: the address of the project the person is already in. */
  project?: string;
}

/**
 * The one place a project's address is made (stage 31b): `/api/p/<slug>` and then the path the
 * server's route has inside a project (`/entries?path=…`). Everything that belongs to a library
 * goes through here, with the open project's address or the one a queued save belongs to. The
 * server's old unprefixed addresses are for builds from before projects and are never made here
 * (`api.projects.test.ts` checks).
 */
export function projectUrl(path: string, slug: string = requireSlug()): string {
  return `/api/p/${encodeURIComponent(slug)}${path}`;
}

/** The open project's address; a call made with no project open is a mistake in the code. */
export function requireSlug(): string {
  const slug = currentSlug();
  if (slug === null) throw new ApiFailure(0, "no_project", "No project is open.");
  return slug;
}

/** An address of a project's call with its `/api/p/<slug>` taken off: `/api/entries?path=…`. */
export function bareUrl(url: string): string {
  return url.replace(/^\/api\/p\/[^/?]+/, "/api");
}

/** This device, as the save queue knows it; sent with every request once known. */
let device: { id: string; name: string } | null = null;

export function setDevice(known: { id: string; name: string } | null): void {
  device = known;
}

/** Routes that answer without a session, whose answers say nothing about the connection's state. */
// Stage 32: the links in emails (confirm, reset) and "forgot password" answer without a session too,
// so a refusal on one of them is the page's to word, and never opens the login dialog.
const OPEN =
  /^\/api\/(session|login|passkeys\/login\/|join\/|confirm\/|reset\/|forgot-password(?:[/?]|$))/;

/**
 * The requests that can lead to an AI call (stage 31f). Only these carry this device's AI keys,
 * in a header: the server uses them for that one request and never saves them. Anything that
 * needs no key, which is nearly everything, sends none.
 */
const AI_REQUEST =
  /^\/api\/(lore|write|characters|pictures|studio\/works\/[^/?]+\/parts\/[^/?]+\/read|studio\/looks\/(?:draft|scene)|keep-going\/(?:whats-missing|question|spark)|ai\/models|settings\/ai\/test|settings\/art-styles\/sample|proposals\/(fields|job)|types\/[^/?]+\/unread|maps\/[^/?]+\/(discover|generate|read-names|discoveries\/[^/?]+\/art)|comments\/[^/?]+\/work)(?:[/?]|$)/;

export const needsAiKeys = (url: string): boolean => AI_REQUEST.test(bareUrl(url));

/**
 * Every request's headers: the shape of writes this build sends, and, once known, the device and
 * its name URI-encoded, since a header holds only ASCII. A request that can lead to an AI call
 * also carries this device's keys, unless it names the keys itself (a test of one key).
 */
function headers(init: RequestInit | undefined, url: string): Record<string, string> {
  const given = init?.headers as Record<string, string> | undefined;
  const keys = given?.[AI_KEYS_HEADER] === undefined && needsAiKeys(url) ? keysHeaderValue() : null;
  return {
    ...given,
    "frontier-api": String(CLIENT_API),
    ...(device
      ? { "frontier-device": device.id, "frontier-device-name": encodeURIComponent(device.name) }
      : {}),
    ...(keys ? { [AI_KEYS_HEADER]: keys } : {}),
  };
}

const unreachable = () =>
  new ApiFailure(0, "offline", "Can't reach Frontier. Check your connection, then try again.");

/** What a proxy in front of a stopped server answers. Frontier's own 502 and 503 carry its error. */
const GATEWAY = new Set([502, 503, 504]);

const isErrorBody = (body: unknown): body is ErrorBody =>
  typeof (body as ErrorBody | null)?.error?.code === "string";

/**
 * Reads the device can answer when the server cannot (stage 15b, `offline/device.ts`). `read`
 * gives the answer for a GET of `url`, or null when the device has nothing to do with that address.
 * With `direct`, only the server answers, and the device keeps what it says.
 */
export interface ReadThrough {
  read(url: string, network: () => Promise<unknown>, direct: boolean): Promise<unknown> | null;
}

let readThrough: Promise<ReadThrough | null> | null = null;
let direct = false;

/** Puts the device layer in front of every GET; null takes it away, as in tests. */
export function setReadThrough(through: Promise<ReadThrough | null> | null): void {
  readThrough = through;
}

/**
 * Makes the reads started inside `read` go to the server only, as the save queue's and the device
 * keeper's must: a merge or a refresh built on a device answer would build on old text.
 */
export function fromServer<T>(read: () => Promise<T>): Promise<T> {
  direct = true;
  try {
    return read();
  } finally {
    direct = false;
  }
}

/** Which feature a request is for, in the words of "<Feature> runs on your own AI key". */
export function featureOf(address: string): string {
  const url = bareUrl(address);
  if (/^\/api\/keep-going\/question/.test(url)) return "The question of the day";
  if (/^\/api\/keep-going\/whats-missing/.test(url)) return "What's missing here";
  if (/^\/api\/lore\/draft/.test(url)) return "Drafting an entry";
  if (/^\/api\/lore\/[^/]+\/turns/.test(url)) return "Adding to an entry";
  if (/^\/api\/lore\/checks/.test(url)) return "Checking a text";
  if (/^\/api\/studio\/looks/.test(url)) return "Look sheets";
  if (/^\/api\/studio\//.test(url)) return "Reading for continuity";
  if (/^\/api\/lore/.test(url)) return "Ask";
  if (/^\/api\/write/.test(url)) return "Writing help";
  if (/^\/api\/characters/.test(url)) return "Talking with a character";
  if (/\/art$/.test(url)) return "Concept art";
  if (/^\/api\/pictures/.test(url)) return "Pictures for entries";
  if (/^\/api\/maps\/[^/]+\/read-names/.test(url)) return "Reading the lettering";
  if (/^\/api\/maps\//.test(url)) return "Exploring the map";
  if (/^\/api\/comments\//.test(url)) return "Work on it";
  if (/^\/api\/proposals/.test(url)) return "Proposing fields";
  if (/^\/api\/settings\/ai\/test/.test(url)) return "Trying a model";
  if (/^\/api\/settings\/art-styles\/sample/.test(url)) return "A style's sample";
  return "AI help";
}

/** What the app shows when a request needs a key this device lacks, or one the provider refused. */
export interface KeyAsk {
  feature: string;
  /** The provider the request needs, to have it chosen already. */
  provider: AiProviderKind | null;
  /** The key this device holds for that provider was turned away: it needs a new one. */
  rejected?: boolean;
}

let askForKey: ((ask: KeyAsk) => Promise<boolean>) | null = null;

/**
 * Registers what shows the explanation and the field for a key (`AiKeyPrompt`). It resolves true
 * once the key the request needs was kept (for the provider it names, when it names one), and the
 * request is then sent again, as if nothing happened.
 */
export function setKeyPrompt(prompt: ((ask: KeyAsk) => Promise<boolean>) | null): void {
  askForKey = prompt;
}

/**
 * Notes that a provider turned a key away, so the AI keys section and the rail stop saying it
 * works. A key that is not on this device any more is left alone.
 */
function noteRejected(err: unknown): void {
  if (!(err instanceof ApiFailure) || err.code !== "ai_key_rejected" || !err.provider) return;
  recordCheck(err.provider, { at: new Date().toISOString(), ok: false, message: err.message });
}

/** Whether a key was added after `err` said there was none or a bad one, so the request may go again. */
async function keyWasAdded(err: unknown, url: string): Promise<boolean> {
  if (!(err instanceof ApiFailure) || !askForKey) return false;
  if (err.code !== "ai_key_missing" && err.code !== "ai_key_rejected") return false;
  return askForKey({
    feature: featureOf(url),
    provider: err.provider ?? null,
    ...(err.code === "ai_key_rejected" ? { rejected: true } : {}),
  });
}

async function baseCall<T>(url: string, init?: RequestInit, quiet = false): Promise<T> {
  try {
    return await callOnce<T>(url, init);
  } catch (err) {
    noteRejected(err);
    if (!quiet && (await keyWasAdded(err, url))) {
      // Once: a second refusal is the person's to read.
      return callOnce<T>(url, init).catch((again: unknown) => {
        noteRejected(again);
        throw again;
      });
    }
    throw err;
  }
}

async function callOnce<T>(url: string, init?: RequestInit): Promise<T> {
  // Read before the first wait, while `fromServer` still holds.
  const only = direct;
  if (readThrough && (init?.method ?? "GET") === "GET") {
    const through = await readThrough;
    const answer = through?.read(url, () => request(url, init), only);
    if (answer) return answer as Promise<T>;
  }
  return request<T>(url, init);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  const watched = !OPEN.test(url);
  try {
    res = await fetch(url, { credentials: "same-origin", ...init, headers: headers(init, url) });
  } catch {
    // Stopped on purpose, as by a Stop button: the server is not unreachable.
    if (init?.signal?.aborted) throw new ApiFailure(0, "stopped", "Stopped.");
    if (watched) connection.unreachable();
    throw unreachable();
  }
  const read = await res.json().then(
    (body: unknown) => ({ body }),
    () => null,
  );
  if (init?.signal?.aborted) throw new ApiFailure(0, "stopped", "Stopped.");
  // A gateway's page, or a captive portal's, is not the server: as if it could not be reached.
  if (res.ok ? read === null : GATEWAY.has(res.status) && !isErrorBody(read?.body)) {
    if (watched) connection.unreachable();
    throw unreachable();
  }
  if (watched) {
    if (res.status === 401) connection.unauthorised();
    else connection.reached();
  }
  if (res.ok) return read!.body as T;
  const body = isErrorBody(read?.body) ? read.body : null;
  const failure = new ApiFailure(
    res.status,
    body?.error.code ?? "unknown",
    body?.error.message ?? `The server answered with status ${res.status}.`,
  );
  if (body?.error.id) failure.draftId = body.error.id;
  if (body?.error.href) failure.href = body.error.href;
  if (body?.error.provider) failure.provider = body.error.provider as AiProviderKind;
  if (body?.error.inviter) failure.inviter = body.error.inviter;
  // A refusal for want of a role or a project: what the person may do here may have changed.
  if (res.status === 403 && (failure.code === "role_too_low" || failure.code === "no_project")) {
    connection.accessMayHaveChanged();
  }
  if (body?.error.project) failure.project = body.error.project;
  throw failure;
}

/** Splits server-sent events into `{ event, data }`, keeping an unfinished one for the next text. */
export function eventsIn(text: string): {
  events: { event: string; data: string }[];
  rest: string;
} {
  const blocks = text.replace(/\r\n?/g, "\n").split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: { event: string; data: string }[] = [];
  for (const block of blocks) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    // A block of comments only (the keep-alives) has no data.
    if (data.length > 0) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

/**
 * A POST whose answer comes as server-sent events: each is passed to `onEvent` as it arrives, and
 * the `done` event's data is returned. An `error` event, or a refusal before the stream starts, is
 * thrown as an ApiFailure. `signal` stops reading, not the work on the server.
 */
async function baseStreamed<T>(
  url: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await streamedOnce<T>(url, body, onEvent, signal);
  } catch (err) {
    noteRejected(err);
    // A refusal for want of a key, or a key the provider turned away, comes before any event, so
    // asking again repeats nothing.
    if (await keyWasAdded(err, url)) {
      return streamedOnce<T>(url, body, onEvent, signal).catch((again: unknown) => {
        noteRejected(again);
        throw again;
      });
    }
    throw err;
  }
}

async function streamedOnce<T>(
  url: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<T> {
  const lost = () =>
    new ApiFailure(0, "offline", "The connection was lost before the answer came.");
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: headers({ headers: { "content-type": "application/json" } }, url),
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    connection.unreachable();
    throw unreachable();
  }
  if (!(res.headers.get("content-type") ?? "").includes("text/event-stream") || !res.body) {
    const read: unknown = await res.json().catch(() => null);
    if (GATEWAY.has(res.status) && !isErrorBody(read)) {
      connection.unreachable();
      throw unreachable();
    }
    if (res.status === 401) connection.unauthorised();
    else connection.reached();
    const error = isErrorBody(read) ? read.error : null;
    const refused = new ApiFailure(
      res.status,
      error?.code ?? "unknown",
      error?.message ?? `The server answered with status ${res.status}.`,
    );
    if (error?.href) refused.href = error.href;
    if (error?.provider) refused.provider = error.provider as AiProviderKind;
    throw refused;
  }
  connection.reached();

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: { done: T } | null = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? "\n\n" : decoder.decode(value, { stream: true });
      const { events, rest } = eventsIn(buffer);
      buffer = rest;
      for (const e of events) {
        const data: unknown = JSON.parse(e.data);
        if (e.event === "done") result = { done: data as T };
        else if (e.event === "error") {
          const said = data as {
            code?: string;
            message?: string;
            provider?: string;
            href?: string;
          };
          const failure = new ApiFailure(
            200,
            said.code ?? "unknown",
            said.message ?? "The answer could not be made.",
          );
          if (said.href) failure.href = said.href;
          if (said.provider) failure.provider = said.provider as AiProviderKind;
          throw failure;
        } else onEvent(e.event, data);
      }
      if (done) break;
    }
  } catch (err) {
    if (err instanceof ApiFailure || signal?.aborted) throw err;
    throw lost();
  } finally {
    reader.releaseLock();
  }
  if (!result) throw lost();
  return result.done;
}

const baseSend = <T>(method: string, url: string, body?: unknown) =>
  baseCall<T>(url, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });

/**
 * Sends a body that may be large, such as a whole map (stage 59): past `PACK_FROM` characters it
 * goes compressed with gzip, which a map's numbers take well to, where the browser can compress.
 * The server takes up to 32 MB of map, counted unpacked.
 */
async function sendPacked<T>(method: string, url: string, body: unknown): Promise<T> {
  const text = JSON.stringify(body);
  if (text.length < PACK_FROM || typeof CompressionStream === "undefined") {
    return baseCall<T>(url, {
      method,
      headers: { "content-type": "application/json" },
      body: text,
    });
  }
  const packed = await new Response(
    new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")),
  ).arrayBuffer();
  return baseCall<T>(url, {
    method,
    headers: { "content-type": "application/json", "content-encoding": "gzip" },
    body: packed,
  });
}

/** How long a body may be, in characters, before it is sent compressed. */
export const PACK_FROM = 256 * 1024;

const basePost = <T>(url: string, body?: unknown, signal?: AbortSignal) =>
  baseCall<T>(url, {
    method: "POST",
    ...(signal ? { signal } : {}),
    ...(body === undefined
      ? {}
      : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });

/** `?m=<proof>` for the calls of an emailed invitation; nothing for a link copied by hand. */
const proof = (m: string | null | undefined): string => (m ? `?m=${encodeURIComponent(m)}` : "");

/** A device that gets notifications (stage 69), as its owner sees it. */
export interface PushDevice {
  id: string;
  label: string;
  addedAt: string;
  replies: boolean;
  showText: boolean;
}

const serverApi = {
  session: () => baseCall<SessionResponse>("/api/session"),
  // ---- Notifications (stage 69) ---------------------------------------------------------------
  /** The key a browser subscribes with, and the person's devices with notifications on. */
  push: () => baseCall<{ key: string; devices: PushDevice[] }>("/api/push"),
  addPushDevice: (sub: PushSubscriptionJSON, label: string) =>
    basePost<{ device: PushDevice }>("/api/push/devices", { ...sub, label }),
  updatePushDevice: (id: string, change: { replies?: boolean; showText?: boolean }) =>
    baseSend<{ device: PushDevice }>(
      "PATCH",
      `/api/push/devices/${encodeURIComponent(id)}`,
      change,
    ),
  removePushDevice: (id: string) =>
    baseSend<{ ok: true }>("DELETE", `/api/push/devices/${encodeURIComponent(id)}`),
  testPushDevice: (id: string) =>
    basePost<{ ok: true }>(`/api/push/devices/${encodeURIComponent(id)}/test`),
  /** The person logged in, with the ways their account signs in. */
  me: () => baseCall<MeResponse>("/api/me"),
  saveProfile: (profile: { name: string; email: string }) =>
    baseSend<MeResponse>("PUT", "/api/me", profile),
  /** `current` is needed when the account already has a password. */
  setPassword: (password: string, current?: string) =>
    baseSend<{ ok: true }>("PUT", "/api/me/password", {
      password,
      ...(current ? { current } : {}),
    }),
  /** Registers a passkey on this device, under a name the author gives it. */
  addPasskey: async (name: string) => {
    const optionsJSON = await basePost<Parameters<typeof startRegistration>[0]["optionsJSON"]>(
      "/api/passkeys/register/options",
    );
    const response = await startRegistration({ optionsJSON });
    return basePost<{ ok: true }>("/api/passkeys/register/verify", { name, response });
  },
  loginWithPasskey: async () => {
    const optionsJSON = await basePost<Parameters<typeof startAuthentication>[0]["optionsJSON"]>(
      "/api/passkeys/login/options",
    );
    const response = await startAuthentication({ optionsJSON });
    return basePost<{ ok: true }>("/api/passkeys/login/verify", { response });
  },
  /** Takes the linked Google account off the account (the last way in cannot go). */
  unlinkGoogle: () => baseSend<{ ok: true }>("DELETE", "/api/me/google"),
  // ---- AI apps (stage 62): the connector for Claude, ChatGPT and other apps ----------------
  /** The person's connected apps, and the address to paste into an app. */
  aiApps: () => baseCall<AiAppsResponse>("/api/ai-apps"),
  setAiAppAccess: (id: string, grants: AiGrants) =>
    baseSend<AiAppsResponse>("PUT", `/api/ai-apps/${encodeURIComponent(id)}`, { grants }),
  disconnectAiApp: (id: string) =>
    baseSend<AiAppsResponse>("DELETE", `/api/ai-apps/${encodeURIComponent(id)}`),
  /** What the consent page shows for an app's request to connect. */
  connectRequest: (id: string) =>
    baseCall<ConnectRequestView>(`/api/oauth/requests/${encodeURIComponent(id)}`),
  /** Allow (with access per project) or refuse; answers where the browser goes next. */
  decideConnect: (id: string, decision: ConnectDecision) =>
    basePost<ConnectAnswer>(`/api/oauth/requests/${encodeURIComponent(id)}`, decision),
  // ---- Joining a project by an invite link (stage 31c): public, no project is open -----------

  /**
   * What an invite link is for, or why it no longer works (the error carries `inviter`). `m` is
   * the proof from an emailed link (`?m=`): with it the answer holds the address it was sent to.
   * Every call about one invitation carries it, so the server can tell the emailed link from a copy.
   */
  joinInfo: (code: string, m?: string | null) =>
    baseCall<JoinInfo>(`/api/join/${encodeURIComponent(code)}${proof(m)}`),
  /** A new person joins with an email and a password, and is logged in. */
  joinWithPassword: (
    code: string,
    who: { name: string; email: string; password: string },
    m?: string | null,
  ) => basePost<JoinedResponse>(`/api/join/${encodeURIComponent(code)}${proof(m)}`, who),
  /** A new person joins with a passkey made on this device, and is logged in. */
  joinWithPasskey: async (
    code: string,
    who: { name: string; email: string },
    m?: string | null,
  ) => {
    const base = `/api/join/${encodeURIComponent(code)}/passkey`;
    const optionsJSON = await basePost<Parameters<typeof startRegistration>[0]["optionsJSON"]>(
      `${base}/options${proof(m)}`,
      who,
    );
    const response = await startRegistration({ optionsJSON });
    return basePost<JoinedResponse>(`${base}/verify${proof(m)}`, {
      response,
      passkeyName: "This device",
    });
  },
  /** A person who is logged in takes the invitation into their own account. */
  /** Joins with the Google profile waiting in this browser's session: the click on "Join as … with Google". */
  joinWithGoogle: (code: string) =>
    basePost<JoinedResponse>(`/api/join/${encodeURIComponent(code)}/google`, {}),
  /** Drops that waiting profile ("Not you?"); nothing was made. */
  dropGoogleJoin: (code: string) =>
    baseSend<{ ok: true }>("DELETE", `/api/join/${encodeURIComponent(code)}/google`),
  acceptInvite: (code: string, m?: string | null) =>
    basePost<JoinedResponse>(`/api/join/${encodeURIComponent(code)}/accept${proof(m)}`),
  // ---- Email (stage 32) -----------------------------------------------------------------------

  /**
   * Asks to change the address. The current password is sent when the account has one that works;
   * without one the server asks for a login from the last few minutes (`recent_login_needed`).
   */
  changeEmail: (email: string, password?: string) =>
    basePost<EmailChangeResponse>("/api/me/email", { email, ...(password ? { password } : {}) }),
  /** Takes back a change of address that waits for its link. */
  cancelEmailChange: () => baseSend<{ ok: true }>("DELETE", "/api/me/email/pending"),
  /** Sends the confirm link again (to the new address while a change waits). */
  resendEmail: () => basePost<EmailChangeResponse>("/api/me/email/resend"),
  /** Opens a confirm link: once, when its page loads. Never starts or changes a session. */
  confirmEmail: (code: string) =>
    basePost<ConfirmResponse>(`/api/confirm/${encodeURIComponent(code)}`),
  /** Asks for a reset link. The answer is the same for every address that is well formed. */
  forgotPassword: (email: string) => basePost<{ ok: true }>("/api/forgot-password", { email }),
  /** Whether a reset link still works (410 `link_invalid` when it does not). */
  checkReset: (code: string) =>
    baseCall<{ ok: true }>(`/api/reset/${encodeURIComponent(code)}`, { cache: "no-store" }),
  /** Sets the new password through a reset link: nobody is logged in by it. */
  resetPassword: (code: string, password: string) =>
    basePost<{ ok: true }>(`/api/reset/${encodeURIComponent(code)}`, { password }),
  removePasskey: (id: string) =>
    baseSend<{ ok: true }>("DELETE", `/api/passkeys/${encodeURIComponent(id)}`),
  passwordOff: (off: boolean) =>
    baseSend<{ ok: true }>("PUT", "/api/settings/password-off", { off }),
  login: (email: string, password: string) =>
    basePost<{ ok: true }>("/api/login", { email, password }),
  logout: () => basePost<{ ok: true }>("/api/logout"),
  settings: () => baseCall<SettingsResponse>("/api/settings"),
  saveAi: (body: {
    models?: { extraction?: string | null; conversation?: string | null; art?: string | null };
    artStyle?: string;
    usualArtStyle?: string;
    proposeOnPublish?: boolean;
    /** Stage 66: the live voice model; null goes back to Frontier's suggestion. */
    voiceModel?: string | null;
    /** Stage 80: any of the three choices of Question me. */
    questioning?: Partial<QuestioningSettings>;
  }) => baseSend<{ ok: true }>("PUT", "/api/settings/ai", body),
  /** Stage 34: the person's library of art styles. Every change answers the library as it then is. */
  addArtStyle: (style: {
    name: string;
    text: string;
    sample?: string | null;
    /** With `at`, puts a deleted style back where it was. */
    id?: string;
    at?: number;
    usual?: boolean;
  }) => basePost<ArtStylesResponse>("/api/settings/art-styles", style),
  editArtStyle: (id: string, change: { name?: string; text?: string; sample?: string | null }) =>
    baseSend<ArtStylesResponse>(
      "PUT",
      `/api/settings/art-styles/${encodeURIComponent(id)}`,
      change,
    ),
  removeArtStyle: (id: string) =>
    baseSend<ArtStylesResponse>("DELETE", `/api/settings/art-styles/${encodeURIComponent(id)}`),
  starterArtStyles: () =>
    basePost<ArtStylesResponse & { added: number }>("/api/settings/art-styles/starters"),
  /** Draws the sample scene in a style's words, with this device's key; a picture's cost. */
  artSample: (text: string) =>
    basePost<{ sample: string; costUsd: number }>("/api/settings/art-styles/sample", { text }),
  testAi: (body: { task?: AiTaskName; model?: string } = {}) =>
    basePost<{ ok: boolean; costUsd: number; message: string; image?: string }>(
      "/api/settings/ai/test",
      body,
    ),
  /** Every connected provider's models; `refresh` fetches the lists again. */
  models: (query: { task?: AiTaskName; q?: string; refresh?: boolean } = {}) => {
    const params = new URLSearchParams();
    if (query.task) params.set("task", query.task);
    if (query.q) params.set("q", query.q);
    if (query.refresh) params.set("refresh", "1");
    const qs = params.toString();
    return baseCall<ModelsResponse>(`/api/ai/models${qs ? `?${qs}` : ""}`);
  },
  aiLog: (month?: string) =>
    baseCall<AiLogResponse>(`/api/ai/log${month ? `?month=${encodeURIComponent(month)}` : ""}`),
  /**
   * A real check of a key through the server: the key travels in this one request, which lists the
   * provider's models with it. Nothing is kept on the server.
   */
  checkKey: (kind: AiProviderKind, key: string) =>
    // Never `call`: a check that finds no key must not open the key dialog, which is where it is
    // asked from.
    callOnce<KeyCheckResponse>(`/api/ai/keys/${kind}/check`, {
      method: "POST",
      headers: { [AI_KEYS_HEADER]: keysHeaderValue({ [kind]: key }) ?? "" },
    }),
  /** Says the notice about keys deleted from the server was seen. */
  keysNoticeSeen: () => baseSend<{ ok: true }>("DELETE", "/api/notices/keys-removed"),
  // ---- Projects (stage 31b): the server's own, not a project's --------------------------

  /** The projects the person is in, and whether they may make one. */
  projects: () => baseCall<ProjectsResponse>("/api/projects"),
  createProject: (body: CreateProjectRequest) => basePost<ProjectResponse>("/api/projects", body),
  /** Whether an address can be taken; the reason in words when it cannot. */
  slugFree: (slug: string, signal?: AbortSignal) =>
    baseCall<SlugFreeResponse>(`/api/projects/slug-free?slug=${encodeURIComponent(slug)}`, {
      ...(signal ? { signal } : {}),
    }),
  /** Remembers the project the person opened, so the next login opens it. */
  setLastProject: (slug: string) => baseSend<{ ok: true }>("PUT", "/api/projects/last", { slug }),
  /** The author's prices per million tokens; null removes one. */
  savePrices: (prices: Record<string, { promptPrice: number; completionPrice: number } | null>) =>
    baseSend<{ ok: true }>("PUT", "/api/settings/ai/prices", { prices }),
  /** Which needs-love rules are on; the rules left out stay as they are. */
  setKeepGoingSettings: (change: KeepGoingSettingsRequest) =>
    baseSend<KeepGoingSettings>("PUT", "/api/settings/keep-going", change),
};

/**
 * Where "Continue with Google" goes: the server sends the browser to Google and, after, back to a
 * page of the app. With an invite code the trip is for joining; `link` adds Google to the account
 * that is logged in (Settings → Signing in). `returnTo` is a path in the app.
 */
export function googleStartUrl(
  options: { invite?: string; link?: boolean; returnTo?: string } = {},
): string {
  const params = new URLSearchParams();
  if (options.invite) params.set("invite", options.invite);
  if (options.link) params.set("link", "1");
  if (options.returnTo) params.set("returnTo", options.returnTo);
  const qs = params.toString();
  return `/api/auth/google/start${qs ? `?${qs}` : ""}`;
}

/** The calls that belong to one project: each goes to `/api/p/<slug>/...` (`projectUrl`). */
function projectCalls(slugOf: () => string) {
  const url = (path: string) => projectUrl(path, slugOf());
  const call = async <T>(path: string, init?: RequestInit, quiet = false) =>
    baseCall<T>(url(path), init, quiet);
  const send = async <T>(method: string, path: string, body?: unknown) =>
    baseSend<T>(method, url(path), body);
  const sendLarge = async <T>(method: string, path: string, body: unknown) =>
    sendPacked<T>(method, url(path), body);
  const post = async <T>(path: string, body?: unknown, signal?: AbortSignal) =>
    basePost<T>(url(path), body, signal);
  const streamed = async <T>(
    path: string,
    body: unknown,
    onEvent: (event: string, data: unknown) => void,
    signal?: AbortSignal,
  ) => baseStreamed<T>(url(path), body, onEvent, signal);
  return {
    /** The project's own record; `movedFrom` says the address used was an old one. */
    project: () => call<ProjectResponse>("/project"),
    updateProject: (change: UpdateProjectRequest) =>
      send<ProjectResponse>("PUT", "/project", change),
    /** The name is typed again, so a stray press cannot delete a project. */
    deleteProject: (name: string) => send<{ ok: true }>("DELETE", "/project", { name }),
    // ---- People (stage 31c) ----------------------------------------------------------------
    members: () => call<MembersResponse>("/members"),
    changeRole: (id: string, role: ProjectRole) =>
      send<{ ok: true }>("PUT", `/members/${encodeURIComponent(id)}`, { role }),
    removeMember: (id: string) =>
      send<RemoveMemberResponse>("DELETE", `/members/${encodeURIComponent(id)}`),
    leaveProject: () => post<RemoveMemberResponse>("/members/leave"),
    invites: () => call<InvitesResponse>("/invites"),
    /** With `email` the server mails the link (409 `mail_off` where it cannot); the link comes back either way. */
    createInvite: (role: ProjectRole, email?: string) =>
      post<CreateInviteResponse>("/invites", { role, ...(email ? { email } : {}) }),
    /** Makes a new link for a waiting invitation, cancels the old one and mails the new one. */
    resendInvite: (id: string) =>
      post<CreateInviteResponse>(`/invites/${encodeURIComponent(id)}/resend`),
    cancelInvite: (id: string) =>
      send<{ ok: true }>("DELETE", `/invites/${encodeURIComponent(id)}`),
    tree: () => call<TreeResponse>("/tree"),
    /** Every entry and every link between two entries, with the top-level folders' colours. */
    graph: () => call<GraphResponse>("/graph"),
    /**
     * Who the trees' ties name, the kinds of relation, the AI's proposals, and the relations
     * entries still write (stage 30; stage 63: those are only read, to copy into a tree).
     */
    relations: () => call<RelationsResponse>("/relations"),
    /** Takes the old `relations:` lists out of these entries, as unpublished changes (stage 63). */
    clearRelations: (paths: string[]) =>
      post<{ ok: true; cleared: number; skipped: string[] }>("/relations/clear", { paths }),
    entry: (path: string) => call<EntryResponse>(`/entries?path=${encodeURIComponent(path)}`),
    /** Stage 89: the entries with a name in the language this entry is. */
    namesIn: (path: string) =>
      call<NamesInResponse>(`/entries/names-in?path=${encodeURIComponent(path)}`),
    /** The languages entries have names in, the most used first. */
    languages: () => call<LanguagesResponse>("/languages"),
    status: () => call<StatusSnapshot>("/status"),
    attention: () => call<AttentionResponse>("/attention"),
    schema: () => call<SchemaResponse>("/schema"),
    /** With `type`, entries of that type come first and are marked (stage 35). */
    names: (query = "", type?: string) => {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (type) params.set("type", type);
      const asked = params.toString();
      return call<{
        results: {
          path: string;
          title: string;
          alias?: string;
          /** The language the alias is in (stage 89). */
          language?: string;
          shared?: boolean;
          words?: number;
          ofType?: boolean;
        }[];
        /** Types whose name matches, to open as a table (stage 36). */
        types?: { name: string; entries: number }[];
      }>(`/switcher${asked ? `?${asked}` : ""}`);
    },
    /** A type's entries as a table (stage 36). */
    typeTable: (name: string) =>
      call<TypeTableResponse>(`/types/${encodeURIComponent(name)}/entries`),
    /** Renames a type, a type's property or a date name, in the entries too (stage 35). */
    renameTypes: (body: RenameTypesRequest) => post<RenameTypesResponse>("/types/rename", body),
    search: (query: string) =>
      call<{ results: { path: string; title: string; snippet: string; words?: number }[] }>(
        `/search?q=${encodeURIComponent(query)}`,
      ),
    preview: (path: string) =>
      call<{ path: string; text: string }>(`/preview?path=${encodeURIComponent(path)}`),
    /** The image an embed in the note `from` points at, or null when there is none. */
    findImage: (name: string, from: string) =>
      call<{ path: string | null }>(
        `/images/find?name=${encodeURIComponent(name)}&from=${encodeURIComponent(from)}`,
      ),
    upload: async (file: File) => {
      const form = new FormData();
      form.append("file", file, file.name);
      return call<{ path: string; embed: string }>("/images", { method: "POST", body: form });
    },
    /** Saves a heat map's grid again (stage 57); answers where it now is. */
    replaceImage: async (path: string, file: File) => {
      const form = new FormData();
      form.append("file", file, file.name);
      return call<{ path: string; embed: string }>(`/images?path=${encodeURIComponent(path)}`, {
        method: "PUT",
        body: form,
      });
    },
    /** Deletes an image: an unpublished upload at once, a published one when published. */
    deleteImage: (path: string) =>
      send<{ gone: "now" | "on_publish"; id?: string }>(
        "DELETE",
        `/images?path=${encodeURIComponent(path)}`,
      ),
    /** Renames an image in its folder; `id` is the rename to undo, null when done at once. */
    renameImage: (path: string, name: string) =>
      post<{ path: string; to: string; id: string | null }>("/images/rename", { path, name }),
    /** Has the server take an image from a web address; it is kept as an upload. */
    imageFromUrl: (url: string) =>
      post<{ path: string; embed: string }>("/images/from-url", { url }),
    /** Stage 29: whether pictures can be made for an entry, their cost, and the entry's tries. */
    pictures: (entry: string) =>
      call<PicturesResponse>(`/pictures?entry=${encodeURIComponent(entry)}`),
    /** Makes one picture with this person's own key; it is kept as a try until inserted or a week has passed. */
    makePicture: (input: {
      entry: string;
      prompt: string;
      style: string;
      styleName?: string;
      shape: PictureShape;
    }) => post<{ try: PictureTry }>("/pictures", input),
    /** Keeps a try as an unpublished image, as an upload. */
    insertPicture: (id: string, name: string, keepNote = false) =>
      post<{ path: string; embed: string }>(`/pictures/${id}/insert`, { name, keepNote }),
    rename: (from: string, to: string) => post<CreateRenameResponse>("/renames", { from, to }),

    /** Pages save through the queue (`sync/queue.ts`), which calls this. */
    saveDraft: (draft: {
      id: string;
      path: string;
      kind: DraftKind;
      text: string;
      revision: number;
      baseBlob?: string;
      op?: string;
    }) => send<{ id: string; revision: number }>("PUT", "/drafts", draft),
    discardDraft: (id: string) => send<{ ok: true }>("DELETE", `/drafts/${id}`),
    versions: (id: string) => call<DraftVersionsResponse>(`/drafts/${id}/versions`),
    /** Dismisses the other side of an item clash kept beside a draft (stage 15c). */
    dismissKept: (id: string) => send<{ ok: true }>("DELETE", `/drafts/${id}/versions/server`),
    mergeVersions: (id: string, text: string) =>
      post<{ id: string; revision: number }>(`/drafts/${id}/merge-versions`, { text }),
    /**
     * Settles a clash: the person's text goes on top of the saved version they compared, which
     * `theirsBlob` names (`null`: there was no file). `revision` is the one of the person's change
     * that was shown: a 409 `stale_revision` says it was written to elsewhere meanwhile, a 409
     * `saved_by_other` that someone saved again; the page then compares again (`compare`).
     */
    resolve: (id: string, text: string, theirsBlob?: string | null, revision?: number) =>
      post<{ id: string; revision: number }>(`/drafts/${id}/resolve`, {
        text,
        ...(theirsBlob !== undefined ? { theirsBlob } : {}),
        ...(revision !== undefined ? { revision } : {}),
      }),
    /** What saving this unsaved change now would do, with both texts when they differ (stage 31d). */
    compare: (id: string) => call<DraftCompareResponse>(`/drafts/${id}/compare`),
    unpublished: () => call<UnpublishedResponse>("/unpublished"),
    maps: () =>
      call<{
        maps: {
          id: string;
          title: string;
          space: MapFile["space"];
          under: string | null;
          features: number;
          state: string;
          /** When it last changed, and a small preview for its card (stage 23). */
          edited?: string | null;
          preview?: MapPreview | null;
          /** The version mark the device compares (stage 15b). */
          v?: string;
          /** Its tags, and whether the person has it pinned (stage 39). */
          tags?: string[];
          pinned?: boolean;
        }[];
        problems: { path: string; message: string }[];
      }>("/maps"),
    /** The tags entries use, most used first, offered by a map's Tags panel (stage 39). */
    mapEntryTags: () => call<{ entries: string[] }>("/maps/tags"),
    /** A copy of a map, and of the maps lying under it with `withUnder` (stage 39). */
    duplicateMap: (id: string, title: string, withUnder: boolean) =>
      post<{ id: string; under: string[] }>(`/maps/${id}/duplicate`, { title, withUnder }),
    /** Several maps deleted as one change (stage 39). */
    deleteMaps: (ids: string[]) => post<{ ok: true }>("/maps/delete", { ids }),
    map: (id: string) => call<LoadedMap>(`/maps/${id}`),
    createMap: (title: string, kind: "sphere" | "flat" | "stars" | "system", image?: string) =>
      post<{ id: string }>("/maps", { title, kind, ...(image ? { image } : {}) }),
    /** Pages save through the queue (`sync/queue.ts`), which calls this. */
    saveMap: (
      id: string,
      map: MapFile,
      revision: number,
      link: { feature: string; path: string }[],
      sent: { baseBlob?: string; op?: string; clashes?: string[] } = {},
    ) =>
      sendLarge<{
        map: MapFile;
        revision: number;
        unlinked: { feature: string; reason: string }[];
        /** The draft the other side of a clash was kept beside (stage 15c). */
        kept?: string;
      }>("PUT", `/maps/${id}`, { map, revision, link, ...sent }),
    resolveMap: (id: string, keep: "mine" | "theirs") =>
      post<{ ok: true }>(`/maps/${id}/resolve`, { keep }),
    deleteMap: (id: string) => send<{ ok: true }>("DELETE", `/maps/${id}`),
    markerSets: () =>
      call<{ sets: { name: string; icons: { name: string; path: string }[] }[] }>("/marker-sets"),
    chronicles: () =>
      call<{
        chronicles: {
          id: string;
          title: string;
          main: boolean;
          spans: number;
          state: string;
          /** The version mark the device compares (stage 15b). */
          v?: string;
        }[];
        problems: { path: string; message: string }[];
      }>("/chronicles"),
    chronicle: (id: string) =>
      call<{
        chronicle: ChronicleFile;
        revision: number;
        state: string;
        blob: string;
        entries: Record<string, { path: string; title: string }>;
        /** Which spans something on a map follows (stage 17); absent from an older server. */
        onMaps?: Record<string, { map: string; title: string; features: number }[]>;
      }>(`/chronicles/${id}`),
    createChronicle: (title: string) => post<{ id: string }>("/chronicles", { title }),
    copyChronicle: (copyOf: string) => post<{ id: string }>("/chronicles", { copyOf }),
    /** Pages save through the queue (`sync/queue.ts`), which calls this. */
    saveChronicle: (
      id: string,
      chronicle: ChronicleFile,
      revision: number,
      link: { span: string; path: string }[] = [],
      sent: { baseBlob?: string; op?: string; clashes?: string[] } = {},
    ) =>
      send<{
        chronicle: ChronicleFile;
        revision: number;
        unlinked: { span: string; reason: string }[];
        kept?: string;
      }>("PUT", `/chronicles/${id}`, { chronicle, revision, link, ...sent }),
    makeMainChronicle: (id: string) => post<{ ok: true }>(`/chronicles/${id}/main`, {}),
    resolveChronicle: (id: string, keep: "mine" | "theirs") =>
      post<{ ok: true }>(`/chronicles/${id}/resolve`, { keep }),
    deleteChronicle: (id: string) => send<{ ok: true }>("DELETE", `/chronicles/${id}`),
    gallery: () =>
      call<{
        images: GalleryImage[];
      }>("/gallery"),
    /** Every file of the Media library (stage 73). */
    media: () => call<{ items: MediaItem[] }>("/media/list"),
    /** The address an interactive page opens at, for some hours. */
    webPageLink: (path: string) => post<{ url: string }>("/media/web-link", { path }),
    /** Keeps a 3D model's still picture, taken by this browser (stage 78). */
    keepStill: async (path: string, picture: Blob) => {
      const form = new FormData();
      form.append("file", picture, "still");
      return call<{ still: string }>(`/media/still?path=${encodeURIComponent(path)}`, {
        method: "POST",
        body: form,
      });
    },
    /** Takes back a delete waiting to be published, of a file or of a whole bundle. */
    restoreMedia: (path: string) => post<{ restored: number }>("/media/restore", { path }),
    history: (path?: string) =>
      call<{ versions: Version[] }>(`/history${path ? `?path=${encodeURIComponent(path)}` : ""}`),
    versionText: (path: string, commit: string) =>
      call<{ text: string; before: string | null }>(
        `/history/version?path=${encodeURIComponent(path)}&commit=${commit}`,
      ),
    importFiles: async (files: File[], folder: string, existing: "ask" | "replace" | "both") => {
      const form = new FormData();
      // Fields first: the server reads the folder before the first file.
      form.append("folder", folder);
      form.append("existing", existing);
      for (const file of files) form.append("files", file, file.name);
      return call<ImportResult>("/import", { method: "POST", body: form });
    },
    importVault: async (zip: File, message: string) => {
      const form = new FormData();
      form.append("message", message);
      form.append("files", zip, zip.name);
      return call<{ files: number; commit: string }>("/import/vault", {
        method: "POST",
        body: form,
      });
    },
    inbox: () => call<InboxResponse>("/inbox"),
    /** `quiet`: for proposals made by themselves, which never open the key dialog. */
    /** `props` (stage 38): how many of those made are property values, when there are some. */
    proposeFields: (path: string, quiet = false) =>
      call<{ made: number; props?: number }>(
        "/proposals/fields",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ path }),
        },
        quiet,
      ),
    decideOperation: (
      id: string,
      op: string,
      body: {
        decision: "accept" | "reject" | "dismiss";
        what?: string;
        when?: string;
        type?: string;
      },
    ) => post<{ draftId?: string }>(`/proposals/${id}/operations/${op}`, body),
    /** Accepts relations of one entry's proposal in one change (stage 33). */
    acceptRelations: (
      id: string,
      accept: {
        op: string;
        edits?: {
          what?: string;
          who?: string;
          with?: string | null;
          how?: string | null;
          when?: string | null;
          saveOn?: string;
        };
      }[],
      /** The tree they are added to, as ties (stage 63). */
      tree: string,
    ) =>
      post<{ tree: string; ties: { id: string; kind: string; a: string; b: string }[] }>(
        `/proposals/${id}/relations`,
        { accept, tree },
      ),
    /** Takes back the person's last Accept of relations, if the entry has not changed since. */
    undoRelations: () => post<{ undone: boolean }>("/proposals/undo", {}),
    /**
     * Accepts proposed property values of one entry in one change (stage 38). With `written`, the
     * values are already in the editor's text, and the proposals are only marked decided.
     */
    acceptProps: (id: string, accept: { op: string; value?: PropValue }[], written = false) =>
      post<{ draftId?: string }>(`/proposals/${id}/props`, {
        accept,
        ...(written ? { written } : {}),
      }),
    /** What "Fill from the text" would read for a type, and its cost (stage 38). */
    typeUnread: (name: string) =>
      call<TypeUnreadResponse>(`/types/${encodeURIComponent(name)}/unread`),
    conversations: () =>
      call<{
        conversations: { id: string; title: string; at: string; turns: number }[];
        ready: boolean;
      }>("/lore"),
    conversation: (id: string) =>
      call<{ conversation: LoreConversation; gone: string[] }>(`/lore/${id}`),
    ask: (question: string, conversation?: string) =>
      post<{ conversation: LoreConversation; gone: string[] }>("/lore", {
        question,
        ...(conversation ? { conversation } : {}),
      }),
    /**
     * Asks as `ask` does, telling each step of the work as it happens. Stopping the reading does not
     * stop the work: `stopAsking` does.
     */
    askStreamed: (
      question: string,
      conversation: string | undefined,
      onEvent: (event: LoreEvent) => void,
      signal?: AbortSignal,
    ) =>
      streamed<{ conversation: LoreConversation; gone: string[] }>(
        "/lore/stream",
        { question, ...(conversation ? { conversation } : {}) },
        (type, data) => onEvent({ ...(data as object), type } as LoreEvent),
        signal,
      ),
    stopAsking: (run: string) => post<{ ok: true }>(`/lore/runs/${run}/stop`),
    /** Stage 77: the person's own checks of texts against the lore, newest first. */
    loreChecks: () => call<{ checks: LoreCheckSummary[]; ready: boolean }>("/lore/checks"),
    loreCheck: (id: string) => call<LoreCheckAnswer>(`/lore/checks/${id}`),
    /** Keeps a text, or an entry as it is now, to be checked by `runLoreCheck`. */
    makeLoreCheck: (body: { path: string } | { text: string; title?: string }) =>
      post<LoreCheckAnswer>("/lore/checks", body),
    /** Checks what is left of it, or all of it `again`. Aborting stops the work; it can go on. */
    runLoreCheck: (
      id: string,
      again: boolean,
      onProgress: (p: LoreCheckProgress) => void,
      signal: AbortSignal,
    ) =>
      streamed<LoreCheckAnswer>(
        `/lore/checks/${id}/run`,
        { again },
        (type, data) => type === "progress" && onProgress(data as LoreCheckProgress),
        signal,
      ),
    decideLoreCheck: (id: string, finding: string, state: LoreCheckFinding["state"]) =>
      send<LoreCheckAnswer>("PATCH", `/lore/checks/${id}/findings/${finding}`, { state }),
    deleteLoreCheck: (id: string) => send<{ ok: true }>("DELETE", `/lore/checks/${id}`),
    /** Stage 80: Question me. The person's own sessions, and what has been examined so far. */
    questions: () => call<QuestionsResponse>("/lore/questions"),
    questionSession: (id: string) => call<QuestionAnswer>(`/lore/questions/${id}`),
    /** Keeps a session to be prepared by `prepareQuestions`; nothing is sent to the AI yet. */
    makeQuestions: (subject: QuestionSubject, count: number) =>
      post<QuestionAnswer>("/lore/questions", { subject, count }),
    /** Reads the entries and writes the questions. Aborting stops the work. */
    prepareQuestions: (
      id: string,
      onProgress: (p: QuestionProgress) => void,
      signal: AbortSignal,
    ) =>
      streamed<QuestionAnswer>(
        `/lore/questions/${id}/prepare`,
        {},
        (type, data) => type === "progress" && onProgress(data as QuestionProgress),
        signal,
      ),
    answerQuestion: (
      id: string,
      body: {
        question: string;
        text: string;
        how: "typed" | "dontKnow" | "neverDecided";
        sure: Sureness | null;
      },
    ) => post<QuestionAnswer>(`/lore/questions/${id}/answer`, body),
    /** What the AI makes of the answer; the page never waits for it. */
    readAnswer: (id: string, question: string, signal?: AbortSignal) =>
      post<QuestionAnswer>(`/lore/questions/${id}/reading`, { question }, signal),
    tapQuestion: (id: string, question: string, tap: Tap, ruling = "") =>
      post<QuestionAnswer>(`/lore/questions/${id}/tap`, { question, tap, ruling }),
    nextQuestion: (id: string) => post<QuestionAnswer>(`/lore/questions/${id}/next`),
    finishQuestions: (id: string) => post<QuestionAnswer>(`/lore/questions/${id}/finish`),
    keepAdded: (id: string, question: string, keep: boolean) =>
      post<QuestionAnswer>(`/lore/questions/${id}/added`, { question, keep }),
    actOnLine: (
      id: string,
      question: string,
      action: "keep" | "rewrite" | "cut" | "decide",
      words = "",
    ) => post<QuestionAnswer>(`/lore/questions/${id}/act`, { question, action, words }),
    writeRuling: (id: string, ruling: string) =>
      post<QuestionAnswer>(`/lore/questions/${id}/write`, { ruling }),
    undoSaid: (id: string, said: string) =>
      post<QuestionAnswer>(`/lore/questions/${id}/undo`, { said }),
    deleteQuestions: (id: string) => send<{ ok: true }>("DELETE", `/lore/questions/${id}`),
    /** The person's own marks on an entry's lines, and what the entry keeps open on purpose. */
    entryMarks: (path: string) =>
      call<EntryMarksResponse>(`/lore/questions/marks?path=${encodeURIComponent(path)}`),
    /** A passage rewritten as asked; `signal` stops the request, and the server's call with it. */
    rewrite: (
      body: {
        path: string;
        passage: string;
        before: string;
        after: string;
        how: string;
        previous?: string[];
        refine?: { suggestion: string; how: string };
      },
      signal?: AbortSignal,
    ) => post<{ text: string }>("/write/rewrite", body, signal),
    /** An opinion of the entry in the editor (stage 24); nothing is saved or changed. */
    consult: (
      body: {
        path: string;
        text: string;
        focus: "edits" | "content";
        passage?: string;
        looks?: string[];
        how?: string;
      },
      signal?: AbortSignal,
    ) => post<ConsultReview>("/write/review", body, signal),
    /** The saved consultations of an entry, newest first. */
    consultReviews: (path: string) =>
      call<{ reviews: ConsultReview[] }>(`/write/reviews?path=${encodeURIComponent(path)}`),
    /** Keeps what the author did with a finding. */
    consultChange: (id: string, finding: string, change: ConsultChange) =>
      send<{ review: ConsultReview }>("PATCH", `/write/reviews/${id}/findings/${finding}`, change),
    consultDelete: (id: string) => send<{ ok: true }>("DELETE", `/write/reviews/${id}`),
    consultClear: (path: string) =>
      send<{ ok: true }>("DELETE", `/write/reviews?path=${encodeURIComponent(path)}`),
    /** A follow-up about one finding of a consultation. */
    consultAsk: (
      body: {
        path: string;
        text: string;
        question: string;
        finding: { kind: string; anchor: string; comment: string };
      },
      signal?: AbortSignal,
    ) =>
      post<{ text: string; sources: { path: string; title: string; quote: string }[] }>(
        "/write/review/ask",
        body,
        signal,
      ),
    /** A new entry drafted from what the author said; nothing is saved. `signal` stops it. */
    draftEntry: (said: string, signal?: AbortSignal) =>
      post<{ draft: EntryProposal }>("/lore/draft", { said }, signal),
    /** The same, telling the work as it happens (stage 85). */
    draftEntryLive: (said: string, onWork: (e: AiWorkEvent) => void, signal?: AbortSignal) =>
      streamed<{ draft: EntryProposal }>(
        "/lore/draft/stream",
        { said },
        (type, data) => type === "work" && onWork(data as AiWorkEvent),
        signal,
      ),
    /** One changed paragraph of a draft entry, checked against the lore again. */
    checkEntryDraft: (
      body: { title: string; paragraphs: string[]; changed: number },
      signal?: AbortSignal,
    ) => post<EntryDraftCheck>("/lore/draft/check", body, signal),
    /** Keeps a draft entry as an unsaved change: a new entry that waits to be published. */
    keepEntryDraft: (body: {
      title: string;
      folder: string;
      paragraphs: string[];
      againstLore: { paragraph: number; path: string }[];
    }) => post<{ draft: string; path: string }>("/lore/draft/keep", body),
    /** Stage 43: the person's own private notes on an entry. */
    notes: (path: string) => call<PrivateNotesResponse>(`/notes?path=${encodeURIComponent(path)}`),
    addNote: (body: NewPrivateNote) => post<{ note: PrivateNote }>("/notes", body),
    changeNote: (id: string, change: PrivateNoteChange) =>
      send<{ note: PrivateNote }>("PATCH", `/notes/${id}`, change),
    moveNote: (id: string, to: PrivateNoteMove) =>
      post<PrivateNotesResponse>(`/notes/${id}/move`, to),
    removeNote: (id: string) => send<{ ok: true }>("DELETE", `/notes/${id}`),
    restoreNote: (id: string) => post<PrivateNotesResponse>(`/notes/${id}/restore`, {}),
    searchNotes: (query: string) =>
      call<{ results: PrivateNoteHit[] }>(`/notes/search?q=${encodeURIComponent(query)}`),
    // ---- Workshop (stage 90) -------------------------------------------------------------
    boards: () => call<{ boards: BoardSummary[] }>("/boards"),
    newBoard: (body: NewBoard) => post<{ board: BoardView }>("/boards", body),
    board: (id: string) => call<{ board: BoardView }>(`/boards/${id}`),
    changeBoard: (id: string, change: BoardChange) =>
      send<{ board: BoardView }>("PATCH", `/boards/${id}`, change),
    deleteBoard: (id: string) => send<{ ok: true }>("DELETE", `/boards/${id}`),
    addCards: (id: string, cards: NewCard[]) =>
      post<{ board: BoardView; added: string[] }>(`/boards/${id}/cards`, { cards }),
    changeCards: (id: string, changes: CardChange[]) =>
      send<{ board: BoardView }>("PATCH", `/boards/${id}/cards`, { changes }),
    deleteCard: (id: string, card: string) =>
      send<{ board: BoardView }>("DELETE", `/boards/${id}/cards/${card}`),
    /** Says that a card was put in an entry, once the change to the entry is a draft. */
    cardInEntry: (id: string, card: string, path: string) =>
      post<{ board: BoardView }>(`/boards/${id}/cards/${card}/entry`, { path }),
    addTasks: (id: string, tasks: NewTask[]) =>
      post<{ board: BoardView; added: string[] }>(`/boards/${id}/tasks`, { tasks }),
    changeTasks: (id: string, changes: TaskChange[]) =>
      send<{ board: BoardView }>("PATCH", `/boards/${id}/tasks`, { changes }),
    deleteTask: (id: string, task: string) =>
      send<{ board: BoardView }>("DELETE", `/boards/${id}/tasks/${task}`),
    addGroup: (id: string, name: string) =>
      post<{ board: BoardView }>(`/boards/${id}/groups`, { name }),
    changeGroup: (id: string, group: string, change: GroupChange) =>
      send<{ board: BoardView }>("PATCH", `/boards/${id}/groups/${group}`, change),
    deleteGroup: (id: string, group: string) =>
      send<{ board: BoardView }>("DELETE", `/boards/${id}/groups/${group}`),
    changeSession: (id: string, session: string, change: SessionChange) =>
      send<{ board: BoardView }>("PATCH", `/boards/${id}/sessions/${session}`, change),
    // ---- Studio (stage 81) ---------------------------------------------------------------
    works: () => call<{ works: WorkSummary[]; offers: WorkOffer[] }>("/studio/works"),
    newWork: (body: NewWork) => post<{ work: Work }>("/studio/works", body),
    /** Copies a folder of writing out of the appendices: one work, or a work for each file. */
    bringInWork: (body: {
      folder: string;
      each: boolean;
      standing: WorkStanding;
      /** The files chosen in the review, the title of one work, and whether notes' flags go to the ledger. */
      include?: string[];
      title?: string;
      kind?: WorkKind;
      flags?: boolean;
    }) => post<{ works: Work[] }>("/studio/bring-in", body),
    work: (id: string) => call<{ work: Work }>(`/studio/works/${id}`),
    changeWork: (id: string, change: WorkChange) =>
      send<{ work: Work }>("PATCH", `/studio/works/${id}`, change),
    deleteWork: (id: string) => send<{ ok: true }>("DELETE", `/studio/works/${id}`),
    addWorkPart: (id: string, body: NewPart) =>
      post<WorkPartAnswer>(`/studio/works/${id}/parts`, body),
    workPart: (id: string, part: string) =>
      call<WorkPartAnswer>(`/studio/works/${id}/parts/${part}`),
    changeWorkPart: (id: string, part: string, change: PartChange) =>
      send<WorkPartAnswer>("PATCH", `/studio/works/${id}/parts/${part}`, change),
    deleteWorkPart: (id: string, part: string) =>
      send<{ work: Work }>("DELETE", `/studio/works/${id}/parts/${part}`),
    /** "Still fine": the part is written against the entry as it is today. */
    workPartFine: (id: string, part: string, path: string) =>
      post<{ work: Work; lore: MarginEntry[] }>(`/studio/works/${id}/parts/${part}/fine`, {
        path,
      }),
    /** Reads a part against the lore into the ledger. Aborting stops it. */
    readWorkPart: (
      id: string,
      part: string,
      onProgress: (p: { done: number; passages: number }) => void,
      signal: AbortSignal,
    ) =>
      streamed<{ work: Work; found: number }>(
        `/studio/works/${id}/parts/${part}/read`,
        {},
        (type, data) =>
          type === "progress" && onProgress(data as { done: number; passages: number }),
        signal,
      ),
    addLedgerRow: (id: string, body: NewLedgerRow) =>
      post<{ work: Work }>(`/studio/works/${id}/ledger`, body),
    changeLedgerRow: (id: string, row: string, change: LedgerChange) =>
      send<{ work: Work; noted: string | null }>(
        "PATCH",
        `/studio/works/${id}/ledger/${row}`,
        change,
      ),
    deleteLedgerRow: (id: string, row: string) =>
      send<{ work: Work }>("DELETE", `/studio/works/${id}/ledger/${row}`),
    /** The works an entry appears in; nothing for a reader. */
    appearsIn: (path: string) =>
      call<{ works: AppearsIn[] }>(`/studio/appears?path=${encodeURIComponent(path)}`),
    /** Stage 81b: look sheets, one per entry, and the parts of a picture prompt. */
    looks: () => call<LooksResponse>("/studio/looks"),
    lookSheet: (path: string) =>
      call<LookView>(`/studio/looks/sheet?path=${encodeURIComponent(path)}`),
    saveLook: (body: SaveLookInput) =>
      send<{ sheet: LookSheet }>("PUT", "/studio/looks/sheet", body),
    deleteLook: (path: string) =>
      send<{ ok: true }>("DELETE", `/studio/looks/sheet?path=${encodeURIComponent(path)}`),
    draftLook: (path: string) => post<LookDraft>("/studio/looks/draft", { path }),
    sceneParts: (body: { passage: string; paths: string[] }) =>
      post<SceneParts>("/studio/looks/scene", body),
    comments: (path: string) =>
      call<{ comments: PassageComment[] }>(`/comments?path=${encodeURIComponent(path)}`),
    commentCount: (path: string) =>
      call<{ open: number }>(`/comments/count?path=${encodeURIComponent(path)}`),
    addComment: (body: NewComment) => post<{ comment: PassageComment }>("/comments", body),
    changeComment: (id: string, change: { text?: string; for?: "me" | "ai" }) =>
      send<{ comment: PassageComment }>("PATCH", `/comments/${id}`, change),
    /** Gives an old, writers-only comment to everyone. */
    shareComment: (id: string) => post<{ comment: PassageComment }>(`/comments/${id}/share`, {}),
    removeComment: (id: string) => send<{ ok: true }>("DELETE", `/comments/${id}`),
    /** Undo of a delete, for a few minutes, by who deleted it. */
    restoreComment: (id: string) =>
      post<{ comment: PassageComment }>(`/comments/${id}/restore`, {}),
    /** Resolves a thread, or opens it again. */
    resolveComment: (id: string, resolved: boolean) =>
      post<{ comment: PassageComment }>(`/comments/${id}/${resolved ? "resolve" : "reopen"}`, {}),
    replyToComment: (id: string, text: string) =>
      post<{ comment: PassageComment }>(`/comments/${id}/replies`, { text }),
    changeReply: (id: string, reply: string, text: string) =>
      send<{ comment: PassageComment }>("PATCH", `/comments/${id}/replies/${reply}`, { text }),
    removeReply: (id: string, reply: string) =>
      send<{ comment: PassageComment }>("DELETE", `/comments/${id}/replies/${reply}`),
    workOnComment: (
      id: string,
      around: { before: string; after: string; previous?: string[] },
      signal?: AbortSignal,
    ) => post<{ text: string }>(`/comments/${id}/work`, around, signal),
    characterProfile: (path: string) =>
      call<{ profile: CharacterProfile | null }>(
        `/characters/profile?path=${encodeURIComponent(path)}`,
      ),
    proposeProfile: (path: string) =>
      post<{ name: string; traits: (Trait & { supported: boolean })[] }>("/characters/propose", {
        path,
      }),
    approveProfile: (
      path: string,
      traits: Trait[],
      moment: { words: string; year: number | null },
    ) =>
      post<{ profile: CharacterProfile; draft: string }>("/characters/approve", {
        path,
        traits,
        moment,
      }),
    /** Says something to the character; the conversation is saved, and started when `talk` is null. */
    say: (path: string, message: string, talk: string | null) =>
      post<{ talk: CharacterTalk; lines: CharacterLine[] }>("/characters/say", {
        path,
        message,
        talk,
      }),
    /**
     * Says something as `say` does, telling the character's lines as they are written. Stopping
     * the reading does not stop the answer: `stopSaying` does.
     */
    sayStreamed: (
      path: string,
      message: string,
      talk: string | null,
      onEvent: (event: SayEvent) => void,
      signal?: AbortSignal,
      /** Stage 68: say it in place of the author's line `from`; with `again`, ask it again. */
      redo?: { from: number; again?: boolean },
      /** Stage 70: kept to canon (the default), or free to improvise beyond the entries. */
      free = false,
    ) =>
      streamed<{ talk: CharacterTalk; lines: CharacterLine[] }>(
        "/characters/say/stream",
        { path, message, talk, ...redo, free },
        (type, data) => onEvent({ ...(data as object), type } as SayEvent),
        signal,
      ),
    stopSaying: (run: string) => post<{ ok: true }>(`/characters/runs/${run}/stop`),
    /** Stage 69: tells the server whether the author is looking while an answer is written. */
    seenSaying: (run: string, away: boolean) =>
      call<{ ok: true }>(`/characters/runs/${run}/seen`, {
        method: "POST",
        // Sent even as the page is put away or closed.
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ away }),
      }).catch(() => undefined),
    /** Stage 69: an answer whose stream was cut: still being written, or how it ended. */
    sayingRun: (run: string) =>
      call<
        | { event: "working"; data: null }
        | { event: "done"; data: { talk: CharacterTalk; lines: CharacterLine[] } }
        | { event: "error"; data: { code?: string; message?: string } }
      >(`/characters/runs/${run}`),
    /** Stage 68: a conversation's lines as left: a reply deleted, a version shown, a change undone. */
    saveTalkLines: (id: string, lines: TalkLine[]) =>
      send<{ talk: CharacterTalk }>("PUT", `/characters/talks/${id}`, { lines }),
    /** Stage 70: remembers whether a conversation is free to improvise or kept to canon. */
    saveTalkFree: (id: string, free: boolean) =>
      send<{ talk: CharacterTalk }>("PUT", `/characters/talks/${id}`, { free }),
    /** Stage 66: starts a voice call with the character: a token for the provider, and more. */
    voiceSession: (path: string, sample?: { voice: string }, free = false) =>
      post<VoiceSession>("/characters/voice/session", {
        path,
        free,
        ...(sample ? { sample } : {}),
      }),
    voices: (provider: VoiceProvider) =>
      call<VoicesResponse>(`/characters/voices?provider=${provider}`),
    voiceLookUp: (path: string, topic: string) =>
      post<{ found: string[]; text: string }>("/characters/voice/look-up", { path, topic }),
    /** One exchange of a voice call, saved into the conversation with the lines checked. */
    voiceTurn: (
      path: string,
      talk: string | null,
      said: string,
      answer: string,
      cut: boolean,
      at: string,
      free = false,
    ) =>
      post<{ talk: CharacterTalk; lines: CharacterLine[] }>("/characters/voice/turn", {
        path,
        talk,
        said,
        answer,
        cut,
        at,
        free,
      }),
    voiceEnd: (path: string, call: string, model: string, seconds: number) =>
      post<{ ok: true; usd: number }>("/characters/voice/end", { path, call, model, seconds }),
    chooseVoice: (path: string, provider: VoiceProvider, voice: string) =>
      send<{ profile: CharacterProfile; draft: string }>("PUT", "/characters/voice", {
        path,
        provider,
        voice,
      }),
    /** Things the author could say next: starters with no talk, replies after its last answer. */
    characterIdeas: (path: string, talk: string | null, avoid: string[] = []) =>
      post<{ ideas: string[] }>("/characters/ideas", { path, talk, avoid }),
    keepLine: (path: string, text: string, talk: string | null, line: number) =>
      post<{ draft: string | null; talk: CharacterTalk | null }>("/characters/line", {
        path,
        text,
        talk,
        line,
      }),
    /** Which of the entries read for the profile a year of the main chronicle keeps from them. */
    characterMoment: (path: string, year: string) =>
      call<{ read: number; withheld: { path: string; title: string }[] }>(
        `/characters/moment?path=${encodeURIComponent(path)}&year=${encodeURIComponent(year)}`,
      ),
    /** The caller's own conversations with the character. */
    talks: (path: string) =>
      call<{ talks: TalkSummary[] }>(`/characters/talks?path=${encodeURIComponent(path)}`),
    talk: (id: string) => call<{ talk: CharacterTalk }>(`/characters/talks/${id}`),
    deleteTalk: (id: string) => send<{ ok: true }>("DELETE", `/characters/talks/${id}`),
    discoveries: (map: string) =>
      call<{ discoveries: Discovery[]; ready: boolean; art: boolean; folders: string[] }>(
        `/maps/${map}/discoveries`,
      ),
    /** Asks what is found at up to six places, in one AI call. */
    discover: (map: string, spots: SpotAsk[], chronicle: string | null, year: number | null) =>
      post<{ discoveries: Discovery[] }>(`/maps/${map}/discover`, { spots, chronicle, year }),
    /** What asking about places would cost; nothing is sent to the AI. */
    estimateDiscovery: (
      map: string,
      spots: SpotAsk[],
      chronicle: string | null,
      year: number | null,
    ) =>
      post<{ calls: number; usd: number | null }>(`/maps/${map}/discover/estimate`, {
        spots,
        chronicle,
        year,
      }),
    generateFeatures: (map: string, ask: GenerateAsk) =>
      post<{ items: GeneratedFeature[] }>(`/maps/${map}/generate`, ask),
    /** Whether a map picture's lettering can be read: a model chosen, and one that reads pictures. */
    readNamesReady: (map: string) =>
      call<{ ready: boolean; pictures: boolean | null }>(`/maps/${map}/read-names`),
    /** The lettering of a map's picture, read by the project's AI (stage 40). */
    readNames: (map: string, image: string) =>
      post<{ names: { text: string; x: number; y: number }[] }>(`/maps/${map}/read-names`, {
        image,
      }),
    discoveryArt: (map: string, id: string) =>
      post<{ discovery: Discovery }>(`/maps/${map}/discoveries/${id}/art`, {}),
    keepDiscovery: (map: string, id: string, folder: string) =>
      post<{ path: string }>(`/maps/${map}/discoveries/${id}/keep`, { folder }),
    dropDiscovery: (map: string, id: string) =>
      send<{ ok: true }>("DELETE", `/maps/${map}/discoveries/${id}`),
    exportFolders: () => call<{ folders: string[] }>("/export/folders"),
    exportPreview: (pick: ExportPick) =>
      post<{ entries: { path: string; title: string }[]; unsaved: string[]; skipped: string[] }>(
        "/export/preview",
        pick,
      ),
    deleteConversation: (id: string) => send<{ ok: true }>("DELETE", `/lore/${id}`),
    draftAddition: (id: string, turn: number, again = false) =>
      post<{ addition: LoreAddition; conversation: LoreConversation }>(
        `/lore/${id}/turns/${turn}/addition`,
        { again },
      ),
    previewAddition: (id: string, turn: number, path: string) =>
      post<{ path: string; isNew: boolean; before: string; after: string; base: string }>(
        `/lore/${id}/turns/${turn}/addition/preview`,
        { path },
      ),
    keepAddition: (id: string, turn: number, path: string, base: string) =>
      post<{ draft: string | null; conversation: LoreConversation }>(
        `/lore/${id}/turns/${turn}/addition/keep`,
        { path, base },
      ),
    /** The entries a run over a folder would read, and what it would cost; nothing is read yet. */
    listJob: (folder: string) =>
      post<{ paths: string[]; entries: number; estimateUsd: number | null }>("/proposals/job", {
        folder,
      }),
    branchFile: (branch: string, path: string) =>
      call<{ before: string | null; after: string | null }>(
        `/inbox/branch-file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`,
      ),
    decideFile: (branch: string, path: string, blob: string, decision: "accept" | "reject") =>
      post<{ draftId?: string; branchRemoved: boolean }>("/inbox/branch-file", {
        branch,
        path,
        blob,
        decision,
      }),
    decideBranch: (branch: string, tip: string, decision: "reject" | "remove") =>
      post<{ branchRemoved: boolean }>("/inbox/branch", { branch, tip, decision }),
    plan: (draftIds: string[], renameIds: string[], decisionIds: string[] = []) =>
      post<PublishPlan>("/publish/plan", { draftIds, renameIds, decisionIds }),
    decideQuarantine: (path: string, commit: string, decision: "accept" | "revert") =>
      post<{ id: string; draftId?: string }>("/quarantine", { path, commit, decision }),
    withdrawDecision: (id: string) => send<{ ok: true }>("DELETE", `/quarantine/${id}`),
    confirm: (planId: string, confirmedMergeIds: string[], message: string) =>
      post<PublishConfirmResponse>("/publish/confirm", {
        planId,
        confirmedMergeIds,
        message,
      }),
    cancelRename: (id: string) => send<{ ok: true }>("DELETE", `/renames/${id}`),
    /** A library item file, such as the folder file, as the author sees it. */
    libraryFile: (name: LibraryFileName) =>
      call<{ file: unknown; revision: number; blob: string }>(`/library-files/${name}`),
    /** Pages save through the queue (`sync/queue.ts`), which calls this. */
    saveLibraryFile: (
      name: LibraryFileName,
      file: unknown,
      revision: number,
      sent: { baseBlob?: string; op?: string; clashes?: string[] } = {},
    ) =>
      send<{ file: unknown; revision: number; kept?: string }>("PUT", `/library-files/${name}`, {
        file,
        revision,
        ...sent,
      }),
    resolveLibraryFile: (name: LibraryFileName, keep: "mine" | "theirs") =>
      post<{ ok: true }>(`/library-files/${name}/resolve`, { keep }),
    /** Marks a folder and everything under it for deletion; with `dryRun`, only checks and counts. */
    deleteFolder: (path: string, dryRun = false) =>
      post<{ entries: number; folders: number }>("/folders/delete", { path, dryRun }),
    applyType: (path: string) => post<{ made: number }>("/folders/apply-type", { path }),

    // ---- Keep going (stage 25) -------------------------------------------------------------

    /** Home's work queue: needs love, wanted, orphans, dead ends and folder stub counts. */
    keepGoingQueue: () => call<QueueResponse>("/keep-going/queue"),
    /** This week's numbers and "on this day"; `tz` is minutes east of UTC. */
    keepGoingWeek: (tz = -new Date().getTimezoneOffset()) =>
      call<WeekResponse>(`/keep-going/week?tz=${tz}`),
    /** The "From here" strip at the foot of an entry. */
    fromHere: (path: string) =>
      call<FromHereResponse>(`/keep-going/from-here?path=${encodeURIComponent(path)}`),
    /** Links the first unlinked mention in `path` to `target`, as an unpublished draft of `path`. */
    linkIt: (path: string, target: string) =>
      post<LinkItResponse>("/keep-going/link-it", { path, target }),
    /** Takes a Link it back, with the `undo` its answer carried. */
    undoLinkIt: (undo: LinkItUndo) => post<{ ok: true }>("/keep-going/link-it/undo", undo),
    /** A random entry of a kind; `entry` is null when none fits. */
    randomEntry: (query: RandomQuery = {}) => {
      const q = new URLSearchParams();
      if (query.kind) q.set("kind", query.kind);
      if (query.folder) q.set("folder", query.folder);
      if (query.not) q.set("not", query.not);
      const text = q.toString();
      return call<RandomResponse>(`/keep-going/random${text ? `?${text}` : ""}`);
    },
    /** Up to three next steps after publishing the entries at `paths`. */
    afterPublish: (paths: string[]) =>
      post<AfterPublishResponse>("/keep-going/after-publish", { paths }),
    /** The entries an entry implies and the questions it leaves open (AI; nothing is saved). */
    whatsMissing: (path: string, onWork: (e: AiWorkEvent) => void, signal?: AbortSignal) =>
      streamed<WhatsMissingResponse>(
        "/keep-going/whats-missing/stream",
        { path },
        (type, data) => type === "work" && onWork(data as AiWorkEvent),
        signal,
      ),
    /** Today's question if one was made; never makes one (AI). */
    todaysQuestion: (tz = -new Date().getTimezoneOffset()) =>
      call<QuestionResponse>(`/keep-going/question?tz=${tz}`),
    /** One spark for the top of Home (stage 75): not one of `not`, and another kind than `after`. */
    spark: (not: string[], after?: string, signal?: AbortSignal) =>
      post<SparkResponse>(
        "/keep-going/spark",
        { not, tz: -new Date().getTimezoneOffset(), ...(after ? { after } : {}) },
        signal,
      ),
    /** Writes today's note from a character, for a spark that waits to be asked (AI). */
    sparkVoice: (path: string, signal?: AbortSignal) =>
      post<SparkResponse>(
        "/keep-going/spark/voice",
        { path, tz: -new Date().getTimezoneOffset() },
        signal,
      ),
    /** Makes today's question, or with `another` a different one in its place (AI). */
    makeQuestion: (another = false, signal?: AbortSignal) =>
      post<QuestionResponse>(
        "/keep-going/question",
        { another, tz: -new Date().getTimezoneOffset() },
        signal,
      ),
    /** The pinned entries that still exist, in order; kept on the device for reading offline. */
    pins: () => call<PinsResponse>("/pins"),
    pin: (path: string) => post<PinsResponse>("/pins", { path }),
    unpin: (path: string) => send<PinsResponse>("DELETE", `/pins?path=${encodeURIComponent(path)}`),
    reorderPins: (paths: string[]) => send<PinsResponse>("PUT", "/pins", { paths }),
    /** A map pinned beside the entries (stage 39). */
    pinMap: (id: string) => post<PinsResponse>("/pins", { map: id }),
    unpinMap: (id: string) => send<PinsResponse>("DELETE", `/pins?map=${encodeURIComponent(id)}`),
  };
}

/** Everything the app asks of the server: the server's own calls, and the open project's. */
export const api = { ...serverApi, ...projectCalls(requireSlug) };

/** The project calls for one project, whichever is open: for work that belongs to it (a queued save). */
export const apiFor = (slug: string) => projectCalls(() => slug);

/**
 * Brings a vault zip into a project, telling how much has gone up (`fetch` cannot tell). The
 * project is named, not the open one: a new project is filled before the app moves into it.
 */
export function uploadVault(
  slug: string,
  zip: File,
  message: string,
  onProgress: (sent: number, total: number) => void,
): Promise<{ files: number; commit: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("message", message);
    form.append("files", zip, zip.name);
    const request = new XMLHttpRequest();
    const address = projectUrl("/import/vault", slug);
    request.open("POST", address);
    request.withCredentials = true;
    for (const [name, value] of Object.entries(headers(undefined, address))) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded, e.total);
    };
    request.onerror = () => {
      connection.unreachable();
      reject(unreachable());
    };
    request.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(request.responseText);
      } catch {
        /* not JSON: a gateway's page */
      }
      if (request.status >= 200 && request.status < 300 && body) {
        resolve(body as { files: number; commit: string });
      } else if (GATEWAY.has(request.status) && !isErrorBody(body)) {
        reject(unreachable());
      } else {
        const error = isErrorBody(body) ? body.error : null;
        reject(
          new ApiFailure(
            request.status,
            error?.code ?? "unknown",
            error?.message ?? `The server answered with status ${request.status}.`,
          ),
        );
      }
    };
    request.send(form);
  });
}

/**
 * Uploads a file to the Media library (stage 73), telling how much has gone up, since a film can
 * take a while. Answers where it was kept and how an entry shows it.
 */
export function uploadMedia(
  file: File,
  onProgress?: (sent: number, total: number) => void,
): Promise<{ path: string; embed: string; kind: MediaKind }> {
  const slug = requireSlug();
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file, file.name);
    const request = new XMLHttpRequest();
    const address = projectUrl("/media", slug);
    request.open("POST", address);
    request.withCredentials = true;
    for (const [name, value] of Object.entries(headers(undefined, address))) {
      request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total);
    };
    request.onerror = () => {
      connection.unreachable();
      reject(unreachable());
    };
    request.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(request.responseText);
      } catch {
        /* not JSON: a gateway's page */
      }
      if (request.status >= 200 && request.status < 300 && body) {
        resolve(body as { path: string; embed: string; kind: MediaKind });
      } else if (request.status === 413) {
        reject(new ApiFailure(413, "invalid", `"${file.name}" is too large to upload.`));
      } else if (GATEWAY.has(request.status) && !isErrorBody(body)) {
        reject(unreachable());
      } else {
        const error = isErrorBody(body) ? body.error : null;
        reject(
          new ApiFailure(
            request.status,
            error?.code ?? "unknown",
            error?.message ?? `The server answered with status ${request.status}.`,
          ),
        );
      }
    };
    request.send(form);
  });
}

/** The address of a film, a sound or a picture as it is, which plays and seeks. */
export function mediaUrl(path: string, slug?: string): string {
  return projectUrl(`/media/file?path=${encodeURIComponent(path)}`, slug);
}

/** A 3D model's still picture (stage 78). With its mark (`MediaItem.still`) the browser keeps it. */
export function stillUrl(path: string, mark?: string): string {
  return projectUrl(
    `/media/still?path=${encodeURIComponent(path)}${mark ? `&v=${encodeURIComponent(mark)}` : ""}`,
  );
}

/** A new draft id: 12 lower-case letters and digits, made in the browser. */
export const newDraftId = randomId;

export function editUrl(path: string): string {
  return "/edit/" + path.split("/").map(encodeURIComponent).join("/");
}

/** The address of an entry's page. */
export function entryUrl(path: string, heading?: string | null): string {
  const base = "/e/" + path.split("/").map(encodeURIComponent).join("/");
  return heading ? `${base}#${encodeURIComponent(heading)}` : base;
}

/** The address of a vault image, scaled to a width the server offers. */
export function imageUrl(path: string, width?: 320 | 640 | 1280, slug?: string): string {
  return projectUrl(`/images?path=${encodeURIComponent(path)}${width ? `&w=${width}` : ""}`, slug);
}

/** The address of a sample picture of one of the person's art styles (stage 34). */
export const artSampleUrl = (token: string): string => `/api/settings/art-styles/sample/${token}`;

/** The address of a picture made for an entry and not yet inserted (stage 29); the maker's own. */
export function pictureUrl(id: string, width?: number, slug?: string): string {
  return projectUrl(`/pictures/${id}${width ? `?w=${width}` : ""}`, slug);
}

/** The address of a new image on an agent's branch, for the inbox. */
export function branchImageUrl(branch: string, path: string): string {
  return projectUrl(
    `/images?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}&w=640`,
  );
}

/** A map as the server gives it: the map, its draft revision, and the names its features need. */
export interface LoadedMap {
  map: MapFile;
  revision: number;
  state: "published" | "unpublished" | "new";
  /** The blob of the map's file in the library, or "" when it is not there yet. */
  blob: string;
  /** Each entry's path and title, and its type when it has one (stage 54). */
  entries: Record<string, { path: string; title: string; type?: string }>;
  children: Record<string, string>;
  /** Where this map lies on other maps (stage 41); absent from an older server. */
  placedOn?: PlacedOn[];
}

/**
 * A place on another map whose "Map of this place" is this map: the map it is on, the feature or
 * group, its shapes there, and for a flat map, where that map lies on globes in its turn.
 */
export interface PlacedOn {
  map: { id: string; title: string; space: MapFile["space"] };
  feature: { id: string; kind: "marker" | "zone" | "path" | "group"; name: string | null };
  shapes: { points: [number, number][]; curve: boolean; closed: boolean }[];
  placedOn?: PlacedOn[];
}

/** The address of a map image at the size maps ask for: 4096, or 2560 on a small or modest device. */
export function mapImageUrl(path: string, size: 2560 | 4096, slug?: string): string {
  return projectUrl(`/images?path=${encodeURIComponent(path)}&w=${size}`, slug);
}

export const chronicleUrl = (id: string): string => `/chronicle/${id}`;
export const treeUrl = (id: string): string => `/tree/${id}`;
/** The page of a type's entries as a table (stage 36). */
export const typeUrl = (name: string): string => `/type/${encodeURIComponent(name)}`;

export const mapUrl = (id: string, feature?: string): string =>
  `/map/${id}${feature ? `?f=${encodeURIComponent(feature)}` : ""}`;

/** One saved version of the library, or of a file in it. */
export interface Version {
  commit: string;
  at: string;
  message: string;
  paths: string[];
  /** Who saved it (stage 31d). Absent from a server that does not say. */
  by?: { id: string | null; name: string };
}

export interface ImportResult {
  imported: { name: string; path: string; kind: "note" | "image" }[];
  clashes: { name: string; path: string }[];
  refused: { name: string; reason: string }[];
}

export const historyUrl = (path: string): string =>
  "/history/" + path.split("/").map(encodeURIComponent).join("/");

/** A sentence of a draft entry that an entry of the lore contradicts, with that entry's own words. */
export interface EntryDraftConflict {
  /** The paragraph it is in, counting from 0. */
  paragraph: number;
  path: string;
  title: string;
  quote: string;
}
/** A new entry drafted from what the author said. */
export interface EntryProposal {
  title: string;
  /** Where it may go, the best place first. */
  folders: string[];
  paragraphs: string[];
  /** What an entry like this would need, that he did not say. */
  notSaid: string[];
  conflicts: EntryDraftConflict[];
  /** The entry that already has this title, if one does. */
  existing: string | null;
  given: string[];
  links: { title: string; exists: boolean }[];
  model: string;
}
export interface EntryDraftCheck {
  conflicts: EntryDraftConflict[];
  existing: string | null;
  links: { title: string; exists: boolean }[];
}

/** A lore conversation, as the server keeps it. */
export interface LoreAddition {
  text: string;
  newPath: string | null;
  model: string;
  at: string;
}
export interface LoreTurn {
  question: string;
  answer: {
    paragraphs: {
      text: string;
      sources: string[];
      quotes: { path: string; text: string }[];
      grounded: boolean;
    }[];
    related: { path: string; why: string }[];
    missing: string;
    droppedQuotes: number;
  };
  given: string[];
  model: string;
  costUsd: number;
  at: string;
  addition: LoreAddition | null;
  kept: { path: string; at: string } | null;
  /** What was done to answer; null on turns from before it was kept. */
  trace?: { steps: LoreStep[]; reasoning: string; ms: number } | null;
}
/** One thing done while a question was answered: "Searched the library for …". */
export interface LoreStep {
  kind: string;
  text: string;
  detail?: string;
  entries?: string[];
}
/** What the server tells while it answers a question, as `POST /api/lore/stream` sends it. */
export type LoreEvent =
  | { type: "run"; run: string; conversation: string }
  | { type: "step"; n: number; step: LoreStep; active: boolean }
  | { type: "reasoning"; text: string }
  | { type: "writing"; chars: number };
export interface LoreConversation {
  id: string;
  title: string;
  at: string;
  turns: LoreTurn[];
}

/** Stage 77: one thing a check found, at words of the text. */
export interface LoreCheckFinding {
  id: string;
  kind: "contradiction" | "rule" | "maybe" | "new" | "agrees";
  anchor: string;
  at: number;
  comment: string;
  suggestion: string;
  name: string;
  source: { path: string; title: string; quote: string } | null;
  state: "open" | "fixed" | "intended";
}
export interface LoreCheck {
  id: string;
  title: string;
  at: string;
  /** The entry checked, or null for a text of its own. */
  path: string | null;
  text: string;
  passages: number;
  /** How many passages have not been looked at yet. */
  rest: number;
  statements: number;
  findings: LoreCheckFinding[];
  given: { path: string; title: string }[];
}
export interface LoreCheckAnswer {
  check: LoreCheck;
  gone: string[];
  mayFix: boolean;
}
export interface LoreCheckProgress {
  done: number;
  passages: number;
  statements: number;
  entries: number;
}
export interface LoreCheckSummary {
  id: string;
  title: string;
  at: string;
  path: string | null;
  left: number;
  open: number;
  clashes: number;
}

/** The Check a text tab, one check, or the tab with an entry chosen. */
/** Studio (stage 81): the shelf, a work, or one part of it. */
/** The look book's wall, or one entry's sheet (stage 81b). */
export const lookUrl = (path?: string, tab?: "prompt"): string =>
  path
    ? `/studio/looks/sheet?entry=${encodeURIComponent(path)}${tab ? `&tab=${tab}` : ""}`
    : "/studio/looks";
/** What the author saves of a sheet: the server fills in the rest. */
export type SaveLookInput = Pick<
  LookSheet,
  "path" | "lines" | "never" | "variants" | "refs" | "gaps"
>;
/** Workshop (stage 90): the shelf of boards, or one board. */
export const boardUrl = (board?: string): string => (board ? `/workshop/${board}` : "/workshop");
export const studioUrl = (work?: string, part?: string): string =>
  work ? `/studio/${work}${part ? `/${part}` : ""}` : "/studio";
/** What a part's page gets: the work, the part, its text and the entries it names. */
export interface WorkPartAnswer {
  work: Work;
  part: WorkPart;
  text: string;
  lore: MarginEntry[];
}
export const checkUrl = (id?: string): string => (id ? `/ask/check/${id}` : "/ask/check");
export const checkEntryUrl = (path: string): string =>
  `/ask/check?entry=${encodeURIComponent(path)}`;

export const askUrl = (id?: string): string => (id ? `/ask/${id}` : "/ask");

// ---- Question me (stage 80) --------------------------------------------------------------------

export interface QuestionAnswer {
  session: QuestionSessionView;
}

/** How far preparing a session has come. */
export interface QuestionProgress {
  step: "reading" | "origins" | "writing";
  entries: number;
}

export const questionUrl = (id?: string): string => (id ? `/ask/question/${id}` : "/ask/question");
/** Question me opened on one entry, from the entry's menu. */
export const questionEntryUrl = (path: string): string =>
  `/ask/question?entry=${encodeURIComponent(path)}`;

export interface Trait {
  kind: "voice" | "knows" | "believes" | "unknown";
  text: string;
  sources: string[];
  quotes: { path: string; text: string }[];
}
export interface CharacterProfile {
  entry: string;
  name: string;
  traits: Trait[];
  moment: { words: string; year: number | null };
  approvedAt: string;
  /** Stage 66: the voice the character speaks in, by provider. */
  voices?: Partial<Record<VoiceProvider, string>>;
}
export interface CharacterLine {
  text: string;
  sources: string[];
  quotes: { path: string; text: string }[];
  improvised: boolean;
  /** Stage 66: a spoken line that could not be checked against the entries. */
  unchecked?: boolean;
  /** Stage 70: said while free to improvise, so without sources it was invented. */
  free?: boolean;
}
export type TalkLine =
  | {
      who: "author";
      text: string;
      at?: string;
      voice?: boolean;
      /** Stage 68: changed after it was said, and answered again. */
      edited?: boolean;
      /** Stage 68: the character's other answers to this, without the one shown. */
      others?: CharacterReplyLine[][];
      /** Where the answer shown sits among all of them. */
      shown?: number;
    }
  | CharacterReplyLine;
export type CharacterReplyLine = {
  who: "character";
  kept: boolean;
  at?: string;
  voice?: boolean;
  cut?: boolean;
} & CharacterLine;
/** What the character has said so far, while an answer is written (stage 65). */
export type SayEvent = { type: "run"; run: string } | { type: "text"; lines: string[] };
/** A saved conversation with a character (stage 27). */
export interface CharacterTalk {
  id: string;
  entry: string;
  at: string;
  updatedAt: string;
  moment: { words: string; year: number | null };
  lines: TalkLine[];
  /** Stage 70: free to improvise beyond the entries; absent means kept to canon. */
  free?: boolean;
}
export interface TalkSummary {
  id: string;
  at: string;
  updatedAt: string;
  moment: { words: string; year: number | null };
  title: string;
  lines: number;
  kept: number;
}
export const talkUrl = (path: string): string =>
  "/talk/" + path.split("/").map(encodeURIComponent).join("/");

/** What the map page asks names and descriptions for: a feature to fill in, or a few to place. */
export interface GenerateAsk {
  kind: "marker" | "path" | "zone" | "label";
  at: [number, number];
  count: number;
  prompt: string | null;
  exclude: string | null;
  /** The looks it may take: styles of its kind, or marker icons as "set/name". */
  choices: { id: string; name: string }[];
  chronicle: string | null;
  year: number | null;
}

export interface GeneratedFeature {
  name: string;
  description: string;
  choice: string | null;
  basis: { path: string; quote: string }[];
}

export interface Discovery {
  id: string;
  at: [number, number];
  kind: string;
  name: string;
  description: string;
  basis: { path: string; quote: string }[];
  conflicts: string[];
  art: boolean;
  model: string;
  /** What it is at its place: an inn, a ford. */
  role?: string;
  /** The point of interest it was found at. */
  spot?: { kind: string; title: string };
}
/** A place to explore, as it is sent: what Frontier read from the map about it. */
export interface SpotAsk {
  at: [number, number];
  kind: string;
  title: string;
  lines: string[];
  features: string[];
}
export const discoveryArtUrl = (map: string, id: string): string =>
  projectUrl(`/maps/${map}/discoveries/${id}/art`);

/** The whole library as a zip of the vault. */
export const libraryZipUrl = (): string => projectUrl("/export/library.zip");

/** Who wrote a comment, a reply or a resolve: the name, and the role they have now (null once they left). */
export interface CommentPerson {
  id: string;
  name: string;
  role: ProjectRole | null;
}

export interface CommentReply {
  id: string;
  text: string;
  at: string;
  editedAt: string | null;
  author: CommentPerson;
  /** What the person asking may do to it, as the server decides. */
  can: { edit: boolean; delete: boolean };
}

/** A comment thread on an entry (stage 31e): a comment on a passage or the whole entry, with replies. */
export interface PassageComment {
  id: string;
  path: string;
  /** The passage; empty for a comment on the whole entry. */
  quote: string;
  prefix: string;
  suffix: string;
  text: string;
  /** "me": shared with the project; "ai": its writer's own, for the writing help. */
  for: "me" | "ai";
  /** From before sharing: only writers and owners see it, until it is shared with everyone. */
  legacy: boolean;
  at: string;
  editedAt: string | null;
  author: CommentPerson;
  resolved: { by: CommentPerson; at: string } | null;
  replies: CommentReply[];
  can: { edit: boolean; delete: boolean; resolve: boolean; hand: boolean; share: boolean };
}

export interface NewComment {
  path: string;
  quote: string;
  prefix: string;
  suffix: string;
  text: string;
  for: "me" | "ai";
}

export type ExportKind = "site" | "docx" | "pdf" | "markdown" | "json" | "slides";

export interface ExportPick {
  title: string;
  folder?: string;
  paths?: string[];
}

/** Makes an export and saves it as a file, under the name the server gives it. */
export async function downloadExport(kind: ExportKind, pick: ExportPick): Promise<void> {
  let res: Response;
  const address = projectUrl(`/export/${kind}`);
  try {
    res = await fetch(address, {
      method: "POST",
      credentials: "same-origin",
      headers: headers({ headers: { "content-type": "application/json" } }, address),
      body: JSON.stringify(pick),
    });
  } catch {
    throw unreachable();
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ErrorBody | null;
    throw new ApiFailure(
      res.status,
      body?.error.code ?? "unknown",
      body?.error.message ?? `The server answered with status ${res.status}.`,
    );
  }
  const name =
    decodeURIComponent(
      /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "",
    ) || `export.${kind === "site" ? "zip" : kind}`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** One finding of a consultation, and what the author did with it (stage 24). */
export interface ConsultFinding {
  id: string;
  kind: "contradiction" | "rule" | "dependency" | "clarity" | "gap" | "voice" | "structure";
  severity: "note" | "concern" | "problem";
  /** Checked: a quote was found in another entry. Opinion: taste. Unverified: a claim without one. */
  certainty: "checked" | "opinion" | "unverified";
  anchor: string;
  comment: string;
  suggestion: string;
  sources: { path: string; title: string; quote: string }[];
  state: "open" | "applied" | "dismissed";
  /** Whether a comment was made from it. */
  commented: boolean;
  /** The words an applied suggestion replaced, and the words put in their place. */
  applied: { before: string; after: string } | null;
  asks: { question: string; reply: string; checked: boolean }[];
}

/** A consultation, as the server keeps it. */
export interface ConsultReview {
  id: string;
  path: string;
  at: string;
  /** What was read: the changes, the whole entry, or a selected passage. */
  scope: "edits" | "content" | "passage";
  focus: "edits" | "content";
  summary: string;
  overall: "no_issues" | "minor" | "needs_attention";
  edits: {
    hunk: string;
    verdict: "better" | "neutral" | "worse" | "risky";
    reason: string;
    after: string;
  }[];
  findings: ConsultFinding[];
  given: { path: string; title: string }[];
  changed: number;
  typos: number;
  partial: boolean;
  droppedFindings: number;
  droppedQuotes: number;
}

/** What the author did with a finding; any part may be given. */
export interface ConsultChange {
  state?: ConsultFinding["state"];
  commented?: boolean;
  applied?: { before: string; after: string } | null;
  ask?: { question: string; reply: string; checked: boolean };
}
