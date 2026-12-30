import {
  type CardKind,
  CARD_KIND_NAMES,
  CARD_STANDING_NAMES,
  type CardView,
} from "@frontier/schema";
import { CircleQuestionMark, Gavel, Image, Lightbulb, type LucideIcon } from "lucide-react";
import { imageUrl } from "../../api.ts";
import { Icon } from "../ui/Icon.tsx";

export const KIND_ICONS: Record<CardKind, LucideIcon> = {
  idea: Lightbulb,
  question: CircleQuestionMark,
  decision: Gavel,
  picture: Image,
};

/** Whose card it is, in a word: You, another person, or the app that suggested it. */
export const saidBy = (c: Pick<CardView, "by" | "app" | "who">): string =>
  c.by === "app" ? (c.app ?? "A chat") : (c.who ?? "You");

export const cardClass = (c: CardView): string =>
  `ws-card ws-${c.kind}${c.standing === "aside" ? " is-aside" : ""}`;

/** What a card shows, wherever it is drawn: its picture, words, who said it and where it stands. */
export function CardFace({ card: c }: { card: CardView }) {
  return (
    <>
      {c.picture && (
        <img
          className="ws-picture"
          src={imageUrl(c.picture, 640)}
          alt=""
          loading="lazy"
          draggable={false}
        />
      )}
      {c.text && (
        <p className="ws-text" dir="auto">
          {c.text}
        </p>
      )}
      <span className="ws-meta">
        <span className="ws-kind" title={CARD_KIND_NAMES[c.kind]}>
          <Icon icon={KIND_ICONS[c.kind]} size="sm" />
          <span className="sr-only">{CARD_KIND_NAMES[c.kind]}, said by </span>
        </span>
        <span>{saidBy(c)}</span>
        {c.standing !== "board" && (
          <b className={`ws-standing is-${c.standing}`}>{CARD_STANDING_NAMES[c.standing]}</b>
        )}
      </span>
    </>
  );
}
