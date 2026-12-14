// A small, independent client for the WPShip wire protocol (docs/PROTOCOL.md).
// The e2e suite uses it for the negative cases (bad key, bad signature, replay,
// tampered package) and to read history, so those checks don't depend on the
// engine under test signing its own requests correctly.

import { createHash, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';

export function parseConnectionString(str) {
  if (!str.startsWith('wpship1.')) throw new Error('not a wpship1 connection string');
  const json = JSON.parse(Buffer.from(str.slice('wpship1.'.length), 'base64url').toString('utf8'));
  return { url: json.url, keyId: json.keyId, secret: json.secret };
}

export function sign({ secret, method, path, timestamp, nonce, body }) {
  const bodyHash = createHash('sha256').update(body || Buffer.alloc(0)).digest('hex');
  const stringToSign = [method.toUpperCase(), path, String(timestamp), nonce, bodyHash].join('\n');
  return createHmac('sha256', Buffer.from(secret, 'utf8')).update(stringToSign).digest('hex');
}

export class WpshipClient {
  constructor({ url, keyId, secret, caFile }) {
    this.url = url.replace(/\/+$/, '');
    this.keyId = keyId;
    this.secret = secret;
    this.ca = caFile ? fs.readFileSync(caFile) : undefined;
  }

  // overrides: { secret, keyId, nonce, timestamp, signature } to forge bad requests.
  request(method, route, { json, raw, overrides = {}, query = '' } = {}) {
    const body = raw ? raw : json !== undefined ? Buffer.from(JSON.stringify(json)) : Buffer.alloc(0);
    const path = `/wpship/v1${route}`;
    const timestamp = overrides.timestamp ?? Math.floor(Date.now() / 1000);
    const nonce = overrides.nonce ?? randomBytes(24).toString('base64url');
    const signature =
      overrides.signature ?? sign({ secret: overrides.secret ?? this.secret, method, path, timestamp, nonce, body });
    const headers = {
      'X-WPShip-Key': overrides.keyId ?? this.keyId,
      'X-WPShip-Timestamp': String(timestamp),
      'X-WPShip-Nonce': nonce,
      'X-WPShip-Signature': signature,
      'Content-Length': String(body.length),
    };
    if (raw) headers['Content-Type'] = 'application/octet-stream';
    else if (json !== undefined) headers['Content-Type'] = 'application/json';
    const target = new URL(`${this.url}/wp-json${path}${query}`);
    return new Promise((resolve, reject) => {
      const req = https.request(target, { method, headers, ca: this.ca }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data = null;
          try {
            data = JSON.parse(text);
          } catch {
            data = { raw: text.slice(0, 500) };
          }
          resolve({ status: res.statusCode, data, nonce, timestamp });
        });
      });
      req.on('error', reject);
      req.end(body);
    });
  }

  // Uploads a package file and finalizes it. Returns { init, finalize }.
  async upload(file, manifest, { sha256Override, options = {} } = {}) {
    const bytes = fs.readFileSync(file);
    const sha256 = sha256Override ?? createHash('sha256').update(bytes).digest('hex');
    const init = await this.request('POST', '/deployments', { json: { manifest, totalSize: bytes.length, sha256, options } });
    if (init.status !== 201) return { init };
    const { id, chunkSize, totalChunks } = init.data;
    for (let n = 0; n < totalChunks; n++) {
      const part = bytes.subarray(n * chunkSize, Math.min(bytes.length, (n + 1) * chunkSize));
      let res = await this.request('PUT', `/deployments/${id}/chunks/${n}`, { raw: part });
      if (res.status === 405 || (res.status === 403 && !String(res.data?.code || '').startsWith('wpship_'))) {
        res = await this.request('POST', `/deployments/${id}/chunks/${n}`, { raw: part });
      }
      if (res.status !== 200) return { init, chunk: res };
    }
    const finalize = await this.request('POST', `/deployments/${id}/finalize`, { json: {} });
    return { init, finalize, id };
  }

  async applyUntilDone(id, { maxCalls = 500 } = {}) {
    let last;
    for (let i = 0; i < maxCalls; i++) {
      last = await this.request('POST', `/deployments/${id}/apply`, { json: {} });
      if (last.status === 202) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      if (last.status !== 200 || last.data.done) return last;
    }
    return last;
  }
}
