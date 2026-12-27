/**
 * Stage 81b: look sheets. One per entry, shared by every work and every picture, kept in the
 * project's state beside the library and never in it. A sheet follows its entry when the entry is
 * renamed or moved, as private notes and pins do.
 */
import { join } from "node:path";
import { LookSheet, type SaveLook } from "@frontier/schema";
import { z } from "zod";
import { movedPath } from "../publish/publish.js";
import type { StateFiles } from "../state/files.js";

const Kept = z.object({ sheets: z.array(LookSheet).default([]) });

export class LookStore {
  private readonly file: string;
  /** Every change goes through here, one after another, so two at once cannot undo each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
  ) {
    this.file = join(stateDir, "looks.json");
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Every sheet, the one changed last first. */
  async all(): Promise<LookSheet[]> {
    const kept = await this.files.readJson(this.file, Kept);
    return [...(kept?.sheets ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(path: string): Promise<LookSheet | null> {
    return (await this.all()).find((s) => s.path === path) ?? null;
  }

  /** Saves a sheet as the author has it now; its version counts up. */
  save(input: SaveLook, commit: string, now = new Date()): Promise<LookSheet> {
    return this.inTurn(async () => {
      const sheets = await this.all();
      const had = sheets.find((s) => s.path === input.path);
      const sheet: LookSheet = {
        ...input,
        // A reference or a variant is kept once.
        never: [...new Set(input.never)],
        variants: [...new Set(input.variants)],
        refs: [...new Set(input.refs)],
        version: (had?.version ?? 0) + 1,
        commit,
        updatedAt: now.toISOString(),
      };
      await this.files.writeJson(this.file, {
        sheets: [sheet, ...sheets.filter((s) => s.path !== input.path)],
      });
      return sheet;
    });
  }

  remove(path: string): Promise<void> {
    return this.inTurn(async () => {
      const sheets = await this.all();
      if (!sheets.some((s) => s.path === path)) return;
      await this.files.writeJson(this.file, { sheets: sheets.filter((s) => s.path !== path) });
    });
  }

  /** A saved rename: a sheet follows its entry, and its references follow their images. */
  renamed(from: string, to: string): Promise<void> {
    return this.inTurn(async () => {
      const sheets = await this.all();
      const moved = (p: string) => movedPath(p, from, to);
      if (!sheets.some((s) => moved(s.path) !== null || s.refs.some((r) => moved(r) !== null))) {
        return;
      }
      await this.files.writeJson(this.file, {
        sheets: sheets.map((s) => ({
          ...s,
          path: moved(s.path) ?? s.path,
          refs: s.refs.map((r) => moved(r) ?? r),
        })),
      });
    });
  }
}
