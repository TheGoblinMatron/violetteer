import { rateLimits, thumbnailIntervalMs } from '../../shared/limits.ts';

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

function retryDelay(response: Response, fallback: number) {
  const value = response.headers.get('Retry-After');
  if (!value) return fallback;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : fallback;
}

// One scheduler per sync so concurrent workers share the same request budget.
export function thumbnailDownloader(signal: AbortSignal) {
  // Hosted media shares the API budget with interactive requests.
  // Space starts across all workers and honor throttling across the whole queue.
  let nextStart = 0;
  let stopped = false;
  let throttles = 0;
  async function download(url: string): Promise<Response | 'missing' | undefined> {
    for (let attempt = 0; attempt < 3; attempt++) {
      while (!stopped && nextStart > Date.now()) await wait(nextStart - Date.now(), signal);
      signal.throwIfAborted();
      if (stopped) return;
      if (/^(?:https?:\/\/[^/]+)?\/api\/media\//i.test(url)) nextStart = Date.now() + thumbnailIntervalMs;
      const round = throttles;
      const backoff = 500 * 2 ** attempt;
      let response: Response;
      try {
        response = await fetch(url, { signal, cache: 'no-store', credentials: 'same-origin' });
      } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof TypeError)) throw error;
        if (attempt < 2) await wait(backoff, signal);
        continue;
      }
      signal.throwIfAborted();
      if (
        response.status === 200 &&
        response.headers.get('content-type')?.toLowerCase().startsWith('image/')
      ) {
        throttles = 0;
        return response;
      }
      // Release unused response bodies before retrying or continuing the queue.
      void response.body?.cancel().catch(() => {});
      if (response.status === 404) return 'missing';
      if (response.status === 429 || (response.status === 503 && response.headers.has('Retry-After'))) {
        const delay = retryDelay(response, rateLimits.thumbnailMaxWaitMs);
        // Concurrent requests from the same round share a single retry.
        if (round === throttles) throttles++;
        // Leave long outages for manual retry instead of holding the sync lock.
        if (throttles >= 3 || delay > rateLimits.thumbnailMaxWaitMs) {
          stopped = true;
          return;
        }
        nextStart = Math.max(nextStart, Date.now() + delay);
      } else if (response.status >= 500 || response.status === 408) {
        const delay = retryDelay(response, backoff);
        if (attempt === 2 || delay > rateLimits.thumbnailMaxWaitMs) return;
        await wait(delay, signal);
      } else break;
    }
  }
  return download;
}
