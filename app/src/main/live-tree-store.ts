import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { isPlainObject } from '../shared/validation';

/** A saved file larger than this is ignored (about 200,000 files' worth). */
const MAX_FILE_BYTES = 64 * 1024 * 1024;

/**
 * What the last publish from this computer put on each target host's live
 * site: one small JSON file per target, in the app's user data folder, saying
 * which Studio site was published and each wp-content file's SHA-256. The next
 * publish of the same site sends only files whose SHA-256 differs.
 *
 * It is only a guess about the live site. The server checks every file it is
 * asked to reuse before anything goes live, so a wrong or old entry costs a
 * second upload, never a wrong file. Holds no secrets and no file contents.
 */
export class LiveTreeStore {
  constructor(private readonly dir: string) {}

  /** The files the live site has from the last publish of this site to this target, or undefined. */
  async get(targetId: string, siteId: string): Promise<Record<string, string> | undefined> {
    let handle: fs.FileHandle | undefined;
    try {
      // One open file for the size check and the read, so they are about the same file.
      handle = await fs.open(this.fileFor(targetId), 'r');
      if ((await handle.stat()).size > MAX_FILE_BYTES) return undefined;
      const parsed: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!isPlainObject(parsed) || parsed.version !== 1 || parsed.targetId !== targetId || parsed.siteId !== siteId) return undefined;
      return isPlainObject(parsed.files) ? (parsed.files as Record<string, string>) : undefined;
    } catch {
      return undefined;
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  /** Remembers what a successful publish of this site put on this target. Replaces any other site's entry for the target. */
  async set(targetId: string, siteId: string, files: Record<string, string>): Promise<void> {
    const file = this.fileFor(targetId);
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ version: 1, targetId, siteId, savedAt: new Date().toISOString(), files }), 'utf8');
    await fs.rename(tmp, file);
  }

  /** Forgets the target, after a rollback or a resumed job changed its live site in a way this computer did not see. */
  async forget(targetId: string): Promise<void> {
    await fs.rm(this.fileFor(targetId), { force: true });
  }

  private fileFor(targetId: string): string {
    // Target ids may hold characters a Windows file name can't, so the name is a hash.
    return path.join(this.dir, `${createHash('sha256').update(targetId).digest('hex').slice(0, 32)}.json`);
  }
}
