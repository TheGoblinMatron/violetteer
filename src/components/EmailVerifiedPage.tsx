import { Button } from '../design-system/index.ts';
import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/useAuth.ts';
import { afterAuth, emailDestination } from '../lib/auth-navigation.ts';
import { AuthLayout } from './AuthLayout.tsx';

export default function EmailVerifiedPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Better Auth verifies the token before redirecting here with any error.
  const { isAuthenticated } = useAuth();
  const failed = params.has('error');
  const login = emailDestination(params);
  const destination = afterAuth(new URL(login, window.location.origin));

  useEffect(() => {
    if (failed || !isAuthenticated) return;
    const timer = setTimeout(() => navigate(destination, { replace: true }), 3000);
    return () => clearTimeout(timer);
  }, [failed, isAuthenticated, destination, navigate]);

  return (
    <AuthLayout artwork="verified">
      {failed || !isAuthenticated ? (
        <section role="alert">
          <h1>{failed ? 'Verification failed.' : 'Sign in to continue.'}</h1>
          {failed && (
            <p>
              This link may have expired or already been used. Try the latest verification email from
              Violetteer.
            </p>
          )}
          {failed && (
            <Link replace to={emailDestination(params, 'register')} state={{ checkEmail: true }}>
              Request another verification email
            </Link>
          )}
          <Button component={Link} variant="contained" size="large" replace to={login}>
            Sign in
          </Button>
          <div className="auth-switch">
            <Link replace to="/">
              Back to Violetteer
            </Link>
          </div>
        </section>
      ) : (
        <section role="status">
          <h1>
            Email <em>verified.</em>
          </h1>
          <p>You’re signed in. We’ll take you to Violetteer in a few seconds.</p>
          <Button component={Link} variant="contained" size="large" replace to={destination}>
            Go to Violetteer now
          </Button>
        </section>
      )}
    </AuthLayout>
  );
}
