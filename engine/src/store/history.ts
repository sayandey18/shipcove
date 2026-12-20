import { FileLock, readJsonFile, writeJsonFile } from './json-file';

/** One deployment or rollback as this computer remembers it. The server's own history is authoritative. */
export interface HistoryEntry {
  /** The server's job id, once the server created it. */
  deploymentId?: string;
  /** Local id, so failed attempts that never reached the server are kept too. */
  localId: string;
  kind: 'deploy' | 'rollback';
  profileId?: string;
  siteName?: string;
  siteUrl: string;
  studioSitePath?: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  finishedAt?: string;
  packageSha256?: string;
  packageBytes?: number;
  rollbackOf?: string;
  error?: { code: string; message: string };
}

interface HistoryFile {
  version: 1;
  entries: HistoryEntry[];
}

export class HistoryStore {
  private readonly lock = new FileLock();

  constructor(
    private readonly file: string,
    private readonly maxEntries = 500,
  ) {}

  /** Newest first. */
  async list(filter: { profileId?: string; siteUrl?: string } = {}): Promise<HistoryEntry[]> {
    const data = await readJsonFile<HistoryFile>(this.file, { version: 1, entries: [] });
    return data.entries
      .filter((e) => (filter.profileId ? e.profileId === filter.profileId : true))
      .filter((e) => (filter.siteUrl ? e.siteUrl === filter.siteUrl : true))
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  /** Adds or updates (by localId) an entry. */
  async put(entry: HistoryEntry): Promise<void> {
    await this.lock.run(async () => {
      const data = await readJsonFile<HistoryFile>(this.file, { version: 1, entries: [] });
      const index = data.entries.findIndex((e) => e.localId === entry.localId);
      if (index >= 0) data.entries[index] = entry;
      else data.entries.push(entry);
      data.entries.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      if (data.entries.length > this.maxEntries) data.entries = data.entries.slice(-this.maxEntries);
      await writeJsonFile(this.file, data);
    });
  }

  /**
   * Lists entries still "running" from an earlier session (the app was closed
   * or crashed) so the UI can offer to resume them.
   */
  async running(): Promise<HistoryEntry[]> {
    return (await this.list()).filter((e) => e.status === 'running');
  }
}
