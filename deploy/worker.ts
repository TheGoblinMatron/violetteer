interface WorkerEnv {
  API_ORIGIN?: string;
  MEDIA?: { get(key: string): Promise<{ body: BodyInit } | null | undefined> };
}

// Only /api and /api/* run this Worker. Static files and SPA navigation
// are served directly by Cloudflare under the same Access application.
export default {
  async fetch(request: Request, env: WorkerEnv) {
    const incoming = new URL(request.url);
    if (incoming.pathname !== '/api' && !incoming.pathname.startsWith('/api/')) {
      return new Response(null, { status: 404 });
    }
    const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!assertion) return new Response(null, { status: 403 });

    if (!env.API_ORIGIN) return new Response(null, { status: 503 });
    const target = new URL(env.API_ORIGIN);
    if (target.protocol !== 'https:' || !target.hostname.endsWith('.ondigitalocean.app')) {
      return new Response(null, { status: 503 });
    }
    target.pathname = incoming.pathname;
    target.search = incoming.search;
    const headers = new Headers({ 'X-Violetteer-Access': assertion });
    for (const name of [
      'x-catalog-scope',
      'if-none-match',
      'accept',
      'content-type',
      'origin',
      'sec-fetch-site',
    ]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const cookies = request.headers
      .get('cookie')
      ?.split(/; */)
      .filter((value) => /^(?:__Secure-)?better-auth\./.test(value));
    if (cookies?.length) headers.set('cookie', cookies.join('; '));
    // Forward redirects to the browser, never send session cookies to R2.
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
      cache: 'no-store',
    });
    if (response.status !== 204 || !incoming.pathname.startsWith('/api/media/')) return response;
    const key = response.headers.get('X-Violetteer-Media');
    if (!key || incoming.pathname !== '/api/media/' + key) return new Response(null, { status: 404 });
    if (!env.MEDIA) return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    const object = await env.MEDIA.get(key);
    if (!object) return new Response(null, { status: 404 });
    return new Response(object.body, {
      headers: {
        'Content-Type': 'image/webp',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};
