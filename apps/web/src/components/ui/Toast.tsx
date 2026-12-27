import { X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { LEAVE, useLeave } from "../../motion.ts";
import { IconButton } from "./IconButton.tsx";
import "./Toast.css";

export interface ToastOptions {
  message: string;
  /** One action offered with the message, such as Undo. */
  action?: { label: string; run: () => void };
  /** How long it stays, in milliseconds. A toast with an action stays longer by default. */
  duration?: number;
}

type Shown = ToastOptions & { id: number };

const Context = createContext<(options: ToastOptions) => void>(() => undefined);

/** Shows a short message at the bottom of the screen, read out by screen readers. */
export const useToast = () => useContext(Context);

/**
 * One message at a time. It stays while it is pointed at or holds the focus, and a message without
 * an action never takes the place of one with an action, such as Undo: it is shown after it.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Shown | null>(null);
  const [held, setHeld] = useState(false);
  const now = useRef<Shown | null>(null);
  /** The plain message that waits for the one with an action to go; the latest only. */
  const next = useRef<Shown | null>(null);
  const counter = useRef(0);
  /** The last message went because its time was up: then it fades. */
  const timedOut = useRef(false);
  const over = useRef({ pointer: false, focus: false });

  const put = useCallback((shown: Shown | null) => {
    now.current = shown;
    over.current = { pointer: false, focus: false };
    setHeld(false);
    setToast(shown);
    if (shown) timedOut.current = false;
  }, []);

  const close = useCallback(() => {
    const waiting = next.current;
    next.current = null;
    put(waiting);
  }, [put]);

  const show = useCallback(
    (options: ToastOptions) => {
      const shown = { ...options, id: ++counter.current };
      if (now.current?.action && !options.action) {
        next.current = shown;
        return;
      }
      next.current = null;
      put(shown);
    },
    [put],
  );

  useEffect(() => {
    if (!toast || held) return;
    const wait = toast.duration ?? (toast.action ? 8000 : 4000);
    const timer = window.setTimeout(() => {
      timedOut.current = next.current === null;
      close();
    }, wait);
    return () => window.clearTimeout(timer);
  }, [toast, held, close]);

  const hold = (what: "pointer" | "focus", on: boolean) => {
    over.current[what] = on;
    setHeld(over.current.pointer || over.current.focus);
  };

  return (
    <Context.Provider value={show}>
      {children}
      {/* Always in the page, so screen readers hear each new message in it. */}
      <div className="ui-toasts" role="status" aria-live="polite">
        {toast && (
          <Bubble
            key={toast.id}
            toast={toast}
            onHold={hold}
            onClose={close}
            fades={() => timedOut.current}
          />
        )}
      </div>
    </Context.Provider>
  );
}

function Bubble({
  toast,
  onHold,
  onClose,
  fades,
}: {
  toast: ToastOptions;
  /** The pointer or the focus is on it, or no longer. */
  onHold: (what: "pointer" | "focus", on: boolean) => void;
  onClose: () => void;
  /** Asked as it goes: whether its time was up, not pressed away or followed by another. */
  fades: () => boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLeave(box, LEAVE.fade, fades);
  return (
    <div
      className="ui-toast"
      ref={box}
      onPointerEnter={() => onHold("pointer", true)}
      onPointerLeave={() => onHold("pointer", false)}
      onFocus={() => onHold("focus", true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHold("focus", false);
      }}
    >
      <span className="ui-toast-message">{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className="plain ui-toast-action"
          onClick={() => {
            onClose();
            toast.action!.run();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <IconButton label="Dismiss" icon={X} size="sm" className="ui-toast-close" onClick={onClose} />
    </div>
  );
}
