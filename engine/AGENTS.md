# engine/AGENTS.md

Rules for `@shipcove/engine`. Read the root `AGENTS.md` and `docs/PROTOCOL.md` first.

## Structure

- `src/studio/` finds Studio sites (`detect.ts`), runs the Studio CLI
  (`cli.ts`), exports the database (`export-db.ts`), reads `wp-config.php` and
  the site URL.
- `src/db/` reads the SQLite Database Integration tables (`sqlite-reader.ts`,
  v2 and v3 layouts), converts to MySQL (`sqlite-to-mysql.ts`,
  `mysql-sql.ts`) and checks a dump (`dump.ts`).
- `src/package/` chooses files (`files.ts`), writes the ZIP (`zip.ts`,
  `builder.ts`), the manifest (`manifest.ts`) and verifies a package with the
  receiver's limits (`verify.ts`).
- `src/http/` signs requests (`signing.ts`), talks to the receiver
  (`client.ts`: retries, timeouts, PUT→POST fallback, `?rest_route=`
  fallback), parses connection strings (`connection.ts`).
- `src/deploy/` uploads chunks (`uploader.ts`) and drives deploy, rollback and
  history (`orchestrator.ts`).
- `src/store/` JSON profiles and history for the CLI.
- `src/index.ts` is the public API; the app imports only from here.

## Rules

- Throw `ShipcoveError` with a code from `ShipcoveErrorCode` (`src/errors.ts`).
  Set `retryable` honestly. The app maps codes to messages, so do not rename
  codes; add new ones.
- Report progress through the `EventBus` (`phase`, `step`, `progress`, `log`).
  Pass every secret to the `Redactor` before anything can log it.
- Never disable TLS verification. Never put the connection string on a
  command line: the CLI reads it from `SHIPCOVE_CONNECTION` or stdin.
- Requests that are not safe to repeat (`create`, `rollback`) use
  `retry: 'never'`. Keep it that way.
- The wire format must match `docs/PROTOCOL.md` and the plugin. A protocol
  change touches the engine, the plugin and PROTOCOL.md in one PR
  (`.claude/skills/add-rest-endpoint/`).
- Studio sites use SQLite. Support both storage versions of the SQLite
  Database Integration plugin and keep the Studio CLI path optional.
- Package rules in `files.ts` follow Studio's own export rules and the
  receiver's rules. If you change what is packaged, update PROTOCOL.md §4.3
  and add a test in `test/package.test.ts`.
- TypeScript is strict with `noUncheckedIndexedAccess`; CommonJS output
  (`module: Node16`). Node 22.5+ (`node:sqlite`).
- The engine version (`src/version.ts`, `package.json`) stays `0.1.0`; the
  product version lives in `app/package.json`.
- `allowScripts` in `package.json` lists the dependencies whose install
  scripts npm 11 and later may run (only `esbuild`, used by tsx and vitest).

## Checks

```bash
npm ci && npm run typecheck && npm test && npm run build
```

`npm run test:integration` runs `test/real.integration.test.ts` against a real
Studio site and server when `SHIPCOVE_TEST_STUDIO_SITE`, `SHIPCOVE_TEST_MYSQL` or
`SHIPCOVE_TEST_CONNECTION` are set (see `engine/README.md`); it skips otherwise.
