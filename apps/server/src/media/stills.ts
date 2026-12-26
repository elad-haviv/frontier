/**
 * The still pictures of 3D models (stage 78). The server cannot draw 3D, so a writer's browser
 * takes a picture when it first shows a model and sends it; it is kept by the model's content, so
 * a rename or publish keeps it and a changed model asks for a new one. They live beside the
 * thumbnails: nothing is lost if they go.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import sharp from "sharp";

/** The longer side a still is kept at. */
const SIDE = 640;

export class ModelStills {
  private readonly folder: string;
  /** Set when the project is gone, so no folder is made again. */
  private closed = false;
  /** Hashes already worked out, by file, while its time and length stay the same. */
  private readonly hashes = new Map<string, { stamp: string; hash: string }>();

  constructor(dataDir: string) {
    this.folder = join(dataDir, "assets", "stills");
  }

  close(): void {
    this.closed = true;
  }

  private async hashOf(file: string): Promise<string> {
    const info = await stat(file);
    const stamp = `${info.mtimeMs}:${info.size}`;
    const known = this.hashes.get(file);
    if (known?.stamp === stamp) return known.hash;
    const sum = createHash("sha1");
    await pipeline(createReadStream(file), sum);
    const hash = sum.digest("hex");
    this.hashes.set(file, { stamp, hash });
    return hash;
  }

  private pathOf = (hash: string) => join(this.folder, `${hash}.webp`);

  /** The mark of the model's still, or null when there is none. */
  async markOf(file: string): Promise<string | null> {
    try {
      const hash = await this.hashOf(file);
      await access(this.pathOf(hash));
      return hash;
    } catch {
      return null;
    }
  }

  async get(file: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathOf(await this.hashOf(file)));
    } catch {
      return null;
    }
  }

  /** Keeps `sent` as the model's still and answers its mark, or null when it is no picture. */
  async keep(file: string, sent: Buffer): Promise<string | null> {
    let picture: Buffer;
    try {
      const drawn = sharp(sent, { limitInputPixels: 4096 * 4096 });
      // Cut to the model, so an entry gives it no more room than it needs.
      const cut = (await drawn.metadata()).hasAlpha
        ? await drawn.clone().trim().png().toBuffer()
        : await drawn.png().toBuffer();
      picture = await sharp(cut)
        .resize({ width: SIDE, height: SIDE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      return null;
    }
    const hash = await this.hashOf(file);
    if (this.closed) return hash;
    await mkdir(this.folder, { recursive: true });
    const temp = `${this.pathOf(hash)}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, picture);
    await rename(temp, this.pathOf(hash));
    return hash;
  }
}
