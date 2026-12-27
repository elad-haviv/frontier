import "../../pages/Looks.css";
import { lookUrl, studioUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";

/** Where a passage waits between a work's page and the prompt builder, on this device. */
export const PASSAGE_KEY = "frontier.studio.passage";

/** Studio's two rooms: the works, and the look book. */
export function StudioTabs({ at }: { at: "works" | "looks" }) {
  return (
    <nav className="lk-tabs" aria-label="Studio">
      <Link to={studioUrl()} aria-current={at === "works" ? "page" : undefined}>
        Works
      </Link>
      <Link to={lookUrl()} aria-current={at === "looks" ? "page" : undefined}>
        Look book
      </Link>
    </nav>
  );
}
