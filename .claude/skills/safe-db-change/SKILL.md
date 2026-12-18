---
name: safe-db-change
description: Change how Shipcove exports, converts, imports, URL-replaces, backs up, swaps or restores a WordPress database, without risking production data. Use for any change to engine/src/db, the plugin's SQL reader/importer/dumper, search-replace, runner steps or rollback.
---

# Change database handling safely

Production data is the one thing Shipcove must never lose. Every database change
keeps these guarantees.

## The guarantees

1. **Production is untouched until the swap.** The package is imported into
   temporary tables (`wpt<6>_` prefix). URL replacement and preparation run on
   those. Production is dumped as the backup (`backup_db`) before the swap.
2. **The swap is by rename and is journalled.** Old tables become `wpo<6>_`,
   new tables take the real names; on failure the journal is reversed.
3. **Every step resumes.** The runner works in time slices
   (`SHIPCOVE_STEP_SECONDS`) and may be killed at any moment. A step saves its
   position (file offset, table, row) in the job and continues on the next
   `apply`. A step is retried at most 3 times after a crash.
4. **Only the safe SQL subset runs.** `Shipcove_SQL_Reader` splits statements;
   `Shipcove_SQL_Importer` accepts only `DROP TABLE`, `CREATE TABLE`, and
   `INSERT`/`REPLACE` with literal values into back-quoted tables with the
   package prefix (PROTOCOL.md §5). Anything else is refused, not skipped.
5. **Serialized data stays valid.** `Shipcove_Search_Replace` rewrites lengths
   in PHP serialized strings without `unserialize()`, and also handles JSON
   escaped (`https:\/\/`), URL-encoded and protocol-relative forms. The
   boundary rule stops `example.com` matching `example.com.au`.
6. **The receiver's own data survives.** `Shipcove_DB::OWN_TABLES` and
   `OWN_OPTIONS` are never overwritten from a package or a backup.
7. **Studio is SQLite.** On the engine side, never assume MySQL. Read both
   SQLite Database Integration layouts (v3 information-schema tables and v2
   `_mysql_data_types_cache`) and keep the converter's output inside the
   receiver's SQL subset.

## How to make the change

1. Write down which guarantee your change touches and how it still holds.
   Put that in the PR description.
2. Engine changes: `engine/src/db/`. Add cases to `engine/test/dump.test.ts`,
   `legacy-sqlite.test.ts` or `package.test.ts`, using fixtures in
   `engine/test/fixtures/`.
3. Plugin changes: add unit cases to `plugin/tests/unit/run.php` (SQL reader,
   importer allowed/rejected statements, search-replace). Every newly accepted
   statement needs a rejected look-alike test next to it.
4. Runner changes (`class-runner.php`): make the step idempotent and
   resumable. Test a crash in the middle; the e2e suite kills the web server
   during a large import and checks that every row arrives.
5. Rollback: a rollback restores the backup with the same steps and creates its
   own backup, so it can be undone too. Tables created after the backup are
   removed. Keep both true.
6. Update PROTOCOL.md §5 (SQL dialect) or §6 (what the server does) and the
   Changelog.
7. Run the full checks, including `node e2e/run.mjs`, or let CI's three e2e
   database combinations run and check every result before asking for review.

## Never

- Write to production tables before `swap`.
- Execute SQL from a package without the importer.
- `unserialize()` package data.
- Delete a backup before a newer one is complete.
- Log row contents, passwords, hashes or keys.
