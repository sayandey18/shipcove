import { open } from 'node:fs/promises';
import { ShipcoveError, throwIfAborted } from '../errors';
import type { ShipcoveClient } from '../http/client';

export interface UploadOptions {
  client: ShipcoveClient;
  deploymentId: string;
  file: string;
  totalSize: number;
  chunkSize: number;
  totalChunks: number;
  /** Only these chunks are sent (for resuming). Default: all. */
  only?: readonly number[];
  /** Chunks in flight at once. The protocol recommends at most 3. */
  concurrency?: number;
  signal?: AbortSignal;
  /** Called after each chunk with the bytes confirmed so far. */
  onProgress?: (sentBytes: number, totalBytes: number, chunk: number) => void;
}

export function expectedChunks(totalSize: number, chunkSize: number): number {
  return Math.max(1, Math.ceil(totalSize / chunkSize));
}

export function chunkLength(index: number, totalSize: number, chunkSize: number, totalChunks: number): number {
  return index === totalChunks - 1 ? totalSize - chunkSize * (totalChunks - 1) : chunkSize;
}

/**
 * Sends the package in fixed-size chunks, up to three at a time. Each chunk
 * is read straight from disk, so memory use stays at about
 * concurrency × chunkSize. The signature on each request covers the chunk's
 * SHA-256, so the server checks every chunk's integrity on arrival.
 */
export async function uploadChunks(options: UploadOptions): Promise<void> {
  const { client, deploymentId, file, totalSize, chunkSize, totalChunks } = options;
  if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
    throw new ShipcoveError('PROTOCOL_MISMATCH', `The server gave an invalid chunk size (${chunkSize}).`);
  }
  if (totalChunks !== expectedChunks(totalSize, chunkSize)) {
    throw new ShipcoveError(
      'PROTOCOL_MISMATCH',
      `The server expects ${totalChunks} chunks, but ${totalSize} bytes in ${chunkSize}-byte chunks is ${expectedChunks(totalSize, chunkSize)}.`,
    );
  }
  const queue = [...(options.only ?? Array.from({ length: totalChunks }, (_, i) => i))].sort((a, b) => a - b);
  for (const index of queue) {
    if (!Number.isInteger(index) || index < 0 || index >= totalChunks) {
      throw new ShipcoveError('PROTOCOL_MISMATCH', `The server asked for chunk ${index}, which does not exist.`);
    }
  }
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 3, 3));
  const alreadySent = options.only
    ? totalSize - queue.reduce((sum, i) => sum + chunkLength(i, totalSize, chunkSize, totalChunks), 0)
    : 0;
  let sent = alreadySent;
  options.onProgress?.(sent, totalSize, -1);

  // One controller stops the other workers as soon as one chunk fails for good.
  const stop = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, stop.signal]) : stop.signal;
  const handle = await open(file, 'r');
  let failure: unknown;
  try {
    const worker = async () => {
      for (;;) {
        const index = queue.shift();
        if (index === undefined || failure !== undefined) return;
        throwIfAborted(signal);
        const length = chunkLength(index, totalSize, chunkSize, totalChunks);
        const buffer = Buffer.allocUnsafe(length);
        const { bytesRead } = await handle.read(buffer, 0, length, index * chunkSize);
        if (bytesRead !== length) {
          throw new ShipcoveError('PACKAGE_INVALID', 'The package file changed or got shorter while it was being uploaded.');
        }
        try {
          await client.uploadChunk(deploymentId, index, buffer, signal);
        } catch (error) {
          failure ??= error;
          stop.abort();
          throw error;
        }
        sent += length;
        options.onProgress?.(sent, totalSize, index);
      }
    };
    const results = await Promise.allSettled(Array.from({ length: concurrency }, worker));
    if (failure !== undefined) throw failure;
    const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (rejected) throw rejected.reason;
  } finally {
    await handle.close();
  }
}
