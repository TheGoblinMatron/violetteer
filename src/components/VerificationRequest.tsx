import { minutesLabel, rateLimits } from '../../shared/limits.ts';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Alert, Button } from '../design-system/index.ts';
import { FieldInput } from '../design-system/controls.ts';
import { sendVerificationEmail } from '../lib/auth-client.ts';
import { authLink, emailCallback } from '../lib/auth-navigation.ts';

export default function VerificationRequest({ email }: { email?: string }) {
  const location = useLocation();
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown(false), rateLimits.verificationCooldownMs);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function resend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || cooldown) return;
    const address = String(new FormData(event.currentTarget).get('email')).trim().toLowerCase();
    setPending(true);
    setSent(false);
    setError('');
    try {
      const result = await sendVerificationEmail({
        email: address,
        callbackURL: emailCallback('email-verified', window.location),
      });
      if (result.error?.status === 429) {
        setError('Too many requests. Wait a few minutes before trying again.');
      } else if (result.error) {
        setError('We couldn’t request another email. Please try again.');
      } else {
        setSent(true);
        setCooldown(true);
      }
    } catch {
      setError('Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={resend} aria-busy={pending}>
      <h1>{email ? 'Check your email' : 'Request a new link'}</h1>
      <p>Follow the link in your verification email to activate your account. It expires in one hour.</p>
      <div>
        <label htmlFor="verification-email">Sign-up email</label>
        <FieldInput
          id="verification-email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={email}
          autoFocus
          required
          disabled={pending}
          onChange={() => {
            setSent(false);
            setError('');
          }}
        />
      </div>
      {error && <Alert severity="error">{error}</Alert>}
      {sent && (
        <Alert severity="success" role="status">
          If this address still needs verification, look for a new link in your inbox.
        </Alert>
      )}
      <Button size="large" variant="contained" type="submit" disabled={pending || cooldown}>
        {pending ? 'Requesting email…' : 'Resend verification email'}
      </Button>
      <p>
        Check your spam folder too.
        {cooldown && ` You can request another email in ${minutesLabel(rateLimits.verificationCooldownMs)}.`}
      </p>
      <Link className="neutral-action" replace to={authLink('login', location)}>
        Back to sign in
      </Link>
    </form>
  );
}
