/**
 * What was typed in Studio's parts and has not reached the server yet, by work and part. It lives
 * outside the page, so text whose save failed outlasts opening another part or leaving the work.
 * It is kept in memory only: while there is any, closing the tab asks first.
 */
export class UnsentParts {
  private readonly works = new Map<string, Map<string, string>>();
  /** The sends of each work, one after another, so an older text never lands on a newer one. */
  private readonly sends = new Map<string, Promise<unknown>>();

  /** Called with whether anything is unsent, when that changes. */
  constructor(private readonly onAny: (any: boolean) => void = () => undefined) {}

  keep(work: string, part: string, text: string): void {
    const none = this.works.size === 0;
    const parts = this.works.get(work) ?? new Map<string, string>();
    parts.set(part, text);
    this.works.set(work, parts);
    if (none) this.onAny(true);
  }

  text(work: string, part: string): string | undefined {
    return this.works.get(work)?.get(part);
  }

  has(work: string): boolean {
    return this.works.has(work);
  }

  /** Drops the text of a part, or of a whole work, that was deleted. */
  forget(work: string, part?: string): void {
    const parts = this.works.get(work);
    if (!parts) return;
    if (part !== undefined) parts.delete(part);
    if (part === undefined || parts.size === 0) this.works.delete(work);
    if (this.works.size === 0) this.onAny(false);
  }

  /** Sends every unsent part of a work. A part that fails, or changed meanwhile, stays unsent. */
  send(work: string, put: (part: string, text: string) => Promise<void>): Promise<void> {
    const before = this.sends.get(work) ?? Promise.resolve();
    const run = before.then(async () => {
      for (const [part, text] of [...(this.works.get(work) ?? [])]) {
        try {
          await put(part, text);
        } catch {
          continue;
        }
        if (this.text(work, part) === text) this.forget(work, part);
      }
    });
    this.sends.set(work, run);
    return run;
  }
}

const ask = (e: BeforeUnloadEvent) => e.preventDefault();

export const unsentParts = new UnsentParts((any) => {
  if (any) window.addEventListener("beforeunload", ask);
  else window.removeEventListener("beforeunload", ask);
});
