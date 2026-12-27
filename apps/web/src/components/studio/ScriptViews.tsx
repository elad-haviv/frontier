import { Clapperboard, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useCopyText } from "../CopyText.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Menu, MenuHeading, MenuItem } from "../ui/Menu.tsx";
import { clock, HOLD, narrationOf, PACE, PACE_KEY, type Shot, shotsOf, wordsOf } from "./shots.ts";

const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** The reading pace, in words a minute, kept on this device. */
export function usePace(): [number, (pace: number) => void] {
  const [pace, setPace] = useState(() => {
    const kept = Number(localStorage.getItem(PACE_KEY));
    return kept >= 60 && kept <= 300 ? kept : PACE;
  });
  return [
    pace,
    (next) => {
      setPace(next);
      if (next >= 60 && next <= 300) localStorage.setItem(PACE_KEY, String(next));
    },
  ];
}

/** A script as a table of shots, read from its text. Editing stays on the page. */
export function ShotTable({
  text,
  entries,
  onShow,
  onPrompt,
  onAdd,
}: {
  text: string;
  /** The entries the part names, to make a shot's picture prompt from one's look sheet. */
  entries: { path: string; title: string }[];
  /** Opens the page at a shot. */
  onShow: (shot: Shot) => void;
  onPrompt: (path: string, shot: Shot) => void;
  onAdd: () => void;
}) {
  const [pace, setPace] = usePace();
  const shots = useMemo(() => shotsOf(text, pace >= 60 ? pace : PACE), [text, pace]);
  const total = shots.reduce((sum, s) => sum + s.seconds, 0);
  const pictures = shots.reduce((sum, s) => sum + s.pictures, 0);
  const bare = shots.filter((s) => s.visual === "").length;

  if (shots.length === 0) {
    return (
      <div className="st-way sc-first">
        <h2>No shots yet</h2>
        <p>
          A shot starts with a line in square brackets that says what is seen. What you write under
          it is the narration.
        </p>
        <pre>
          {
            "[Visual: Slow pan over the violet fields.]\n[Audio: Strings and wind chimes.]\nHigh above the plateaus…"
          }
        </pre>
        <button type="button" className="st-button is-primary" onClick={onAdd}>
          <Icon icon={Plus} size="sm" /> Add a shot
        </button>
      </div>
    );
  }

  return (
    <div className="sc-shots">
      <p className="sc-sum">
        <span>
          <b>{clock(total)}</b> of narration · {count(shots.length, "shot")} · about{" "}
          {count(pictures, "picture")}
        </span>
        <label>
          Words a minute
          <input
            type="number"
            min={60}
            max={300}
            step={5}
            value={pace}
            onChange={(e) => setPace(Number(e.target.value))}
          />
        </label>
      </p>
      {bare > 0 && (
        <p className="st-hint">
          {count(bare, "stretch", "stretches")} of narration {bare === 1 ? "has" : "have"} no visual
          line yet.
        </p>
      )}
      <ol className="sc-table" aria-label="Shots">
        <li className="sc-head" aria-hidden="true">
          <span>#</span>
          <span>Narration</span>
          <span>Visual and audio</span>
          <span>Time</span>
        </li>
        {shots.map((s) => (
          <li key={`${s.n}:${s.from}`} className="sc-shot">
            <span className="sc-n">{s.n}</span>
            <div className="sc-narration">
              {s.heading && <small>{s.heading}</small>}
              {s.narration ? (
                <p title={s.narration}>{s.narration}</p>
              ) : (
                <p className="muted">No narration.</p>
              )}
              {s.voice && <small className="sc-voice">Voice: {s.voice}</small>}
            </div>
            <div className="sc-visual">
              {s.visual ? <p>{s.visual}</p> : <p className="sc-missing">No visual line yet.</p>}
              <p className="sc-audio">♪ {s.audio || "continues"}</p>
            </div>
            <div className="sc-time">
              <b>{clock(s.start)}</b>
              <span>{s.seconds} s</span>
              {s.seconds > HOLD && (
                <small title={`So that no picture is held longer than ${HOLD} seconds.`}>
                  about {count(s.pictures, "picture")}
                </small>
              )}
            </div>
            <p className="sc-tools">
              <button type="button" className="quiet" onClick={() => onShow(s)}>
                Show on the page
              </button>
              {s.visual &&
                (entries.length > 0 ? (
                  <Menu
                    label={`Picture prompt for shot ${s.n}`}
                    text="Picture prompt"
                    icon={Clapperboard}
                    align="start"
                  >
                    <MenuHeading>Whose look sheet?</MenuHeading>
                    {entries.map((e) => (
                      <MenuItem key={e.path} onSelect={() => onPrompt(e.path, s)}>
                        {e.title}
                      </MenuItem>
                    ))}
                  </Menu>
                ) : (
                  <small className="muted">
                    Name an entry in this part to make a picture prompt.
                  </small>
                ))}
            </p>
          </li>
        ))}
      </ol>
      <p className="st-row">
        <button type="button" className="st-button" onClick={onAdd}>
          <Icon icon={Plus} size="sm" /> Add a shot
        </button>
      </p>
    </div>
  );
}

/** The narration alone, as a voice reads it. */
export function NarrationOnly({ text }: { text: string }) {
  const [pace] = usePace();
  const copier = useCopyText("the narration");
  const narration = useMemo(() => narrationOf(shotsOf(text)), [text]);
  const words = wordsOf(narration);
  if (narration === "") {
    return <p className="muted st-empty">There is no narration in this part yet.</p>;
  }
  return (
    <div className="sc-narr">
      <p className="sc-sum">
        <span>
          {count(words, "word")} · about <b>{clock((words / pace) * 60)}</b> at {pace} words a
          minute
        </span>
        <button type="button" className="st-button" onClick={() => void copier.copy(narration)}>
          Copy the narration
        </button>
      </p>
      {copier.box}
      <div className="sc-narr-text">
        {narration.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      <p className="st-hint">
        Read only: the visual and audio lines and the headings are left out. Change the words on the
        page.
      </p>
    </div>
  );
}
