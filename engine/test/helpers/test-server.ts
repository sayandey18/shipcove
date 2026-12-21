/**
 * A tiny local HTTP server for testing the client's transport rules
 * (signatures, retries, fallbacks, error mapping) without a network.
 *
 * It checks every request's HMAC signature with its own independent code,
 * the way the receiver plugin does, so a signing bug fails the tests. It is
 * not a stand-in for the plugin: deployments are tested against the real
 * plugin in the integration tests.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const TEST_KEY = 'wpk_0123456789abcdef';
export const TEST_SECRET = 'Zt0abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN';

export interface SeenRequest {
  method: string;
  url: string;
  route: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  signatureOk: boolean;
}

export type Handler = (req: SeenRequest, res: http.ServerResponse) => unknown;

export interface TestServer {
  url: string;
  requests: SeenRequest[];
  setHandler(handler: Handler): void;
  close(): Promise<void>;
}

/** Works out which REST route was called, from either URL form. */
export function routeOf(url: string): string | undefined {
  const parsed = new URL(url, 'http://x');
  const viaQuery = parsed.searchParams.get('rest_route');
  if (viaQuery) return viaQuery;
  if (parsed.pathname.startsWith('/wp-json/')) return parsed.pathname.slice('/wp-json'.length);
  return undefined;
}

function verify(req: Omit<SeenRequest, 'signatureOk'>): boolean {
  const key = req.headers['x-shipcove-key'];
  const ts = req.headers['x-shipcove-timestamp'];
  const nonce = req.headers['x-shipcove-nonce'];
  const sig = req.headers['x-shipcove-signature'];
  if (key !== TEST_KEY || typeof ts !== 'string' || typeof nonce !== 'string' || typeof sig !== 'string' || !req.route) return false;
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(nonce)) return false;
  const bodyHash = createHash('sha256').update(req.body).digest('hex');
  // Like WordPress's REST server, a POST may name the real method in X-HTTP-Method-Override.
  const override = req.headers['x-http-method-override'];
  const method = req.method === 'POST' && typeof override === 'string' ? override.toUpperCase() : req.method;
  const text = `${method}\n${req.route}\n${ts}\n${nonce}\n${bodyHash}`;
  const expected = createHmac('sha256', TEST_SECRET).update(text).digest();
  const given = Buffer.from(sig, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

export function wpError(res: http.ServerResponse, status: number, code: string, message = code, data: Record<string, unknown> = {}, headers: Record<string, string> = {}): void {
  json(res, status, { code, message, data: { status, ...data } }, headers);
}

export async function startTestServer(initial?: Handler): Promise<TestServer> {
  let handler: Handler = initial ?? ((_req, res) => wpError(res, 500, 'no_handler'));
  const requests: SeenRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const base = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        route: routeOf(req.url ?? '/'),
        headers: req.headers,
        body: Buffer.concat(chunks),
      };
      const seen: SeenRequest = { ...base, signatureOk: verify(base) };
      requests.push(seen);
      Promise.resolve(handler(seen, res)).catch((error: unknown) => {
        if (!res.headersSent) wpError(res, 500, 'test_handler_failed', String(error));
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setHandler: (h) => {
      handler = h;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
