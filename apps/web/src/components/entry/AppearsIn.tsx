import { STANDING_NAMES } from "@frontier/schema";
import { api, studioUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { useAsync } from "../../useAsync.ts";
import "../../pages/Studio.css";

/**
 * The Studio works that name this entry (stage 81). Kept apart from backlinks: a work is not part
 * of the lore, it only stands on it. Shown to those who can write; nothing shows when no work
 * names the entry.
 */
export function AppearsIn({ path }: { path: string }) {
  const found = useAsync(() => api.appearsIn(path), `appears:${path}`);
  if (found.state !== "ready" || found.value.works.length === 0) return null;
  return (
    <p className="st-appears">
      Appears in · Studio:{" "}
      {found.value.works.map((w, i) => (
        <span key={w.work}>
          {i > 0 && " · "}
          <Link to={studioUrl(w.work, w.parts[0]?.id)}>{w.title}</Link>
          <span className="muted">
            {w.parts.length === 1
              ? `, ${w.parts[0]!.title || "one part"}`
              : `, ${w.parts.length} parts`}{" "}
            ({STANDING_NAMES[w.standing].toLowerCase()})
          </span>
        </span>
      ))}
    </p>
  );
}
