import { httpsUrl } from './catalog.mjs';

export class HttpError extends Error {
  constructor(status, hostname, retryAfter) {
    super('HTTP ' + status + ' from ' + hostname);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export async function download(url, { hosts, limit, timeout = 12000, attempts = 3, method = 'GET', request = fetch }) {
  for (let attempt = 0; ; attempt++) {
    try {
      let current = url;
      const signal = AbortSignal.timeout(timeout);
      for (let redirects = 0; redirects <= 4; redirects++) {
        if (!httpsUrl(current) || !hosts.includes(new URL(current).hostname)) throw new Error('Disallowed HTTPS origin');
        const response = await request(current, {
          redirect: 'manual', method, signal, headers: { 'User-Agent': 'CuratedTachimanga-Repository/0.1' },
        }).catch(error => {
          throw new Error('Network request failed for ' + new URL(current).hostname, { cause: error, code: 'network' });
        });
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel();
          const location = response.headers.get('location');
          if (!location || redirects === 4) throw new Error('Invalid or excessive redirects');
          current = new URL(location, current).href;
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel();
          throw new HttpError(response.status, new URL(current).hostname, response.headers.get('retry-after'));
        }
        if (method === 'HEAD') return { bytes: Buffer.alloc(0), url: current, type: response.headers.get('content-type') };
        const length = response.headers.get('content-length');
        if (!response.body || Number(length) > limit) {
          await response.body?.cancel();
          throw new Error('Missing or oversized response');
        }
        const chunks = [];
        let size = 0;
        const reader = response.body.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) throw new Error('Response exceeds byte limit');
            chunks.push(value);
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
        if (size === 0) throw new Error('Empty response');
        return { bytes: Buffer.concat(chunks), url: current, type: response.headers.get('content-type') };
      }
    } catch (error) {
      const retryable = error.cause || error.name === 'TimeoutError' || [408, 500, 502, 503, 504].includes(error.status);
      if (!retryable || attempt + 1 >= attempts) throw error;
      await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)));
    }
  }
}

