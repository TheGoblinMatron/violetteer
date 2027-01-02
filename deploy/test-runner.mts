import assert from 'node:assert/strict';

const expected = ['started', process.env.EXPECTED_RESULT];
const timer = setTimeout(() => process.exit(1), 90000);
globalThis.fetch = async (url, options) => {
  if (url instanceof URL && url.hostname === 'localhost') {
    assert.equal(url.searchParams.get('resource'), 'https://storage.azure.com/');
    assert.equal(url.searchParams.get('client_id'), 'fixture');
    return Response.json({ access_token: 'fixture', expires_on: Date.now() / 1000 + 600 });
  }
  const state = expected.shift();
  assert.equal(
    url,
    'https://violetfixture.blob.core.windows.net/migration-results/' + 'a'.repeat(32) + '/' + state,
  );
  assert.ok(options);
  const headers = new Headers(options.headers);
  assert.equal(headers.get('Authorization'), 'Bearer fixture');
  assert.equal(headers.get('If-None-Match'), '*');
  assert.equal(options.body, process.env.RELEASE_SHA);
  if (!expected.length) {
    clearTimeout(timer);
    setImmediate(() => process.exit(0));
  }
  return new Response(null, { status: 201 });
};
