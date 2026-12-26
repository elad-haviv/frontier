import { NavLink } from "../../nav.tsx";
import "./LoreCheck.css";

/**
 * The three things Ask does: answer a question, check a text against the lore (stage 77), and
 * question the author on their own lore (stage 80).
 */
export function AskTabs() {
  return (
    <nav className="ask-tabs" aria-label="Ask the lore">
      <NavLink to="/ask" end>
        Ask
      </NavLink>
      <NavLink to="/ask/check" end>
        Check a text
      </NavLink>
      <NavLink to="/ask/question">Question me</NavLink>
    </nav>
  );
}
