import assert from 'node:assert/strict';
import test from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { azureGate, validateRuntime } from '../server/lib/runtime.ts';

const preview = {
  NODE_ENV: 'production',
  FRONTEND_URL: 'https://preview.example.com',
  DATABASE_URL: 'postgres://test@localhost/preview?sslmode=verify-full',
  BETTER_AUTH_SECRET: 'a'.repeat(40),
  RESEND_API_KEY: 'fake',
  AZURE_TENANT_ID: '00000000-0000-0000-0000-000000000001',
  AZURE_CLIENT_ID: '00000000-0000-0000-0000-000000000002',
  AZURE_TESTER_IDS: '00000000-0000-0000-0000-000000000003',
  AZURE_STORAGE_ACCOUNT: 'testmedia',
  IDENTITY_ENDPOINT: 'http://localhost',
  IDENTITY_HEADER: 'fake',
};

test('Azure fails closed with incomplete or unsafe settings', () => {
  validateRuntime(preview);
  const mail = {
    ...preview,
    RESEND_API_KEY: '',
    AZURE_MAIL_HOST: 'test.unitedstates.communication.azure.com',
    AZURE_MAIL_SENDER: 'DoNotReply@demo.azurecomm.net',
    AZURE_MAIL_KEY: 'A'.repeat(44),
  };
  validateRuntime(mail);
  assert.throws(() =>
    validateRuntime({ ...mail, AZURE_MAIL_KEY: '@Microsoft.KeyVault(VaultName=test;SecretName=test)' }),
  );
  assert.throws(() => validateRuntime({ ...mail, AZURE_MAIL_HOST: 'wrong.invalid' }));
  for (const key of Object.keys(preview).filter((k) => k !== 'NODE_ENV'))
    assert.throws(() => validateRuntime({ ...preview, [key]: '' }));
  for (const change of [
    { AZURE_TESTER_IDS: '*' },
    { AZURE_STORAGE_ACCOUNT: 'example.org' },
    { DATABASE_URL: 'postgres://test@localhost/preview?sslmode=require' },
    { FRONTEND_URL: 'http://localhost' },
    { BETTER_AUTH_SECRET: 'weak' },
    { BETTER_AUTH_SECRET: '@Microsoft.KeyVault(VaultName=fixture;SecretName=auth-secret)' },
    { BETTER_AUTH_URL: 'https://other.example.com' },
  ])
    assert.throws(() => validateRuntime({ ...preview, ...change }));
});

test('only signed, current, allowlisted Entra identities for this tenant and app pass', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const gate = azureGate(preview, publicKey);
  const claims = {
    iss: 'https://login.microsoftonline.com/' + preview.AZURE_TENANT_ID + '/v2.0',
    aud: preview.AZURE_CLIENT_ID,
    oid: preview.AZURE_TESTER_IDS,
    sub: 'tester',
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  async function run(token?: string) {
    const req: Parameters<typeof gate>[0] = {
      method: 'GET',
      path: '/',
      get: (name) => (name === 'X-MS-TOKEN-AAD-ID-TOKEN' ? token : 'spoofed'),
    };
    let result: number | string | undefined;
    await gate(
      req,
      { sendStatus: (status) => (result = status), status: () => assert.fail('Unexpected document') },
      () => {
        result = req.tester;
      },
    );
    return result;
  }
  assert.equal(await run(), 403);
  assert.equal(await run('invalid'), 403);
  const sign = (changes: object) =>
    new SignJWT({ ...claims, ...changes }).setProtectedHeader({ alg: 'RS256' }).sign(privateKey);
  for (const change of [{ iss: 'wrong' }, { aud: 'wrong' }, { exp: 1 }, { oid: 'other' }, { oid: undefined }])
    assert.equal(await run(await sign(change)), 403);
  assert.equal(await run(await sign({})), 'tester');
});

test('managed identity tokens stay scoped to each client and resource and refresh before expiry', async (t) => {
  const { identityToken, postgresResource } = await import('../server/lib/identity.ts');
  const original = process.env.IDENTITY_ENDPOINT;
  process.env.IDENTITY_ENDPOINT = 'http://localhost/identity';
  t.after(() => {
    if (original === undefined) delete process.env.IDENTITY_ENDPOINT;
    else process.env.IDENTITY_ENDPOINT = original;
  });
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: URL) => {
    requests.push(url.searchParams.get('client_id') + ':' + url.searchParams.get('resource'));
    return Response.json({
      access_token: 'fixture-' + requests.length,
      expires_on: Date.now() / 1000 + (requests.length === 1 ? 30 : 600),
    });
  });
  assert.equal(await identityToken(postgresResource, 'runtime'), 'fixture-1');
  assert.equal(await identityToken(postgresResource, 'runtime'), 'fixture-2');
  assert.equal(await identityToken(postgresResource, 'runtime'), 'fixture-2');
  await identityToken(postgresResource, 'migrator');
  await identityToken('https://storage.azure.com/', 'runtime');
  assert.deepEqual(requests, [
    'runtime:' + postgresResource,
    'runtime:' + postgresResource,
    'migrator:' + postgresResource,
    'runtime:https://storage.azure.com/',
  ]);
});
