import { promises as fs } from 'node:fs';
import path from 'node:path';

export interface Settings {
  /** Site folders the user added by hand. */
  manualSitePaths: string[];
}

const DEFAULTS: Settings = { manualSitePaths: [] };

/** Small JSON settings file in the app's user data folder. Holds no secrets. */
export class SettingsStore {
  private cache: Settings | null = null;

  constructor(private readonly file: string) {}

  async get(): Promise<Settings> {
    if (this.cache) return this.cache;
    try {
      const parsed = JSON.parse(await fs.readFile(this.file, 'utf8')) as Partial<Settings>;
      this.cache = {
        manualSitePaths: Array.isArray(parsed.manualSitePaths)
          ? parsed.manualSitePaths.filter((p): p is string => typeof p === 'string')
          : [],
      };
    } catch {
      this.cache = { ...DEFAULTS };
    }
    return this.cache;
  }

  async update(change: (s: Settings) => Settings): Promise<Settings> {
    const next = change(await this.get());
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
    await fs.rename(tmp, this.file);
    this.cache = next;
    return next;
  }
}
