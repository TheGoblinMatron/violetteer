import { Button } from '../design-system/index.ts';
import { useEffect } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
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

  if (!failed && !isAuthenticated) return <Navigate replace to={login} />;

  return (
    <AuthLayout artwork="verified">
      {failed ? (
        <section role="alert">
          <h1>Verification failed.</h1>
          <p>
            This link may have expired or already been used. Try the latest verification email from
            Violetteer.
          </p>
          <Link replace to={emailDestination(params, 'register')} state={{ checkEmail: true }}>
            Request another verification email
          </Link>
          <Button component={Link} variant="contained" size="large" replace to={login}>
            Sign in
          </Button>
          <div className="auth-switch">
            <Link className="neutral-action" replace to="/">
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
