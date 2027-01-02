export function retryDelay(response: Response, fallback: number) {
  const value = response.headers.get('Retry-After');
  if (!value) return fallback;
  if (/^\d+$/.test(value)) {
    const ms = Number(value) * 1000;
    return Number.isSafeInteger(ms) ? ms : fallback;
  }
  // Date.parse also accepts malformed delta values like "-1" as calendar dates.
  if (!/^[a-z]{3}/i.test(value)) return fallback;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : fallback;
}
