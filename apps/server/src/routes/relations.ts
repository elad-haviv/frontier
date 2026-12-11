import type { RouteApp } from "../projects/facade.js";
import {
  ClearRelationsRequest,
  findKind,
  kindsOf,
  type RelationsResponse,
  type TreesFile,
} from "@frontier/schema";
import { isNote, readRelations, setRelations } from "@frontier/vault";
import type { Services } from "../app.js";
import { overlay } from "../entries/overlay.js";
import { collectRelations, personFor } from "../relations/collect.js";

/**
 * Relations (stage 30, stage 63): who the trees' ties name, the relations entries still write
 * (read only, to copy into trees), the AI's proposals, and taking the old lists out of entries.
 * Trees keep their own ties in the trees file; nothing here writes a tie.
 */
export function relationRoutes(app: RouteApp, s: Services): void {
  const changed = () => s.status.drafts(s.drafts.count(), 0);
  const madeKinds = () => (s.libraryFiles.current("trees").file as TreesFile).kinds;

  /** Every note's path and the text the author sees, with the file list links resolve against. */
  async function library() {
    const { added, removed } = overlay(s);
    const notes: { path: string; text: string }[] = [];
    for (const note of s.index.allNotes()) {
      if (removed.includes(note.path)) continue;
      notes.push({ path: note.path, text: note.text });
    }
    const drafted = new Map<string, string>();
    for (const d of s.drafts.list()) {
      if (d.kind !== "delete" && !d.binary && isNote(d.path))
        drafted.set(d.path, await s.drafts.text(d.id));
    }
    for (const n of notes) if (drafted.has(n.path)) n.text = drafted.get(n.path)!;
    for (const path of added)
      if (isNote(path) && drafted.has(path)) notes.push({ path, text: drafted.get(path)! });
    const files = [...s.index.files.filter((f) => !removed.includes(f)), ...added];
    return { notes, files };
  }

  app.get("/api/relations", async (): Promise<RelationsResponse> => {
    const { notes, files } = await library();
    const kinds = kindsOf(madeKinds());
    const r = collectRelations({ notes, files, schema: s.index.schema, kinds });
    const people = new Map(r.people.map((p) => [p.key, p]));
    const texts = new Map(notes.map((n) => [n.path, n.text]));
    const person = (key: string) => {
      if (!people.has(key)) people.set(key, personFor(key, texts.get(key) ?? null, s.index.schema));
    };
    // Stage 63: everyone the trees' own ties name.
    for (const t of (s.libraryFiles.current("trees").file as TreesFile).trees) {
      for (const x of t.ties ?? []) {
        person(x.a);
        person(x.b);
        if (x.with) person(x.with);
      }
      for (const c of t.cards ?? []) person(c);
    }
    // Stage 33: what the AI proposed, as facts with where to decide them.
    const proposed: NonNullable<RelationsResponse["proposed"]> = [];
    for (const op of s.proposals.pendingRelations()) {
      const found = findKind(kinds, op.what);
      if (!found) continue;
      const whoKey = op.whoPath ?? `?${op.who}`;
      const [a, b] = found.kind.reverse
        ? found.reversed
          ? [op.path, whoKey]
          : [whoKey, op.path]
        : op.path < whoKey
          ? [op.path, whoKey]
          : [whoKey, op.path];
      person(a);
      person(b);
      const withKey = op.withPath ?? (op.with ? `?${op.with}` : null);
      if (withKey) person(withKey);
      proposed.push({
        kind: found.kind.name,
        a,
        b,
        with: withKey,
        how: op.how,
        when: op.when,
        proposal: op.proposal,
        op: op.id,
        path: op.path,
        word: op.what,
        who: op.who,
        whoPath: op.whoPath,
        quote: op.quote,
        words: op.words,
        stated: op.stated,
        also: op.also,
        match: op.match,
        maybe: op.maybe,
        warning: s.proposals.warnFor(op.path, op),
      });
    }
    return {
      ...r,
      people: [...people.values()].sort((x, y) => x.title.localeCompare(y.title)),
      proposed,
      unread: s.proposals.unreadCount(s.fields.candidates("")),
    };
  });

  /**
   * Stage 63: takes the `relations:` lists out of entries, each into its draft. Trees keep their
   * own ties, so the lists are no longer read; this is for an author who wants the text clean.
   */
  app.post("/api/relations/clear", async (request) => {
    const { paths } = ClearRelationsRequest.parse(request.body);
    let cleared = 0;
    const skipped: string[] = [];
    for (const path of paths) {
      try {
        await s.changer.apply(path, (text) => {
          const now = readRelations(text);
          if (now.items.length === 0 && now.problems.length === 0) return text;
          // A properties block left empty goes too.
          return setRelations(text, []).replace(/^---\r?\n---\r?\n/, "");
        });
        cleared++;
      } catch {
        skipped.push(path);
      }
    }
    changed();
    return { ok: true as const, cleared, skipped };
  });
}
