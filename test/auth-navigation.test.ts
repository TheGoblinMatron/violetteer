import assert from 'node:assert/strict';
import test from 'node:test';
import { afterAuth, authLink } from '../src/lib/auth-navigation.ts';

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

test('returns to the original plant or list after sign-in', () => {
  for (const path of ['/plant/42?view=full#photos', '/list/7?q=A%26B', '/user/rose']) {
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
  ]) {
    assert.equal(afterAuth(local('/login?page=2&returnTo=' + encodeURIComponent(target))), '/?page=2');
  }
});

test('never copies email callback parameters into the sign-in URL', () => {
  assert.equal(authLink('login', local('/reset-password?token=synthetic')), '/login');
  assert.equal(authLink('login', local('/email-verified?error=expired')), '/login');
});
