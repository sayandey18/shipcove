---
name: add-rest-endpoint
description: Add or change a route in the Shipcove Receiver's signed REST API (shipcove/v1) together with the engine client, docs/PROTOCOL.md and tests. Use for any change to what the engine and plugin send each other.
---

# Add or change a shipcove/v1 endpoint

The engine and the plugin are released together but run on different
machines: a new app may talk to an old plugin and the other way round. A
change to the wire is a change to `docs/PROTOCOL.md`, the plugin and the engine
in **one** PR.

## 1. Design it in PROTOCOL.md first

- Add a `### 3.x` section under "3. Endpoints": method, path, request body,
  response, status codes and `shipcove_` error codes.
- Keep v1 compatible: add optional fields, do not rename or remove. If the
  client needs to know whether the server supports something, expose it in
  `GET /status` (for example a capability or the plugin version) and have the
  engine check it.
- Add a line to the PROTOCOL.md Changelog.

## 2. Plugin

In `plugin/shipcove-receiver/includes/class-rest.php`:

```php
register_rest_route(
	self::NS,
	'/deployments/' . $id . '/example',
	array(
		'methods'             => 'POST',
		'callback'            => array( __CLASS__, 'example' ),
		'permission_callback' => $auth, // always Shipcove_Auth::check
	)
);
```

- Read JSON with `self::json_body( $request )` (enforces the 2 MiB limit) and
  load a job with `self::job_or_error( $request )`.
- Return arrays for success; return `self::error( 'shipcove_…', 'Plain message.', <status> )`
  for failures.
- Do the work in the right class (`Shipcove_Jobs`, `Shipcove_Runner`, …), not in
  the route callback. Long work becomes a runner step, driven by `apply`.
- Never add a route without authentication, even "read-only".
- The signature covers method, path, timestamp, nonce and body hash. Query
  parameters are not signed: never let a query parameter change what is
  written.
- Bump the plugin version and rebuild the ZIP (`.claude/skills/build-plugin-zip/`).

## 3. Engine

- Add the types to `engine/src/http/types.ts` and a method to `ShipcoveClient`
  in `engine/src/http/client.ts`, next to the others:
  ```ts
  async example(id: string, signal?: AbortSignal): Promise<Job> {
    return (await this.request<Job>('POST', `/deployments/${encodeId(id)}/example`, { json: {}, signal, retry: 'never' })).data;
  }
  ```
  Use `retry: 'never'` for anything that is not safe to send twice.
- Handle an older plugin that does not have the route (`PLUGIN_NOT_FOUND` /
  404 `rest_no_route`) with a clear `ShipcoveError`.
- Use it from `engine/src/deploy/orchestrator.ts` and export anything new from
  `src/index.ts`. If the app needs it, carry it through
  `app/src/main/engine/` and an IPC channel (`.claude/skills/add-ipc-channel/`).

## 4. Tests

- Engine: `engine/test/client.test.ts` runs a local signing server; add a test
  for the new method, its errors and its retry behaviour.
- Plugin: unit-test the logic in `plugin/tests/unit/run.php`; add
  `plugin/tests/wp/<name>.php` if it needs WordPress.
- e2e: call it through the engine in `e2e/lib/checks.mjs` and check the real
  server state.
- Make sure the signing test vector in PROTOCOL.md §2 still passes in both
  test suites (it does unless you touched signing).

## 5. Docs

Update `docs/TROUBLESHOOTING.md` for any new error a user can see.
