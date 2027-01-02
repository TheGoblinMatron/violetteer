type Destination = { pathname: string; search: string; hash: string };

export function isAuthPage(pathname: string) {
  return /^\/(login|register|forgot-password|reset-password|email-verified)\/*$/i.test(pathname);
}

// The landing page and the signed-in catalog share the root path.
export function isCatalogLink(search: string) {
  const params = new URLSearchParams(search);
  return ['q', 'tags', 'sort', 'photos', 'page'].some((key) => params.has(key));
}

// Keep the catalog query intact. Only app routes can supply a return path.
export function authLink(page: 'login' | 'register' | 'forgot-password', location: Destination) {
  const { pathname, search, hash } = location;
  if (/^\/(reset-password|email-verified)\/?$/i.test(pathname)) return '/' + page;
  if (/^\/(login|register|forgot-password)?\/?$/i.test(pathname)) return '/' + page + search + hash;
  return '/' + page + '?returnTo=' + encodeURIComponent(pathname + search + hash);
}

export function afterAuth({ search, hash }: Pick<Destination, 'search' | 'hash'>) {
  const params = new URLSearchParams(search);
  const target = params.get('returnTo');
  if (!target) return '/' + search + hash;

  params.delete('returnTo');
  const fallback = '/' + (params.size ? '?' + params : '') + hash;
  if (!/^\/(?!\/)/.test(target) || /[\\\r\n\t]/.test(target)) return fallback;
  const url = new URL(target, 'https://local.invalid');
  // Accept future app paths without a second route registry. Check the normalized
  // path as well, since dot segments and URL encoding can hide a second slash.
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return fallback;
  }
  if (path.startsWith('//') || /[\\\r\n\t]/.test(path) || isAuthPage(path) || /^\/api(?:\/|$)/i.test(path))
    return fallback;
  params.forEach((value, key) => url.searchParams.append(key, value));
  return url.pathname + url.search + (hash || url.hash);
}

// Keep app queries separate from the token and error parameters Better Auth adds.
export function emailCallback(
  page: 'email-verified' | 'reset-password',
  location: Destination & { origin: string },
) {
  const url = new URL('/' + page, location.origin);
  const login = authLink('login', location);
  if (login !== '/login') url.searchParams.set('login', login);
  return url.href;
}

export function emailDestination(
  params: URLSearchParams,
  page: 'login' | 'register' | 'forgot-password' = 'login',
) {
  const login = params.get('login') ?? '';
  return /^\/login(?:[?#]|$)/.test(login) ? login.replace(/^\/login/, '/' + page) : '/' + page;
}
