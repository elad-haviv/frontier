/**
 * An interactive page (stage 73), run in a sandbox: its scripts run, in an origin of their own,
 * with no way to Frontier's pages, cookies or the network beyond its own files (the server's
 * policy says so too, `routes/media.ts`). Shown full in the page, or inside an entry.
 */
import { Maximize, RotateCw, ShieldCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiFailure, api } from "../../api.ts";
import { IconButton } from "../ui/IconButton.tsx";
import "./media.css";

/** The sandbox the frame gets: scripts and pointer lock, never the app's own origin. */
export const PAGE_SANDBOX = "allow-scripts allow-pointer-lock";

export function WebPageFrame({
  path,
  title,
  reload = 0,
  className,
}: {
  path: string;
  title: string;
  /** Changed to load the page again. */
  reload?: number;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setProblem(null);
    api
      .webPageLink(path)
      .then((r) => live && setUrl(r.url))
      .catch((err: unknown) => {
        if (live)
          setProblem(err instanceof ApiFailure ? err.message : "The page could not be opened.");
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (problem) return <p className="web-page-problem">{problem}</p>;
  if (!url) return <div className={`web-page-frame is-loading ${className ?? ""}`} />;
  return (
    <iframe
      key={reload}
      className={`web-page-frame ${className ?? ""}`}
      src={url}
      title={title}
      sandbox={PAGE_SANDBOX}
      allow="fullscreen"
      referrerPolicy="no-referrer"
    />
  );
}

/** An interactive page over the whole page, with a thin bar to reload, go full screen or close. */
export function WebPageView({
  path,
  name,
  onClose,
}: {
  path: string;
  name: string;
  onClose: () => void;
}) {
  const [reload, setReload] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    close.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [onClose]);
  return (
    <div className="web-page-view" role="dialog" aria-modal="true" aria-label={name} ref={box}>
      <div className="web-page-bar">
        <b>
          <span aria-hidden="true">&lt;/&gt; </span>
          {name}
        </b>
        <span className="web-page-note muted">
          <ShieldCheck size={14} aria-hidden="true" /> Runs in a sandbox: no access to Frontier or
          the internet
        </span>
        <IconButton label="Reload" icon={RotateCw} onClick={() => setReload((r) => r + 1)} />
        <IconButton
          label="Full screen"
          icon={Maximize}
          className="web-page-full"
          onClick={() => void box.current?.requestFullscreen?.().catch(() => undefined)}
        />
        <IconButton ref={close} label="Close" icon={X} onClick={onClose} />
      </div>
      <WebPageFrame path={path} title={name} reload={reload} />
    </div>
  );
}
