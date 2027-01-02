import assert from 'node:assert/strict';
import test from 'node:test';
import { afterAuth, authLink, emailCallback, emailDestination } from '../src/lib/auth-navigation.ts';

const local = (path: string) => new URL(path, 'https://example.test');

test('preserves catalog filters, repeated parameters and fragments through account pages', () => {
  const catalog = '/?q=Blue%20Moon&tags=1,2&page=3&x=a&x=b#results';
  const login = authLink('login', local(catalog));
  assert.equal(login, '/login' + catalog.slice(1));
  const register = authLink('register', local(login));
  const forgot = authLink('forgot-password', local(register));
  assert.equal(authLink('login', local(forgot)), login);
  assert.equal(afterAuth(local(login)), catalog);
});

test('returns to local pages without maintaining a list of private routes', () => {
  for (const path of [
    '/future/section/my-item?view=details#notes',
    '/plant/42?view=full#photos',
    '/plant/34/edit?tab=details#registration',
    '/plant/new',
    '/settings',
    '/admin',
    '/admin/name-reviews',
    '/list/7?q=A%26B',
    '/list/new',
    '/list/7/edit',
    '/user/rose',
  ]) {
    const login = authLink('login', local(path));
    assert.equal(afterAuth(local(login)), path);
  }
});

test('does not redirect to external URLs or loop back to authentication', () => {
  for (const target of [
    'https://example.org',
    '//example.org',
    '/\\example.org',
    '/..//example.org',
    '/login',
    '/register',
    '/forgot-password',
    '/EMAIL-verified/',
    '/reset-password?token=synthetic',
    '/%6cogin',
    '/%2fexample.org',
    '/%5Cexample.org',
    '/api/auth/get-session',
    '/bad%path',
  ]) {
    assert.equal(afterAuth(local('/login?page=2&returnTo=' + encodeURIComponent(target))), '/?page=2');
  }
});

test('never copies email callback parameters into the sign-in URL', () => {
  assert.equal(authLink('login', local('/reset-password?token=synthetic')), '/login');
  assert.equal(authLink('login', local('/email-verified?error=expired')), '/login');
});

test('email callbacks separate provider parameters from catalog state', () => {
  for (const page of ['email-verified', 'reset-password'] as const) {
    const origin = local('/register?q=Pink%20Star&error=filter&x=1&x=2#top');
    const callback = new URL(emailCallback(page, origin));
    callback.searchParams.set('token', 'synthetic');
    callback.searchParams.set('error', 'expired');
    assert.equal(emailDestination(callback.searchParams), '/login' + origin.search + origin.hash);
    assert.equal(
      emailDestination(callback.searchParams, 'forgot-password'),
      '/forgot-password' + origin.search + origin.hash,
    );
    for (const login of ['//example.org', '/login/../settings', '/register', '/loginx']) {
      callback.searchParams.set('login', login);
      assert.equal(emailDestination(callback.searchParams), '/login');
    }
  }
});
