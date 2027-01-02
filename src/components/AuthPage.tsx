import RetryNotice from './RetryNotice.tsx';
import { useRetryCountdown } from '../hooks/useRetryCountdown.ts';
import { Button, Alert } from '../design-system/index.ts';
import { FieldInput } from '../design-system/controls.ts';
import VerificationRequest from './VerificationRequest.tsx';
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout, PasswordField } from './AuthLayout.tsx';
import { useAuth } from '../context/useAuth.ts';
import { afterAuth, authLink } from '../lib/auth-navigation.ts';

export default function AuthPage({ register = false }: { register?: boolean }) {
  const location = useLocation();
  const { isAuthenticated, signIn, signInWithPasskey, signUp } = useAuth();
  const [error, setError] = useState('');
  const { seconds, start } = useRetryCountdown();
  const [pending, setPending] = useState<'password' | 'passkey' | null>(null);
  const loading = pending !== null;
  const navigate = useNavigate();

  // AuthProvider remounts the router when the session changes.
  if (isAuthenticated) return <Navigate replace to={afterAuth(location)} />;

  async function handlePasskey() {
    setError('');
    setPending('passkey');
    try {
      await signInWithPasskey();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Passkey sign-in failed. Try your password.');
    } finally {
      setPending(null);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading || seconds) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get('email')).trim();
    const password = String(fields.get('password'));
    setError('');
    setPending('password');
    try {
      if (register) {
        const name = String(fields.get('name')).trim();
        await signUp(email, password, name || email.split('@')[0]);
      } else {
        const result = await signIn(email, password);
        if (typeof result === 'object') return start(result.retryMs);
        if (result !== 'unverified') return;
      }
      // Keep the address out of URLs and survive a session refresh after signup.
      navigate(authLink('register', location), { replace: true, state: { checkEmail: true, email } });
    } catch (err) {
      setError((err instanceof Error && err.message) || 'Something went wrong. Please try again.');
    } finally {
      setPending(null);
    }
  }

  return (
    <AuthLayout artwork={register ? 'register' : 'login'}>
      {register && location.state?.checkEmail ? (
        <VerificationRequest email={location.state.email} />
      ) : (
        <form onSubmit={handleSubmit} aria-busy={loading}>
          <h1>
            {register ? (
              'Create an account'
            ) : (
              <>
                Welcome <em>back.</em>
              </>
            )}
          </h1>
          <p>{register ? 'Start your free Violetteer collection.' : 'Sign in to Violetteer'}</p>
          {seconds ? (
            <RetryNotice seconds={seconds}>Too many sign-in attempts.</RetryNotice>
          ) : error ? (
            <Alert severity="error">{error}</Alert>
          ) : (
            location.state?.passwordReset && (
              <Alert severity="success">Password reset! Sign in with your new password.</Alert>
            )
          )}
          {register && (
            <div>
              <label htmlFor="name">
                Display name <span>(optional)</span>
              </label>
              <FieldInput id="name" name="name" autoComplete="nickname" autoFocus disabled={loading} />
            </div>
          )}
          <div>
            <label htmlFor="email">Email</label>
            <FieldInput
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              autoFocus={!register}
              required
              disabled={loading}
            />
          </div>
          <PasswordField newPassword={register} disabled={loading}>
            {!register && (
              <Link className="auth-forgot" to={authLink('forgot-password', location)}>
                Forgot password?
              </Link>
            )}
          </PasswordField>
          <Button size="large" variant="contained" type="submit" disabled={loading || seconds > 0}>
            {register
              ? loading
                ? 'Creating account…'
                : 'Create account'
              : pending === 'password'
                ? 'Signing in…'
                : 'Sign in'}
          </Button>
          {!register && window.PublicKeyCredential && (
            <Button size="large" variant="outlined" type="button" disabled={loading} onClick={handlePasskey}>
              {pending === 'passkey' ? 'Waiting for your device…' : 'Sign in with a passkey'}
            </Button>
          )}
          <div className="auth-switch">
            {register ? 'Already have an account?' : 'New to Violetteer?'}{' '}
            <Link replace to={authLink(register ? 'login' : 'register', location)}>
              {register ? 'Sign in' : 'Create a free account'}
            </Link>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
