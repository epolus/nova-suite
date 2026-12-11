/* SPDX-License-Identifier: AGPL-3.0-only */
/**
 * Outbound fetch sink for admin-configured importer/OAuth/automation URLs.
 *
 * Kept in a dedicated file so .github/codeql/codeql-config.yml can exclude
 * this intentional sink. Callers must only pass hrefs from toPublicHttpHref()
 * after assertPublicHttpUrl() / assertPublicHost() (public http(s), no
 * credentials, private/loopback/link-local/metadata hosts blocked via hostname
 * + DNS, redirects disabled, and socket lookup pinned to the validated IP to
 * prevent DNS rebinding TOCTOU).
 */
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';

export type PinnedAddress = { address: string; family: 4 | 6 };

const MAX_RESPONSE_BYTES = 50 * 1024 * 1024; // 50 MiB safety cap

function normalizeHeaders(headers?: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key] = value;
    });
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      out[key] = value;
    }
  } else {
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined) out[key] = String(value);
    }
  }
  return out;
}

async function bodyToBuffer(body: RequestInit['body']): Promise<Buffer | undefined> {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf-8');
  if (body instanceof URLSearchParams) return Buffer.from(body.toString(), 'utf-8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (body instanceof Blob) return Buffer.from(await body.arrayBuffer());
  throw new TypeError('Unsupported request body type for publicHttpFetch');
}

export async function publicHttpFetch(
  href: string,
  init: RequestInit = {},
  pinned?: PinnedAddress,
): Promise<Response> {
  if (!pinned) {
    // Fallback path if called without a pinned address: still disables redirects.
    return fetch(href, { ...init, redirect: 'error' }); // codeql[js/request-forgery]
  }

  const parsed = new URL(href);
  const isHttps = parsed.protocol === 'https:';
  const method = (init.method || 'GET').toUpperCase();
  const reqHeaders = normalizeHeaders(init.headers);
  const bodyBuf = await bodyToBuffer(init.body);
  if (bodyBuf && !Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'content-length')) {
    reqHeaders['Content-Length'] = String(bodyBuf.byteLength);
  }
  if (!Object.keys(reqHeaders).some((k) => k.toLowerCase() === 'host')) {
    reqHeaders['Host'] = parsed.host;
  }

  const pinnedLookup: LookupFunction = (_hostname, options, callback) => {
    if (typeof options === 'object' && options && options.all) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
      return;
    }
    callback(null, pinned.address, pinned.family);
  };

  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;
  const pathWithQuery = `${parsed.pathname}${parsed.search}`;

  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = (isHttps ? https : http).request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
        port,
        path: pathWithQuery,
        method,
        headers: reqHeaders,
        lookup: pinnedLookup,
        ...(isHttps ? { servername: parsed.hostname.replace(/^\[|\]$/g, '') } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 500;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          fail(new TypeError('Redirect is not allowed'));
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > MAX_RESPONSE_BYTES) {
            req.destroy(new Error(`Response exceeded maximum size of ${MAX_RESPONSE_BYTES} bytes`));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          const headers = new Headers();
          for (const [key, value] of Object.entries(res.headers)) {
            if (Array.isArray(value)) {
              for (const entry of value) headers.append(key, entry);
            } else if (value !== undefined) {
              headers.set(key, value);
            }
          }
          const responseBody =
            status === 204 || status === 205 || status === 304 || method === 'HEAD'
              ? null
              : new Uint8Array(Buffer.concat(chunks));
          resolve(new Response(responseBody, { status, statusText: res.statusMessage || '', headers }));
        });
        res.on('error', fail);
      },
    );

    const signal = init.signal;
    const onAbort = () => {
      req.destroy(signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError'));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      req.on('close', () => signal.removeEventListener('abort', onAbort));
    }

    req.on('error', fail);
    if (bodyBuf && method !== 'GET' && method !== 'HEAD') {
      req.write(bodyBuf);
    }
    req.end();
  });
}
