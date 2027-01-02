import assert from 'node:assert/strict';
import test from 'node:test';

test('auth emails carry matching inline artwork and preserve the action in HTML and plain text', async (t) => {
  const previousKey = process.env.RESEND_API_KEY;
  process.env.RESEND_API_KEY = 'synthetic';
  t.after(() => {
    if (previousKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previousKey;
  });
  const requests = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'test' }));
  const { sendPasswordReset, sendVerificationEmail } = await import('../server/lib/email.ts');
  const to = 'test@example.invalid';
  const user = { name: '<Rose> & "Violet"', email: to };
  const url = 'https://example.invalid/action?a=1&next=%2F%3Fq%3Da%2520b';
  for (const kind of ['verified', 'reset']) {
    const result =
      kind === 'verified'
        ? await sendVerificationEmail({ to, user, verifyUrl: url })
        : await sendPasswordReset({ to, user, resetUrl: url });
    assert.ok(result.ok);
    const options = requests.mock.calls.at(-1)!.arguments[1];
    const { html, text, attachments, from, reply_to } = JSON.parse(String(options?.body));
    assert.equal(from, 'Violetteer <noreply@violetteer.com>');
    assert.deepEqual([reply_to].flat(), ['hello@violetteer.com']);
    assert.equal(attachments.length, 1);
    const [art] = attachments;
    assert.equal(art.content_id, kind + '-violets');
    assert.equal(art.content_type, 'image/jpeg');
    assert.equal(Buffer.from(art.content, 'base64').readUInt16BE(), 0xffd8);
    assert.ok(html.includes(`src="cid:${art.content_id}"`));
    assert.ok(html.includes('&lt;Rose&gt; &amp; &quot;Violet&quot;'));
    assert.equal(html.split(`href="${url.replace('&', '&amp;')}"`).length, 3);
    assert.ok(text.includes(url));
    assert.ok(text.includes(kind === 'verified' ? 'Verify email' : 'Reset password'));
  }
  assert.equal(requests.mock.callCount(), 2);
  const logs = t.mock.method(console, 'error', () => {});
  requests.mock.mockImplementation(async () => Response.json({ message: url }, { status: 403 }));
  const failed = await sendPasswordReset({ to, user, resetUrl: url });
  assert.equal(failed.ok, false);
  assert.ok(!JSON.stringify([failed, logs.mock.calls.map((c) => c.arguments)]).includes(url));
});
