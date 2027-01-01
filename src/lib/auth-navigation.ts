type Destination = { pathname: string; search: string; hash: string };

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
  if (
    !/^\/(?:plant\/\d+|list\/(?:new|\d+(?:\/edit)?)|user\/[^/]+|settings|admin(?:\/name-reviews)?)?\/?$/.test(
      url.pathname,
    ) ||
    url.pathname.startsWith('//')
  )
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
