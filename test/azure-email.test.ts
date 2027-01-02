import assert from 'node:assert/strict';
import test from 'node:test';

test('Azure sends one signed request per verification or reset and never logs links on failure', async (t) => {
  const host = 'fixture.unitedstates.communication.azure.com';
  const sender = 'DoNotReply@demo.azurecomm.net';
  Object.assign(process.env, {
    AZURE_MAIL_HOST: host,
    AZURE_MAIL_SENDER: sender,
    AZURE_MAIL_KEY: 'A'.repeat(44),
  });
  const { sendVerificationEmail, sendPasswordReset } = await import('../server/lib/email.ts');
  const to = 'tester@example.invalid';
  const user = { name: 'Test', email: to };
  const link = 'https://example.invalid/action?token=synthetic';
  let calls = 0;
  const errors = t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    calls++;
    assert.equal(url, 'https://' + host + '/emails:send?api-version=2023-03-31');
    assert.equal(opts.redirect, 'error');
    assert.match(new Headers(opts.headers).get('Authorization')!, /^HMAC-SHA256 /);
    const message = JSON.parse(String(opts.body));
    assert.equal(message.senderAddress, sender);
    assert.deepEqual(message.recipients.to, [{ address: to }]);
    assert.ok(message.content.plainText.includes(link));
    assert.ok(message.content.html.includes(link));
    return Response.json({ id: 'test' }, { status: calls === 3 ? 403 : 202 });
  });
  assert.ok((await sendVerificationEmail({ to, user, verifyUrl: link })).ok);
  assert.ok((await sendPasswordReset({ to, user, resetUrl: link })).ok);
  assert.equal((await sendPasswordReset({ to, user, resetUrl: link })).ok, false);
  assert.equal(calls, 3);
  assert.deepEqual(errors.mock.calls[0].arguments, ['[email] Azure delivery request failed']);
});
