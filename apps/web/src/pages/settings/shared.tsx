/** What the sections of Settings share: the sections, the settings read once, and saving. */
import {
  AI_PROVIDER_KINDS,
  type AiProviderKind,
  type AiTaskName,
  type SettingsResponse,
} from "@frontier/schema";
import { Check } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ApiFailure } from "../../api.ts";
import { Icon } from "../../components/ui/Icon.tsx";

export interface Section {
  path: string;
  title: string;
  group: "This project" | "You" | "AI" | "This device";
  /** Whether it shows with no connection. */
  offline: boolean;
}

/**
 * Settings, regrouped (stage 31b). What belongs to the project (its name and address, its types
 * and dates, its backups) is under "This project", which only shows inside a project; what is
 * yours (the profile, how you sign in, which models you use, what you spent) is under "You";
 * and what only this device holds (the keys, the offline copy) is under "This device". "You" and
 * "This device" open with or without a project, at `/settings/...` and at `/p/<slug>/settings/...`.
 *
 * Stage 67: everything about AI is under "AI", in the order it is set up: the key (still kept on
 * this device, and still open with no connection), the model for each task, the art styles,
 * proposing fields, the apps that reach Frontier, and what it cost. It opens like "You".
 */
export const SECTIONS: Section[] = [
  { path: "members", title: "Members", group: "This project", offline: false },
  { path: "general", title: "General", group: "This project", offline: false },
  { path: "types", title: "Types and dates", group: "This project", offline: false },
  { path: "travel", title: "Travel", group: "This project", offline: false },
  { path: "backups", title: "Backups and export", group: "This project", offline: false },
  { path: "profile", title: "Profile", group: "You", offline: false },
  { path: "account", title: "Signing in", group: "You", offline: false },
  { path: "you/keep-going", title: "Keep going", group: "You", offline: false },
  { path: "ai/keys", title: "AI keys", group: "AI", offline: true },
  { path: "ai/models", title: "Models", group: "AI", offline: false },
  { path: "ai/art-styles", title: "Art styles", group: "AI", offline: false },
  { path: "ai/proposing", title: "Proposing fields", group: "AI", offline: false },
  { path: "ai/question-me", title: "Question me", group: "AI", offline: false },
  { path: "ai/apps", title: "AI apps", group: "AI", offline: false },
  { path: "ai/spending", title: "Spending", group: "AI", offline: false },
  { path: "device/offline", title: "Offline copy", group: "This device", offline: true },
  { path: "device/notifications", title: "Notifications", group: "This device", offline: false },
];

/**
 * The sections that can open: those of the project only where a project is open, and not
 * Proposing fields (it proposes changes to the project, on publish or for a folder) for a reader.
 */
export const sectionsFor = (inProject: boolean, canWrite = true): Section[] =>
  SECTIONS.filter(
    (s) => (inProject || s.group !== "This project") && (canWrite || s.path !== "ai/proposing"),
  );

/** Addresses of sections that moved, to where they are now (old bookmarks and links still work). */
export function movedSection(rest: string): string | null {
  // Stage 67: the AI sections moved under "AI".
  if (rest === "ai/providers" || rest === "device/ai-keys") return "ai/keys";
  if (rest === "you/ai-spending") return "ai/spending";
  if (rest === "ai/folder-run" || rest === "you/folder-run") return "ai/proposing";
  if (rest === "you/ai-apps") return "ai/apps";
  if (rest === "device") return "device/offline";
  // The server's own address for this section, where its Google trips come back (stage 31c).
  if (rest === "you/signing-in") return "account";
  // The library's sections became the project's, and Keep going is yours (stage 31b).
  if (rest === "library/types") return "types";
  if (rest === "library/backups") return "backups";
  if (rest === "library/keep-going") return "you/keep-going";
  const models = /^you\/ai-models(\/(?:extraction|conversation|characters|art))?$/.exec(rest);
  if (models) return `ai/models${models[1] ?? ""}`;
  return null;
}

export const TASKS: { task: AiTaskName; title: string; about: string }[] = [
  {
    task: "extraction",
    title: "Proposing fields",
    about: "Reads an entry and suggests dates, types and relations for the inbox.",
  },
  {
    task: "conversation",
    title: "Lore conversations",
    about: "Ask, writing help, exploring a map, and comments.",
  },
  {
    task: "characters",
    title: "Character chats",
    about:
      "Talking with characters and drafting their profiles. Uses the Lore conversations model until you choose one.",
  },
  {
    task: "art",
    title: "Concept art",
    about: "Pictures for entries and discoveries, made when you ask.",
  },
];

export const taskTitle = (task: string) => TASKS.find((t) => t.task === task)?.title ?? task;

export interface SettingsData {
  settings: SettingsResponse | null;
  /** Why the settings could not be read, or null. */
  error: ApiFailure | null;
  reload: () => Promise<void>;
}

const Data = createContext<SettingsData>({
  settings: null,
  error: null,
  reload: async () => undefined,
});
export const SettingsDataProvider = Data.Provider;
export const useSettingsData = () => useContext(Data);

export const message = (err: unknown) =>
  err instanceof ApiFailure ? err.message : "Something went wrong.";

/** Dollars, with small amounts said as such. */
export const usd = (n: number) => (n > 0 && n < 0.01 ? "under $0.01" : `$${n.toFixed(2)}`);

/** A price per million tokens: "$3", "$0.15", "free". */
export function perMillion(n: number | null): string {
  if (n === null) return "?";
  if (n === 0) return "free";
  return `$${n >= 10 ? n.toFixed(0) : n >= 1 ? String(Math.round(n * 100) / 100) : String(n)}`;
}

/** "1M", "200K" tokens. */
export function tokens(n: number | null): string | null {
  if (n === null) return null;
  if (n >= 1_000_000) return `${Math.round(n / 100_000) / 10}M`.replace(".0M", "M");
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return String(n);
}

/** Two letters and a colour for each kind of provider: no logos are fetched from anywhere. */
const MARKS: Record<AiProviderKind, string> = {
  openrouter: "OR",
  anthropic: "An",
  openai: "OA",
  google: "Go",
  xai: "xA",
  mistral: "Mi",
  deepseek: "DS",
  groq: "Gq",
  fal: "fa",
};

export function ProviderMark({ kind, size = "md" }: { kind: AiProviderKind; size?: "sm" | "md" }) {
  return (
    <span className={`provider-mark provider-${kind} provider-mark-${size}`} aria-hidden="true">
      {MARKS[kind]}
    </span>
  );
}

export const kindLabel = (kind: AiProviderKind) => AI_PROVIDER_KINDS[kind].label;

/** Whether the window is wide enough for the settings rail (the app's own wide breakpoint). */
const WIDE = "(min-width: 48rem)";
export function useWide(): boolean {
  return useSyncExternalStore(
    (l) => {
      const q = window.matchMedia(WIDE);
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => window.matchMedia(WIDE).matches,
  );
}

/** "✓ Saved" beside a control, for two seconds after a save. */
export function Saved({ at }: { at: number }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!at) return;
    setShown(true);
    const timer = window.setTimeout(() => setShown(false), 2000);
    return () => window.clearTimeout(timer);
  }, [at]);
  return (
    <span className="saved-mark" role="status">
      {shown && (
        <>
          <Icon icon={Check} size="sm" /> Saved
        </>
      )}
    </span>
  );
}

/**
 * Saving one control as it changes: `run` sends it; on success the mark shows, on failure the
 * error is kept for the control to show under itself and the caller puts the stored value back.
 */
export function useAutoSave() {
  const [savedAt, setSavedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const run = useCallback(async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      if (live.current) setSavedAt(Date.now());
      return true;
    } catch (err) {
      if (live.current) setError(message(err));
      return false;
    } finally {
      if (live.current) setBusy(false);
    }
  }, []);
  return { run, savedAt, error, setError, busy };
}

/** The card a section shows when it needs the server and there is no connection. */
export function NeedsConnection({ children }: { children?: ReactNode }) {
  return (
    <div className="settings-offline-card">
      <p>
        <strong>Needs a connection.</strong>{" "}
        {children ?? "These settings live on your server. They open when you're connected."}
      </p>
    </div>
  );
}

/** "2 minutes ago", "yesterday", or a date. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
