import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ShipcoveClient, retryAfterMs } from '../src/http/client';
import { uploadChunks, chunkLength, expectedChunks } from '../src/deploy/uploader';
import { Redactor } from '../src/events';
import { TEST_KEY, TEST_SECRET, json, startTestServer, wpError, type TestServer } from './helpers/test-server';

let server: TestServer;
let tmp: string;

beforeAll(async () => {
  server = await startTestServer();
  tmp = await mkdtemp(path.join(os.tmpdir(), 'shipcove-client-test-'));
});
afterAll(async () => {
  await server.close();
  await rm(tmp, { recursive: true, force: true });
});
afterEach(() => {
  server.requests.length = 0;
});

function client(extra: ConstructorParameters<typeof ShipcoveClient>[1] = {}) {
  return new ShipcoveClient(
    { url: server.url, keyId: TEST_KEY, secret: TEST_SECRET },
    { allowInsecure: true, retryBaseMs: 10, ...extra },
  );
}

describe('ShipcoveClient transport', () => {
  it('sends correctly signed requests to /wp-json/shipcove/v1', async () => {
    server.setHandler((req, res) => {
      if (!req.signatureOk) return wpError(res, 401, 'shipcove_bad_signature');
      json(res, 200, { ok: true, route: req.route });
    });
    const result = await client().request<{ route: string }>('POST', '/deployments', { json: { hello: 'world' } });
    expect(result.data.route).toBe('/shipcove/v1/deployments');
    const seen = server.requests[0]!;
    expect(seen.signatureOk).toBe(true);
    expect(seen.url).toBe('/wp-json/shipcove/v1/deployments');
    expect(seen.headers['content-type']).toBe('application/json');
    expect(JSON.parse(seen.body.toString())).toEqual({ hello: 'world' });
    expect(seen.headers['x-shipcove-signature']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('never puts the secret on the wire', async () => {
    server.setHandler((_req, res) => json(res, 200, {}));
    await client().status();
    const seen = server.requests[0]!;
    const wire = JSON.stringify(seen.headers) + seen.url + seen.body.toString();
    expect(wire).not.toContain(TEST_SECRET);
  });

  it('falls back to ?rest_route= when /wp-json/ is not routed (plain permalinks)', async () => {
    server.setHandler((req, res) => {
      if (req.url.startsWith('/wp-json/')) {
        res.writeHead(404, { 'Content-Type': 'text/html' });
        return res.end('<html>Not Found</html>');
      }
      if (!req.signatureOk) return wpError(res, 401, 'shipcove_bad_signature');
      json(res, 200, { route: req.route });
    });
    const c = client();
    const job = await c.getDeployment('abc', 5, 10);
    expect(job).toEqual({ route: '/shipcove/v1/deployments/abc' });
    expect(server.requests[1]!.url).toBe('/?rest_route=%2Fshipcove%2Fv1%2Fdeployments%2Fabc&logsAfter=5&logLimit=10');
    // The client remembers the working form.
    await c.status();
    expect(server.requests[2]!.url.startsWith('/?rest_route=')).toBe(true);
  });

  it('reports a missing plugin when neither URL form has the route', async () => {
    server.setHandler((_req, res) => wpError(res, 404, 'rest_no_route', 'No route was found'));
    await expect(client().status()).rejects.toMatchObject({ code: 'PLUGIN_NOT_FOUND' });
    expect(server.requests).toHaveLength(2);
  });

  it('corrects for a wrong local clock once, using serverTime', async () => {
    const serverTime = Math.floor(Date.now() / 1000) + 3600;
    server.setHandler((req, res) => {
      const ts = Number(req.headers['x-shipcove-timestamp']);
      if (Math.abs(ts - serverTime) > 300) return wpError(res, 401, 'shipcove_clock_skew', 'Clock skew', { serverTime });
      json(res, 200, { ok: true });
    });
    const logs: string[] = [];
    await client({ log: (_l, m) => logs.push(m) }).status();
    expect(server.requests).toHaveLength(2);
    expect(logs.join('\n')).toMatch(/clock/i);
  });

  it('retries 503 and honours Retry-After', async () => {
    let calls = 0;
    server.setHandler((_req, res) => {
      calls += 1;
      if (calls < 3) return wpError(res, 503, 'busy', 'Try later', {}, { 'Retry-After': '0' });
      json(res, 200, { ok: true });
    });
    await expect(client().status()).resolves.toEqual({ ok: true });
    expect(calls).toBe(3);
  });

  it('does not wait out a long rate-limit block', async () => {
    server.setHandler((_req, res) => wpError(res, 429, 'shipcove_rate_limited', 'Too many', {}, { 'Retry-After': '900' }));
    await expect(client().status()).rejects.toMatchObject({ code: 'AUTH_FAILED', retryable: true });
    expect(server.requests).toHaveLength(1);
  });

  it('retries a safe request after a network failure but not a job-creating one', async () => {
    let calls = 0;
    server.setHandler((req, res) => {
      calls += 1;
      if (calls === 1) {
        req.headers; // drop the connection without answering
        res.socket?.destroy();
        return;
      }
      json(res, 200, { ok: true });
    });
    await expect(client().status()).resolves.toEqual({ ok: true });
    expect(calls).toBe(2);

    calls = 0;
    const manifest = {} as never;
    await expect(
      client().createDeployment({ manifest, totalSize: 1, sha256: 'x', options: { preserveUsers: false } }),
    ).rejects.toMatchObject({ code: 'NETWORK', details: { uncertain: true } });
    expect(calls).toBe(1);
  });

  it('times out slow answers', async () => {
    server.setHandler((_req, res) => {
      setTimeout(() => json(res, 200, {}), 500);
    });
    await expect(client({ timeoutMs: 50, retries: 0 }).status()).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('can be cancelled', async () => {
    server.setHandler((_req, res) => {
      setTimeout(() => json(res, 200, {}), 500);
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    await expect(client().status(controller.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('explains a block by something in front of the plugin', async () => {
    server.setHandler((_req, res) => wpError(res, 403, 'forbidden', 'Blocked by firewall'));
    const error = await client().status().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'AUTH_FAILED', status: 403 });
    expect((error as Error).message).toMatch(/security plugin, firewall/);
  });

  it('maps plugin error codes', async () => {
    const cases: [number, string, string][] = [
      [401, 'shipcove_bad_key', 'AUTH_FAILED'],
      [401, 'shipcove_bad_signature', 'AUTH_FAILED'],
      [403, 'shipcove_https_required', 'INSECURE_URL'],
      [409, 'shipcove_busy', 'BUSY'],
      [410, 'shipcove_backup_gone', 'BACKUP_GONE'],
      [507, 'shipcove_disk_full', 'DISK_FULL'],
      [413, 'shipcove_too_large', 'PACKAGE_TOO_LARGE'],
      [422, 'shipcove_invalid_package', 'PACKAGE_INVALID'],
      [400, 'shipcove_whatever', 'SERVER_ERROR'],
    ];
    for (const [status, code, expected] of cases) {
      server.setHandler((_req, res) => wpError(res, status, code, 'msg', { problems: ['p1'] }));
      await expect(client({ retries: 0 }).request('POST', '/deployments', { json: {}, retry: 'never' })).rejects.toMatchObject({
        code: expected,
        status,
        details: expect.objectContaining({ apiCode: code }),
      });
    }
  });

  it('refuses to follow redirects', async () => {
    server.setHandler((_req, res) => {
      res.writeHead(301, { Location: 'https://www.example.com/wp-json/shipcove/v1/status' });
      res.end();
    });
    await expect(client().status()).rejects.toMatchObject({ code: 'CONFIG_INVALID', status: 301 });
    expect(server.requests).toHaveLength(2);
  });

  it('switches to ?rest_route= when /wp-json/ redirects (plain permalinks)', async () => {
    server.setHandler((req, res) => {
      if (req.url.startsWith('/wp-json/')) {
        res.writeHead(301, { Location: `${req.url}/` });
        return res.end();
      }
      if (!req.signatureOk) return wpError(res, 401, 'shipcove_bad_signature');
      json(res, 200, { ok: true });
    });
    await expect(client().status()).resolves.toEqual({ ok: true });
    expect(server.requests.map((r) => r.url)).toEqual(['/wp-json/shipcove/v1/status', '/?rest_route=%2Fshipcove%2Fv1%2Fstatus']);
  });

  it('treats a non-JSON success as a protocol problem', async () => {
    server.setHandler((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>hello</html>');
    });
    await expect(client().status()).rejects.toMatchObject({ code: 'PROTOCOL_MISMATCH' });
  });

  it('marks apply answers with HTTP 202 as busy', async () => {
    server.setHandler((_req, res) => json(res, 202, { id: 'a', kind: 'deploy', status: 'applying', step: 'extract', progress: 0.1, done: false }));
    await expect(client().apply('a')).resolves.toMatchObject({ busy: true });
  });

  it('keeps the secret out of its log lines', async () => {
    server.setHandler((_req, res) => wpError(res, 500, 'boom', `echo ${TEST_SECRET}`));
    const logs: string[] = [];
    const redactor = new Redactor();
    const error = await client({ log: (_l, m) => logs.push(m), redactor, retries: 1 }).status().catch((e: Error) => e);
    expect((error as Error).message).not.toContain(TEST_SECRET);
    expect(logs.join('\n')).not.toContain(TEST_SECRET);
  });

  it('parses Retry-After in seconds and as a date', () => {
    expect(retryAfterMs('5')).toBe(5000);
    expect(retryAfterMs(null)).toBeUndefined();
    const inTen = new Date(Date.now() + 10_000).toUTCString();
    expect(retryAfterMs(inTen)).toBeGreaterThan(8000);
  });
});

describe('chunked upload', () => {
  it('splits the file as the protocol requires and every chunk arrives intact', async () => {
    const data = randomBytes(1000 * 7 + 123);
    const file = path.join(tmp, 'pkg.bin');
    await writeFile(file, data);
    const chunkSize = 1000;
    const totalChunks = expectedChunks(data.length, chunkSize);
    expect(totalChunks).toBe(8);
    expect(chunkLength(7, data.length, chunkSize, totalChunks)).toBe(123);

    const received = new Map<number, Buffer>();
    let inFlight = 0;
    let maxInFlight = 0;
    server.setHandler(async (req, res) => {
      if (!req.signatureOk) return wpError(res, 401, 'shipcove_bad_signature');
      const match = /\/chunks\/(\d+)$/.exec(req.route ?? '');
      if (!match || req.headers['content-type'] !== 'application/octet-stream') return wpError(res, 400, 'bad');
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight -= 1;
      received.set(Number(match[1]), req.body);
      json(res, 200, { chunk: Number(match[1]), receivedChunks: received.size, totalChunks });
    });
    const progress: number[] = [];
    await uploadChunks({
      client: client(),
      deploymentId: 'job1',
      file,
      totalSize: data.length,
      chunkSize,
      totalChunks,
      onProgress: (sent) => progress.push(sent),
    });
    const joined = Buffer.concat([...received.entries()].sort((a, b) => a[0] - b[0]).map(([, b]) => b));
    expect(createHash('sha256').update(joined).digest('hex')).toBe(createHash('sha256').update(data).digest('hex'));
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(progress.at(-1)).toBe(data.length);
    expect(server.requests.every((r) => r.method === 'PUT')).toBe(true);
  });

  it('switches to POST when the host blocks PUT', async () => {
    const file = path.join(tmp, 'small.bin');
    await writeFile(file, randomBytes(2500));
    server.setHandler((req, res) => {
      if (req.method === 'PUT') return wpError(res, 405, 'method_not_allowed');
      json(res, 200, { chunk: 0, receivedChunks: 1, totalChunks: 3 });
    });
    await uploadChunks({ client: client(), deploymentId: 'job2', file, totalSize: 2500, chunkSize: 1000, totalChunks: 3, concurrency: 1 });
    const methods = server.requests.map((r) => r.method);
    expect(methods[0]).toBe('PUT');
    expect(methods.slice(1)).toEqual(['POST', 'POST', 'POST']);
  });

  it('cancels with DELETE, and as POST with X-HTTP-Method-Override when the host refuses DELETE', async () => {
    server.setHandler((req, res) => {
      if (!req.signatureOk) return wpError(res, 401, 'shipcove_bad_signature');
      json(res, 200, { id: 'job9', status: 'cancelled', route: req.route });
    });
    expect(await client().cancel('job9')).toMatchObject({ status: 'cancelled' });
    expect(server.requests.map((r) => r.method)).toEqual(['DELETE']);
    server.requests.length = 0;

    // Apache refuses DELETE on a plain-permalink site, where the request goes to the front page.
    server.setHandler((req, res) => {
      if (req.method === 'DELETE') {
        res.writeHead(405, { 'Content-Type': 'text/html', Allow: 'GET,POST,OPTIONS,HEAD' });
        return res.end('<html>Method Not Allowed</html>');
      }
      if (!req.signatureOk) return wpError(res, 401, 'shipcove_bad_signature');
      json(res, 200, { id: 'job9', status: 'cancelled', route: req.route });
    });
    const logs: string[] = [];
    expect(await client({ log: (_level, line) => logs.push(line) }).cancel('job9')).toMatchObject({ status: 'cancelled', route: '/shipcove/v1/deployments/job9' });
    expect(server.requests.map((r) => r.method)).toEqual(['DELETE', 'POST']);
    const fallback = server.requests[1]!;
    expect(fallback.headers['x-http-method-override']).toBe('DELETE');
    // Signed as DELETE, which is the method WordPress hands the plugin after the override.
    expect(fallback.signatureOk).toBe(true);
    expect(logs.some((l) => l.includes('X-HTTP-Method-Override'))).toBe(true);
  });

  it('does not retry a cancel the plugin itself refused', async () => {
    server.setHandler((_req, res) => wpError(res, 409, 'shipcove_bad_state', 'Only a job that has not started applying can be cancelled.'));
    await expect(client().cancel('job9')).rejects.toMatchObject({ status: 409 });
    expect(server.requests.map((r) => r.method)).toEqual(['DELETE']);
  });

  it('sends only the chunks asked for when resuming', async () => {
    const file = path.join(tmp, 'resume.bin');
    await writeFile(file, randomBytes(5000));
    server.setHandler((req, res) => json(res, 200, { chunk: 0, receivedChunks: 5, totalChunks: 5, route: req.route }));
    await uploadChunks({ client: client(), deploymentId: 'job3', file, totalSize: 5000, chunkSize: 1000, totalChunks: 5, only: [3, 1] });
    expect(server.requests.map((r) => r.route).sort()).toEqual(['/shipcove/v1/deployments/job3/chunks/1', '/shipcove/v1/deployments/job3/chunks/3']);
  });

  it('refuses a chunk plan that does not add up', async () => {
    const file = path.join(tmp, 'resume.bin');
    await expect(
      uploadChunks({ client: client(), deploymentId: 'j', file, totalSize: 5000, chunkSize: 1000, totalChunks: 4 }),
    ).rejects.toMatchObject({ code: 'PROTOCOL_MISMATCH' });
  });

  it('stops all workers when a chunk fails for good', async () => {
    const file = path.join(tmp, 'fail.bin');
    await writeFile(file, randomBytes(10_000));
    server.setHandler((_req, res) => wpError(res, 400, 'shipcove_bad_chunk', 'Wrong length'));
    await expect(
      uploadChunks({ client: client(), deploymentId: 'j', file, totalSize: 10_000, chunkSize: 1000, totalChunks: 10 }),
    ).rejects.toMatchObject({ code: 'PACKAGE_INVALID' });
    expect(server.requests.length).toBeLessThanOrEqual(3);
  });
});
