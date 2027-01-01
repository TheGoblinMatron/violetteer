import { useState, useRef } from 'react';
import { FileInput } from '../design-system/FileInput.tsx';
import type { Photo } from '../../shared/api.ts';
import { Box, Button, Checkbox, FormControlLabel, Link, Typography, Alert } from '../design-system/index.ts';
import { useAuth } from '../context/useAuth.ts';

export default function CommunityPhotoUpload({
  plantId,
  onUploaded,
  onUploading,
}: {
  plantId: number;
  onUploaded?: () => void;
  onUploading?: (busy: boolean) => void;
}) {
  const { catalogFetch } = useAuth();
  const [failed, setFailed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState('');
  const [affirmedOwnWork, setAffirmedOwnWork] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!affirmedOwnWork || uploading) return;
    setFailed(false);
    onUploading?.(true);
    setUploading(true);

    try {
      const uploadData = new FormData();
      uploadData.append('photo', file);
      uploadData.append('affirmedOwnWork', 'true');

      const response = await catalogFetch(`/api/plants/${plantId}/photos/upload`, {
        method: 'POST',
        body: uploadData,
      });

      if (!response.ok) {
        throw new Error('Upload failed');
      }

      const result: Photo = await response.json();
      setUploadedPhotoUrl(result.thumbnailUrl || result.imageUrl);
      onUploaded?.();
    } catch {
      setFailed(true);
    } finally {
      onUploading?.(false);
      setUploading(false);
      // Reset file input so the same file can be selected again
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return (
    <Box>
      <Typography variant="subtitle2" gutterBottom>
        Violet Photo
      </Typography>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
        <FileInput ref={fileInputRef} onChange={handleImageUpload} accept="image/*" />
        <Button
          variant="outlined"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || !affirmedOwnWork}
        >
          {uploading ? 'Uploading...' : 'Upload Photo'}
        </Button>
        {failed && <Alert severity="error">Could not upload photo. Please try again.</Alert>}
        {uploadedPhotoUrl && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box
              component="img"
              src={uploadedPhotoUrl}
              alt="Preview"
              sx={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 1 }}
            />
            <Typography variant="caption" color="success.main">
              ✓ Photo uploaded
            </Typography>
          </Box>
        )}
      </Box>
      <FormControlLabel
        control={
          <Checkbox checked={affirmedOwnWork} onChange={(e) => setAffirmedOwnWork(e.target.checked)} />
        }
        label="I took this photo myself and I'm granting Violetteer permission to display it on this site."
        sx={{ alignItems: 'flex-start', mt: 1 }}
      />
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', ml: 4 }}>
        Didn't take this photo yourself? We accept historical and permissioned photos through our curators.
        Email <Link href="mailto:hello@violetteer.com">hello@violetteer.com</Link> to contribute.
      </Typography>
    </Box>
  );
}
