import { useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { authLink } from '../lib/auth-navigation.ts';
import { requestPasswordReset } from '../lib/auth-client.ts';
import { AuthLayout } from './AuthLayout.tsx';

export default function ForgotPasswordPage() {
  const login = authLink('login', useLocation());
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    // Show the same confirmation regardless of whether the address has an account.
    await requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password?login=${encodeURIComponent(login)}`,
    }).catch(() => {});
    setLoading(false);
    setSubmitted(true);
  }

  const back = (
    <div className="auth-switch">
      <Link to={login}>Back to sign in</Link>
    </div>
  );
  return (
    <AuthLayout artwork="forgot">
      {submitted ? (
        <section role="status">
          <h1>
            Check your <em>email.</em>
          </h1>
          <p>
            If there’s an account for <strong>{email}</strong>, you’ll receive a reset link shortly. It
            expires in one hour.
          </p>
          <p>
            Can’t find it? Check your spam folder or{' '}
            <button className="auth-retry" onClick={() => setSubmitted(false)}>
              try again
            </button>
            .
          </p>
          {back}
        </section>
      ) : (
        <form onSubmit={handleSubmit} aria-busy={loading}>
          <h1>
            Forgot your <em>password?</em>
          </h1>
          <p>Enter your account email and we’ll send you a link to reset your password.</p>
          <div>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={loading}
            />
          </div>
          <button type="submit" disabled={loading}>
            {loading ? 'Sending…' : 'Send reset link'}
          </button>
          {back}
        </form>
      )}
    </AuthLayout>
  );
}
