import { NavLink } from "../../nav.tsx";
import "./LoreCheck.css";

/** The two things Ask does: answer a question, and check a text against the lore (stage 77). */
export function AskTabs() {
  return (
    <nav className="ask-tabs" aria-label="Ask the lore">
      <NavLink to="/ask" end>
        Ask
      </NavLink>
      <NavLink to="/ask/check" end>
        Check a text
      </NavLink>
    </nav>
  );
}
