import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { afterAuth, emailCallback, emailDestination } from '../src/lib/auth-navigation.ts';
import { isolatedDatabase } from './isolated-database.ts';

test(
  'account emails complete verification and password recovery',
  {
    skip: process.env.CATALOG_ROUTE_TESTS !== '1',
  },
  async (t) => {
    isolatedDatabase(t);
    const origin = 'http://localhost:5173';
    const api = 'http://localhost:3001/api/auth';
    Object.assign(process.env, {
      NODE_ENV: 'test',
      BETTER_AUTH_SECRET: randomUUID(),
      BETTER_AUTH_URL: 'http://localhost:3001',
      FRONTEND_URL: origin,
      RESEND_API_KEY: 'synthetic',
    });
    // Exercise the actual Better Auth and Resend handlers without delivering email.
    const mail: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
      const { text } = JSON.parse(String(options.body));
      mail.push(text);
      return Response.json({ id: 'test' });
    });
    const { auth } = await import('../server/lib/auth.ts');
    const { prisma } = await import('../server/lib/prisma.ts');
    t.after(() => prisma.$disconnect());

    function post(path: string, body: object) {
      return auth.handler(
        new Request(api + path, {
          method: 'POST',
          headers: { origin, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    }
    async function followEmail() {
      const action = mail.shift()?.match(/https?:\/\/\S+/)?.[0];
      assert.ok(action?.startsWith(api + '/'));
      const response = await auth.handler(new Request(action!));
      assert.equal(response.status, 302);
      const location = new URL(response.headers.get('location')!);
      assert.equal(location.origin, origin);
      const login = emailDestination(location.searchParams);
      assert.equal(afterAuth(new URL(login, origin)), destination);
      return { response, location };
    }

    const email = 'rose@example.invalid';
    const password = randomUUID();
    const destination = '/plant/42?q=Pink%20Star&x=1&x=2#photos';
    const query = '?returnTo=' + encodeURIComponent(destination);
    const callbackURL = emailCallback('email-verified', new URL('/register' + query, origin));
    const signup = await post('/sign-up/email', { name: 'Rose', email, password, callbackURL });
    assert.ok(signup.ok);
    const lists = () =>
      prisma.list.findMany({
        where: { user: { email } },
        select: { name: true, isPublic: true },
        orderBy: { name: 'asc' },
      });
    const wishlist = { name: 'Wishlist', isPublic: false };
    assert.deepEqual(await lists(), [wishlist]);
    const signIn = await post('/sign-in/email', { email, password });
    assert.equal(signIn.status, 403);
    assert.equal((await signIn.json()).code, 'EMAIL_NOT_VERIFIED');
    assert.equal(mail.length, 1);
    mail.shift(); // Simulate losing the first email.
    async function resend(address: string) {
      const response = await post('/send-verification-email', { email: address, callbackURL });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: true });
    }
    await resend('unknown@example.invalid');
    assert.equal(mail.length, 0);
    await resend(email);
    assert.equal(mail.length, 1);
    const verified = await followEmail();
    assert.equal(verified.location.pathname, '/email-verified');
    assert.ok(verified.response.headers.has('set-cookie'));
    assert.deepEqual(await lists(), [{ name: 'My Collection', isPublic: false }, wishlist]);
    await prisma.list.deleteMany({ where: { user: { email }, name: 'My Collection' } });
    assert.ok((await post('/sign-in/email', { email, password })).ok);

    await resend(email);
    assert.equal(mail.length, 0);
    const redirectTo = emailCallback('reset-password', new URL('/forgot-password' + query, origin));
    assert.ok((await post('/request-password-reset', { email: 'other@example.invalid', redirectTo })).ok);
    assert.equal(mail.length, 0);
    assert.ok((await post('/request-password-reset', { email, redirectTo })).ok);
    const reset = await followEmail();
    assert.equal(reset.location.pathname, '/reset-password');
    const token = reset.location.searchParams.get('token');
    assert.ok(token);
    const newPassword = randomUUID();
    assert.ok((await post('/reset-password', { token, newPassword })).ok);
    assert.ok(!(await post('/reset-password', { token, newPassword: password })).ok);
    assert.equal((await post('/sign-in/email', { email, password })).status, 401);
    assert.ok((await post('/sign-in/email', { email, password: newPassword })).ok);
    assert.deepEqual(await lists(), [wishlist]);
  },
);
