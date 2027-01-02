import { photoLimits } from '../../shared/limits.ts';
import { useEffect, useState } from 'react';
import type { PhotoInventory } from '../../shared/api.ts';
import { useAuth } from '../context/useAuth.ts';
import { Alert, Button } from '../design-system/index.ts';
import DeletePhoto from './DeletePhoto.tsx';

function mb(bytes: number) {
  return (bytes / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export default function PhotoStorage({ review = false }: { review?: boolean }) {
  const { catalogFetch } = useAuth();
  const [inventory, setInventory] = useState<PhotoInventory>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(10);
  const reload = () => {
    setError('');
    setRevision((value) => value + 1);
  };
  useEffect(() => {
    let active = true;
    catalogFetch(review ? '/api/admin/photos/pending' : '/api/users/me/photos', {}, true)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result: PhotoInventory = await response.json();
        if (active) setInventory(result);
      })
      .catch(() => {
        if (active) setError('Could not load photos.');
      });
    return () => {
      active = false;
    };
  }, [review, catalogFetch, revision]);

  async function approve(id: number) {
    setBusy(true);
    try {
      const response = await catalogFetch('/api/admin/photos/' + id + '/approve', { method: 'POST' });
      if (!response.ok) throw new Error();
      reload();
    } catch {
      setError('Could not approve this photo. Refresh to check its status.');
    } finally {
      setBusy(false);
    }
  }

  const usage = inventory?.usage;
  return (
    <div className="panel mb-24 wrap-text">
      <h2 className="panel-title gutter">{review ? 'Community photo review' : 'Photo storage'}</h2>
      {error && (
        <Alert severity="error" action={<Button onClick={reload}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {!inventory && !error && (
        <p role="status" className="body-copy">
          Loading photos…
        </p>
      )}
      {usage && inventory && (
        <>
          <p className="body-copy">
            {review ? 'Archive storage · ' : ''}
            {mb(usage.bytes)} of {mb(usage.maxBytes)} MB · {usage.photos.toLocaleString()} of{' '}
            {usage.maxPhotos.toLocaleString()} photos
          </p>
          {usage.unmeasured > 0 && (
            <p className="detail">Includes estimated space for {usage.unmeasured} older photos.</p>
          )}
          {usage.warning && (
            <Alert severity="warning" className="mt-8">
              {usage.full
                ? 'Storage limit reached. Delete photos to make room for new uploads.'
                : `You’ve used at least ${photoLimits.warning * 100}% of a photo storage limit.`}
            </Alert>
          )}
          {!review && (
            <p className="detail muted">
              Includes thumbnails and submissions awaiting review. Your avatar is separate.
            </p>
          )}
          {inventory.unavailable?.map((photo) => (
            <div key={photo.id} className="mt-16">
              <p className="body-copy">
                Listing unavailable · Uploaded {new Date(photo.uploadedAt).toLocaleDateString()}
              </p>
              <DeletePhoto id={photo.id} preview={null} onDeleted={reload} />
            </div>
          ))}
          {inventory.photos.length === 0 ? (
            <p className="body-copy mt-8">
              {review
                ? 'No photos awaiting review.'
                : inventory.unavailable?.length
                  ? 'No photos on current listings.'
                  : 'No community photos yet.'}
            </p>
          ) : (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer' }}>
                {review ? 'Review submissions' : 'Manage photos'} ({inventory.photos.length})
              </summary>
              {inventory.photos.slice(0, visible).map((photo) => (
                <div
                  key={photo.id}
                  className="row wrap center-items gap-16 py-16"
                  style={{ borderBottom: '1px solid', borderColor: 'var(--rule)' }}
                >
                  <a href={photo.imageUrl} target="_blank" rel="noreferrer">
                    <img
                      loading="lazy"
                      src={photo.thumbnailUrl || photo.imageUrl}
                      alt={'View full photo of ' + photo.plant.name}
                      style={{ width: 80, height: 80, objectFit: 'cover', borderRadius: 'var(--radius)' }}
                    />
                  </a>
                  <div style={{ flex: '1 1 140px', minWidth: 0 }}>
                    <p className="body-copy">{photo.plant.name}</p>
                    <p className="detail muted">{photo.pending ? 'Awaiting review' : 'Published'}</p>
                    {photo.caption && <p className="body-copy">{photo.caption}</p>}
                  </div>
                  {review && (
                    <Button disabled={busy} onClick={() => approve(photo.id)}>
                      Approve
                    </Button>
                  )}
                  <DeletePhoto id={photo.id} preview={photo.imageUrl} onDeleted={reload} />
                </div>
              ))}
              {visible < inventory.photos.length && (
                <Button onClick={() => setVisible((count) => count + 10)}>Show more</Button>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}
