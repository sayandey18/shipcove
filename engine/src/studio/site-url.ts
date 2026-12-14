import { openSqlite } from '../db/sqlite-reader';

/**
 * Reads `home` and `siteurl` from the site's SQLite database. These are the
 * URLs the content actually contains, so they are what the receiver must
 * search for. Opened read-only; returns undefined values if the database
 * can't be read (the caller then falls back to Studio's configured URL).
 */
export async function readSiteUrls(
  sqliteFile: string,
  tablePrefix: string,
): Promise<{ home: string | undefined; siteurl: string | undefined }> {
  if (!/^[A-Za-z0-9_]+$/.test(tablePrefix)) return { home: undefined, siteurl: undefined };
  let db;
  try {
    db = await openSqlite(sqliteFile);
    const rows = db.all(
      `SELECT option_name, option_value FROM "${tablePrefix}options" WHERE option_name IN ('home', 'siteurl')`,
    );
    const get = (name: string) => {
      const value = rows.find((r) => r.option_name === name)?.option_value;
      return typeof value === 'string' && value ? value : undefined;
    };
    return { home: get('home'), siteurl: get('siteurl') };
  } catch {
    return { home: undefined, siteurl: undefined };
  } finally {
    db?.close();
  }
}
