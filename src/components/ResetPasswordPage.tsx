import { Button, Alert } from '../design-system/index.ts';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { emailDestination } from '../lib/auth-navigation.ts';
import { resetPassword } from '../lib/auth-client.ts';
import { AuthLayout, PasswordField } from './AuthLayout.tsx';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token');
  const retry = (
    <Link replace to={emailDestination(params, 'forgot-password')}>
      Request a new link
    </Link>
  );
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get('password'));
    if (password !== fields.get('confirm')) {
      setError('Passwords do not match.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await resetPassword({ newPassword: password, token });
      if (result.error) {
        setError(result.error.message || 'This link may have expired.');
        return;
      }
      navigate(emailDestination(params), { replace: true, state: { passwordReset: true } });
    } catch {
      setError('Could not reset your password. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout artwork="reset">
      {!token ? (
        <section role="alert">
          <h1>
            Reset link <em>unavailable.</em>
          </h1>
          <p>
            This link is incomplete or has expired. Use the latest link in your email or request another one.
          </p>
          {retry}
        </section>
      ) : (
        <form onSubmit={handleSubmit} aria-busy={loading}>
          <h1>
            Choose a new <em>password.</em>
          </h1>
          <p>Use a password you don’t use anywhere else.</p>
          {error && <Alert severity="error">{error}</Alert>}
          <PasswordField label="New password" autoFocus newPassword disabled={loading} />
          <PasswordField name="confirm" label="Confirm new password" newPassword disabled={loading} />
          <Button size="large" variant="contained" type="submit" disabled={loading}>
            {loading ? 'Resetting…' : 'Reset password'}
          </Button>
          <div className="auth-switch">{retry}</div>
        </form>
      )}
    </AuthLayout>
  );
}
