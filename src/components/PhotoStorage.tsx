import { photoLimits } from '../../shared/limits.ts';
import { useEffect, useState } from 'react';
import type { PhotoInventory } from '../../shared/api.ts';
import { useAuth } from '../context/useAuth.ts';
import { Alert, Box, Button, Paper, Typography } from '../design-system/index.ts';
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
    <Paper sx={{ p: 3, mb: 3, overflowWrap: 'anywhere' }}>
      <Typography variant="h6" component="h2" gutterBottom>
        {review ? 'Community photo review' : 'Photo storage'}
      </Typography>
      {error && (
        <Alert severity="error" action={<Button onClick={reload}>Retry</Button>}>
          {error}
        </Alert>
      )}
      {!inventory && !error && <Typography role="status">Loading photos…</Typography>}
      {usage && inventory && (
        <>
          <Typography>
            {review ? 'Archive storage · ' : ''}
            {mb(usage.bytes)} of {mb(usage.maxBytes)} MB · {usage.photos.toLocaleString()} of{' '}
            {usage.maxPhotos.toLocaleString()} photos
          </Typography>
          {usage.unmeasured > 0 && (
            <Typography variant="body2">
              Includes estimated space for {usage.unmeasured} older photos.
            </Typography>
          )}
          {usage.warning && (
            <Alert severity="warning" sx={{ mt: 1 }}>
              {usage.full
                ? 'Storage limit reached. Delete photos to make room for new uploads.'
                : `You’ve used at least ${photoLimits.warning * 100}% of a photo storage limit.`}
            </Alert>
          )}
          {!review && (
            <Typography variant="body2" color="text.secondary">
              Includes thumbnails and submissions awaiting review. Your avatar is separate.
            </Typography>
          )}
          {inventory.unavailable?.map((photo) => (
            <Box key={photo.id} sx={{ mt: 2 }}>
              <Typography>
                Listing unavailable · Uploaded {new Date(photo.uploadedAt).toLocaleDateString()}
              </Typography>
              <DeletePhoto id={photo.id} preview={null} onDeleted={reload} />
            </Box>
          ))}
          {inventory.photos.length === 0 ? (
            <Typography sx={{ mt: 1 }}>
              {review
                ? 'No photos awaiting review.'
                : inventory.unavailable?.length
                  ? 'No photos on current listings.'
                  : 'No community photos yet.'}
            </Typography>
          ) : (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer' }}>
                {review ? 'Review submissions' : 'Manage photos'} ({inventory.photos.length})
              </summary>
              {inventory.photos.slice(0, visible).map((photo) => (
                <Box
                  key={photo.id}
                  sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 2,
                    py: 2,
                    borderBottom: 1,
                    borderColor: 'divider',
                  }}
                >
                  <a href={photo.imageUrl} target="_blank" rel="noreferrer">
                    <Box
                      component="img"
                      loading="lazy"
                      src={photo.thumbnailUrl || photo.imageUrl}
                      alt={'View full photo of ' + photo.plant.name}
                      sx={{ width: 80, height: 80, objectFit: 'cover', borderRadius: 1 }}
                    />
                  </a>
                  <Box sx={{ flex: '1 1 140px', minWidth: 0 }}>
                    <Typography>{photo.plant.name}</Typography>
                    <Typography variant="body2" color="text.secondary">
                      {photo.pending ? 'Awaiting review' : 'Published'}
                    </Typography>
                    {photo.caption && <Typography>{photo.caption}</Typography>}
                  </Box>
                  {review && (
                    <Button disabled={busy} onClick={() => approve(photo.id)}>
                      Approve
                    </Button>
                  )}
                  <DeletePhoto id={photo.id} preview={photo.imageUrl} onDeleted={reload} />
                </Box>
              ))}
              {visible < inventory.photos.length && (
                <Button onClick={() => setVisible((count) => count + 10)}>Show more</Button>
              )}
            </details>
          )}
        </>
      )}
    </Paper>
  );
}
