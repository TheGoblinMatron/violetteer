import { useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, Typography, Alert } from '../design-system/index.ts';
import { useAuth } from '../context/useAuth.ts';
import PhotoPicker from './PhotoPicker.tsx';
import type { Photo } from '../../shared/api.ts';

export default function CommunityPhotoUpload({
  plantId,
  compact,
  removed,
  onUploaded,
  onUploading,
}: {
  plantId: number;
  compact?: boolean;
  removed?: ReadonlySet<number>;
  onUploaded?: (photo: Photo) => void;
  onUploading?: (busy: boolean) => void;
}) {
  const { catalogFetch } = useAuth();
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [lastUpload, setSaved] = useState<Photo | null>(null);
  const saved = lastUpload && removed?.has(lastUpload.id) ? null : lastUpload;
  const [file, setFile] = useState<File | null>(null);
  const [affirmed, setAffirmed] = useState(false);

  function select(next: File | null) {
    setFile(next);
    setError('');
    setAffirmed(false);
    setSaved(null);
  }

  async function upload() {
    if (!file || !affirmed || uploading) return;
    setError('');
    onUploading?.(true);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('photo', file);
      body.append('affirmedOwnWork', 'true');
      const response = await catalogFetch(`/api/plants/${plantId}/photos/upload`, { method: 'POST', body });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(result?.error || 'Could not upload the photo. Check your connection and try again.');
        return;
      }
      const photo: Photo = await response.json();
      select(null);
      setSaved(photo);
      onUploaded?.(photo);
    } catch {
      setError('Could not upload the photo. Check your connection and try again.');
    } finally {
      onUploading?.(false);
      setUploading(false);
    }
  }

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1.5 }}>
      {saved && (
        <>
          {!onUploaded && (
            <Box
              component="img"
              src={saved.imageUrl}
              alt="Community photo"
              sx={{ width: '100%', maxWidth: 480 }}
            />
          )}
          <Typography variant="caption" role="status">
            Community photo saved.
          </Typography>
        </>
      )}
      <PhotoPicker
        file={file}
        label="Add community photo"
        compact={compact || !!saved}
        disabled={uploading}
        onChange={select}
        onError={setError}
      />
      {error && <Alert severity="error">{error}</Alert>}
      {file && (
        <>
          <FormControlLabel
            control={
              <Checkbox
                disabled={uploading}
                checked={affirmed}
                onChange={(e) => setAffirmed(e.target.checked)}
              />
            }
            label="I took this photo and give Violetteer permission to display it on this site."
          />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button type="button" variant="contained" disabled={!affirmed || uploading} onClick={upload}>
              {uploading ? 'Saving…' : 'Share photo'}
            </Button>
            <Button
              className="neutral-action"
              type="button"
              disabled={uploading}
              onClick={() => select(null)}
            >
              Cancel
            </Button>
          </Box>
        </>
      )}
    </Box>
  );
}
