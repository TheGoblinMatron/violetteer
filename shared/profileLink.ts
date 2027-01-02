export function profileLink(value: string | null): URL | null {
  if (!value) return null;
  const url = URL.parse(value);
  return url?.protocol === 'https:' ? url : null;
}
