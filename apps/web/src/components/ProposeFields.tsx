import { ActionButton } from "./ui/ActionButton.tsx";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Link } from "../nav.tsx";
import { api, ApiFailure } from "../api.ts";
import { useRefresh } from "./Shell.tsx";

/**
 * Asks the AI for the dates and type the entry's published text states. Someone with no AI key on
 * this device is asked for one in place first, then the proposals are made.
 */
export function ProposeFields({ path }: { path: string }) {
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ made: number } | { error: string } | null>(null);

  async function run() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await api.proposeFields(path));
      refresh();
    } catch (err) {
      setResult({ error: err instanceof ApiFailure ? err.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="propose">
      <ActionButton type="button" className="propose-button" disabled={busy} onClick={run}>
        <Sparkles size={13} aria-hidden="true" />
        {busy ? "Reading the entry…" : "Propose fields"}
      </ActionButton>
      {result && "error" in result && <span className="error"> {result.error}</span>}
      {result && "made" in result && (
        <span className="muted">
          {" "}
          {result.made === 0 ? (
            "Nothing new to propose."
          ) : (
            <>
              {result.made} proposed. <Link to="/inbox">Decide in the inbox</Link>
            </>
          )}
        </span>
      )}
    </span>
  );
}
