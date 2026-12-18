---
name: run-e2e-locally
description: Run Shipcove's Docker end-to-end suite (Studio-style SQLite source → TLS WordPress target on MySQL or MariaDB) locally, through the engine or the real desktop app, and read its report. Use before opening a PR that changes deploy, rollback, maintenance, storage, permalinks or the app's publish flow.
---

# Run the end-to-end suite

## Needs

Docker with Compose v2, Node 22, Python 3, git, openssl, curl, unzip, and PHP
with the zip extension (to build the plugin ZIP). Ports 8443 and 8881 free.
For `--via-app` on Linux: `xvfb-run`, `dbus` and `gnome-keyring` (see
`e2e/scripts/with-desktop.sh`).

In a container without a running Docker daemon, start one first
(`dockerd > /tmp/dockerd.log 2>&1 &`). Docker Hub may answer
`429 Too Many Requests`; wait and retry, or rely on CI, which runs the same
suite on every PR.

## Run

```bash
(cd engine && npm ci && npm run build)          # always
node e2e/run.mjs                                 # SQLite v3 → MySQL 8, through the engine
SQLITE_PLUGIN_VERSION=v2.2.23 node e2e/run.mjs   # legacy SQLite storage
E2E_DB_IMAGE=mariadb:10.11 node e2e/run.mjs      # MariaDB target

# Through the real desktop app (build it first)
(cd app && npm ci && npm run build)
bash e2e/scripts/with-desktop.sh node e2e/run.mjs --via-app
```

Options: `--env-only` (set up both sites and stop), `--keep` (leave containers
running: source on `http://localhost:8881`, target on `https://localhost:8443`),
`--report <file>` (JSON report; default `e2e/work/report.json`).
`SHIPCOVE_PLUGIN_ZIP=<zip>` tests a given plugin ZIP instead of building one.

## Read the result

- The last lines print every check with `pass`, `fail`, `untested` or
  `known-limitation`. Any `fail` or `untested` fails the run.
- Everything the run produces is under `e2e/work/`: the report, engine
  events (`engine-events.jsonl`), `deploy-result.json`, database `snapshots/`,
  and for `--via-app` the app's screenshots (`app-screens/`) and
  `app-stderr.log`. For container logs run
  `docker compose -f e2e/docker-compose.yml logs --no-color` before tearing down.
- `plugin/tests/wp/*.php` run inside the target as part of the suite; their
  PASS/FAIL lines are in the output.

## Clean up

The suite removes its containers when it ends, unless you passed `--keep`.
After `--keep`:

```bash
docker compose -f e2e/docker-compose.yml down -v --remove-orphans
```

`e2e/work/` and `e2e/.cache/` are ignored by git.

## In CI

The `End-to-end` jobs run four combinations (three through the engine, one
through the app) and upload `e2e-report-<combination>` artifacts. Read those
reports when a run fails instead of guessing from the job log.
