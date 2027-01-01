import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from './AuthLayout.tsx';

export default function EmailVerifiedPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Better Auth verifies the token before redirecting here with any error.
  const failed = params.has('error');

  useEffect(() => {
    if (failed) return;
    const timer = setTimeout(() => navigate('/', { replace: true }), 3000);
    return () => clearTimeout(timer);
  }, [failed, navigate]);

  return (
    <AuthLayout artwork="verified">
      {failed ? (
        <section role="alert">
          <h1>
            Verification <em>failed.</em>
          </h1>
          <p>
            This link may have expired or already been used. Try the latest verification email from
            Violetteer.
          </p>
          <Link className="auth-primary" replace to="/login">
            Sign in
          </Link>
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
          <Link className="auth-primary" replace to="/">
            Go to Violetteer now
          </Link>
        </section>
      )}
    </AuthLayout>
  );
}
