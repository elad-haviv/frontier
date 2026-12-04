import { FOLDER_COLOR_NAMES, type FolderColor } from "@frontier/schema";
import { Check } from "lucide-react";
import { Icon } from "./ui/Icon.tsx";
import "./ColourSwatches.css";

/**
 * The eight named colours as round buttons, after one for none: a folder's "No colour", a type's
 * "Automatic" (stage 37). Each is a toggle; the chosen one is ticked.
 */
export function ColourSwatches({
  value,
  none,
  label,
  onChange,
}: {
  value: FolderColor | undefined;
  /** What the first button, for no colour of its own, is called. */
  none: string;
  /** The group's name for screen readers, such as "Colour of person". */
  label?: string;
  onChange: (color: FolderColor | undefined) => void;
}) {
  return (
    <div className="folder-colors" role="group" aria-label={label}>
      <button
        type="button"
        className="folder-color is-none"
        aria-pressed={value === undefined}
        aria-label={none}
        title={none}
        onClick={() => onChange(undefined)}
      >
        {value === undefined && <Icon icon={Check} size="sm" />}
      </button>
      {FOLDER_COLOR_NAMES.map((color: FolderColor) => (
        <button
          key={color}
          type="button"
          className={`folder-color folder-tint-${color}`}
          aria-pressed={value === color}
          aria-label={color}
          title={color}
          onClick={() => onChange(color)}
        >
          {value === color && <Icon icon={Check} size="sm" />}
        </button>
      ))}
    </div>
  );
}
