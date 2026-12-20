---
name: add-ipc-channel
description: Give the Shipcove desktop app's React renderer a new ability (read data, start an action) through the preload bridge, with argument validation and tests. Use whenever renderer code needs something only the Electron main process can do.
---

# Add an IPC channel

The renderer is sandboxed and can only call the functions on `window.shipcove`.
Each one maps to exactly one channel that the main process handles. Keep that
shape: one channel, one function, one handler.

## Steps

1. **Name it** in `app/src/shared/ipc.ts`:
   - add `myThing: 'shipcove:area:my-thing'` to `IPC`;
   - add `myThing(arg: string): Promise<IpcResult<Result>>;` to `ShipcoveApi`;
   - put new data types in `app/src/shared/types.ts`.
2. **Bridge it** in `app/src/preload/preload.ts`:
   `myThing: (arg) => ipcRenderer.invoke(IPC.myThing, arg),`
   Never expose `ipcRenderer` itself or a generic "invoke any channel" function.
3. **Handle it** in `app/src/main/handlers.ts` inside `createHandlers`:
   ```ts
   [IPC.myThing]: async (arg) => {
     const id = idArg(arg);            // validate every argument first
     return deps.engine.something(id);
   },
   ```
   - Treat every argument as hostile: check type, length and format with
     helpers and `LIMITS` from `app/src/shared/validation.ts`.
   - Never accept a filesystem path or URL from the renderer when the main
     process can look it up from an id (deploy uses the site id from the last
     detection).
   - Throw `AppError(code, message, hint)` for expected failures; the wrapper
     in `main.ts` turns it into `{ ok: false, error }` and redacts secrets.
   - If you need Electron (`dialog`, `clipboard` …), add it to `HandlerDeps`
     and pass it in from `main.ts`, so the handler stays testable.
   - `main.ts` registers every entry of `IPC` automatically and throws at
     start-up if one has no handler. It also refuses calls from any frame
     other than the app's own page.
4. **Use it** in the renderer through `call(getApi().myThing(arg))` from
   `app/src/renderer/api.ts`, and show failures with `ErrorBox`.
5. **Test it** in `app/test/handlers.test.ts` with the fakes in
   `app/test/helpers/fakes.ts`: the happy path, each invalid argument, and that no
   secret appears in the result or error.
6. **Check**:
   ```bash
   cd app && npm run typecheck && npm run lint && npm test && npm run build
   ```

## Secrets

If the channel touches a target's secret, read it in main from
`TargetsStore`, call `registerSecret` before using it, and return
`TargetPublic` (with `hasSecret`) instead of the secret.
