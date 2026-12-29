import { languageName, readTranslations } from "@frontier/vault";
import type { EntryResponse } from "@frontier/schema";
import { useMemo } from "react";
import { api, entryUrl } from "../../api.ts";
import { Link } from "../../nav.tsx";
import { useAsync } from "../../useAsync.ts";
import "./LanguageNames.css";

/** What the entry is called in other languages (stage 89), a row each under its title. */
export function LanguageNames({ text, links }: { text: string; links: EntryResponse["links"] }) {
  const items = useMemo(() => readTranslations(text).items, [text]);
  if (items.length === 0) return null;
  return (
    <dl className="fields language-names" aria-label="In other languages">
      {items.map((t, i) => {
        const found = links.find((l) => l.raw === t.in);
        const name = languageName(t.in);
        return (
          <div key={i}>
            <dt>
              {found?.kind === "resolved" && found.target ? (
                <Link to={entryUrl(found.target)} className="link-resolved">
                  {name}
                </Link>
              ) : (
                name
              )}
            </dt>
            <dd>
              <bdi className="language-name">{t.name}</bdi>
              {t.means && (
                <>
                  {" "}
                  <bdi>“{t.means}”</bdi>
                </>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** On a language's own page: every entry with a name in it. Nothing shows when none has one. */
export function NamesInLanguage({ path }: { path: string }) {
  const found = useAsync(() => api.namesIn(path), `names-in:${path}`);
  if (found.state !== "ready" || found.value.names.length === 0) return null;
  return (
    <section className="names-in" aria-labelledby="names-in-title">
      <h2 id="names-in-title">Names in this language</h2>
      <ul>
        {found.value.names.map((n, i) => (
          <li key={i}>
            <span>
              <bdi className="language-name">{n.name}</bdi>
              {n.means && <bdi className="names-in-means">“{n.means}”</bdi>}
            </span>
            <Link to={entryUrl(n.path)}>{n.title}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
