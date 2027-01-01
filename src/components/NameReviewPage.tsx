import { Button } from '../design-system/index.ts';
import type { ReviewItem, ReviewResult } from '../../shared/api.ts';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/useAuth.ts';
import NameReviewQueue from './NameReviewQueue.tsx';
import './NameReview.css';

type CatalogFetch = ReturnType<typeof useAuth>['catalogFetch'];
type ReviewProps = Pick<React.ComponentProps<typeof NameReviewQueue>, 'onReviewed'>;

const endpoint = '/api/admin/name-reviews';

async function request<T>(catalogFetch: CatalogFetch, path: string, options: RequestInit): Promise<T> {
  const response = await catalogFetch(endpoint + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not process the review.');
  return data;
}

async function approve(catalogFetch: CatalogFetch, item: ReviewItem, value: string) {
  return request<ReviewResult>(catalogFetch, `/${item.plantId}/${item.kind}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value, revision: item.revision, source: item.source }),
  });
}

function Reviews({ onReviewed }: ReviewProps) {
  const { catalogFetch } = useAuth();
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    request<ReviewItem[]>(catalogFetch, '', { signal: controller.signal })
      .then(setItems)
      .catch((err) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err));
      });
    return () => controller.abort();
  }, [catalogFetch, version]);

  function reload() {
    setItems(null);
    setError('');
    setVersion((v) => v + 1);
  }

  if (error)
    return (
      <p role="alert">
        {error} <Button onClick={reload}>Retry</Button>
      </p>
    );
  if (!items) return <p role="status">Loading proposals…</p>;
  return (
    <NameReviewQueue
      initialItems={items}
      onReviewed={onReviewed}
      approve={(item, value) => approve(catalogFetch, item, value)}
      reload={reload}
    />
  );
}

export default function NameReviewPage({ onReviewed }: ReviewProps) {
  const { isAdmin, isAuthenticated, loading } = useAuth();
  if (loading) return null;
  return (
    <main className="name-review">
      {isAdmin && <Link to="/admin">← Admin dashboard</Link>}
      <h1>Review grower names</h1>
      {isAdmin ? (
        <>
          <p>
            Approvals update grower names in search, plant details and labels. The AVSA listing stays
            unchanged.
          </p>
          <Reviews onReviewed={onReviewed} />
        </>
      ) : (
        <p>
          {isAuthenticated
            ? 'An administrator account is required.'
            : 'Sign in with an administrator account to review names.'}
        </p>
      )}
    </main>
  );
}
