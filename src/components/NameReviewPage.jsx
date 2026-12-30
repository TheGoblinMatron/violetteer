import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import NameReviewQueue from './NameReviewQueue';
import './NameReview.css';

const endpoint = 'http://localhost:3001/api/admin/name-reviews';

async function request(catalogFetch, path, options) {
  const response = await catalogFetch(endpoint + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not process the review.');
  return data;
}

async function approve(catalogFetch, item, value) {
  return request(catalogFetch, `/${item.plantId}/${item.kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value, revision: item.revision, source: item.source }),
  });
}

function Reviews({ onReviewed }) {
  const { catalogFetch } = useAuth();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request(catalogFetch, '', { signal: controller.signal })
      .then(setItems)
      .catch(err => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [catalogFetch, version]);

  function reload() {
    setItems(null);
    setError('');
    setVersion(v => v + 1);
  }

  if (error) return <p role="alert">{error} <button onClick={reload}>Retry</button></p>;
  if (!items) return <p role="status">Loading proposals…</p>;
  return <NameReviewQueue initialItems={items} onReviewed={onReviewed} approve={(item, value) => approve(catalogFetch, item, value)} reload={reload} />;
}

export default function NameReviewPage({ onReviewed }) {
  const { isAdmin, isAuthenticated, loading } = useAuth();
  if (loading) return null;
  return (
    <main className="name-review">
      {isAdmin && <Link to="/admin">← Admin dashboard</Link>}
      <h1>Review grower names</h1>
      {isAdmin ? (
        <>
          <p>Approvals update grower names in search, plant details and labels. The AVSA listing stays unchanged.</p>
          <Reviews onReviewed={onReviewed} />
        </>
      ) : <p>{isAuthenticated ? 'An administrator account is required.' : 'Sign in with an administrator account to review names.'}</p>}
    </main>
  );
}
