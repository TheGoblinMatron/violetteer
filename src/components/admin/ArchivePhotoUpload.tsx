import type { Photo } from '../../../shared/api.ts';
import DeletePhoto from '../DeletePhoto.tsx';
import PhotoPicker, { PhotoFrame } from '../PhotoPicker.tsx';
import { useAuth } from '../../context/useAuth.ts';
import { useId, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Box,
  Alert,
  CircularProgress,
  Typography,
  Link,
} from '../../design-system/index.ts';

const EXAMPLE_NOTES = [
  '"From the collection of [Photographer Name] (d. 2017). Used by permission of his daughter Jane Doe, granted 2024-09."',
  '"Submitted with original AVSA registration filing, 1987. Photographer credited; rights presumed assigned to AVSA."',
  '"CC BY 4.0 — sourced from Flickr user [handle], https://flickr.com/photos/handle/123456. Attribution preserved per license."',
  '"Public domain by age — published in The American Magazine of African Violets, vol. 12, 1962."',
];

export default function ArchivePhotoUpload({
  plantId,
  compact,
  removed,
  onDeleted,
  onUploaded,
}: {
  plantId: number;
  compact: boolean;
  removed: ReadonlySet<number>;
  onDeleted: (id: number) => void;
  onUploaded: (photo: Photo) => Promise<boolean>;
}) {
  const { catalogFetch, fullCatalog } = useAuth();
  const [open, setOpen] = useState(false);
  const [lastUpload, setSaved] = useState<{ id: number; preview: File | null } | null>(null);
  const saved = lastUpload && removed.has(lastUpload.id) ? null : lastUpload;
  const formId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [photographerName, setPhotographerName] = useState('');
  const [attributionNote, setAttributionNote] = useState('');
  const [caption, setCaption] = useState('');
  const [showExamples, setShowExamples] = useState(false);
  const [progress, setProgress] = useState<'saving' | 'displaying' | null>(null);
  const loading = progress !== null;
  const [error, setError] = useState('');

  const close = () => {
    if (loading) return;
    setOpen(false);
  };

  const reset = () => {
    setProgress(null);
    setFile(null);
    setPhotographerName('');
    setAttributionNote('');
    setCaption('');
    setShowExamples(false);
    setError('');
  };

  const canSubmit = file && photographerName.trim() && attributionNote.trim() && !loading;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file || !canSubmit) return;
    setError('');
    setProgress('saving');
    try {
      const formData = new FormData();
      formData.append('photo', file);
      formData.append('plantId', String(plantId));
      formData.append('photographerName', photographerName.trim());
      formData.append('attributionNote', attributionNote.trim());
      if (caption.trim()) formData.append('caption', caption.trim());

      const res = await catalogFetch('/api/admin/photos/archive', {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Upload failed');
      }
      const photo: Photo | Pick<Photo, 'id'> = await res.json();
      setProgress('displaying');
      const ready = 'imageUrl' in photo && (await onUploaded(photo));
      setSaved({ id: photo.id, preview: ready ? null : file });
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setProgress(null);
    }
  };

  return (
    <>
      {saved && (
        <Typography variant="body2" role="status" sx={{ mb: 1 }}>
          Archive photo saved.{' '}
          {saved.preview &&
            (fullCatalog
              ? 'The gallery could not load the saved photo. Showing your local preview.'
              : 'This is your local preview. Viewing archive photos in the catalog requires full access.')}
        </Typography>
      )}
      <PhotoFrame
        file={saved?.preview ?? null}
        label="Add archive photo"
        compact={compact}
        opensDialog
        onClick={() => {
          reset();
          setOpen(true);
        }}
      />
      {saved?.preview && (
        <DeletePhoto
          id={saved.id}
          preview={saved.preview}
          onDeleted={(id) => {
            setSaved(null);
            onDeleted(id);
          }}
        />
      )}
      <Dialog open={open} onClose={close} maxWidth="md" fullWidth>
        <DialogTitle>Add archive photo</DialogTitle>
        <DialogContent>
          <Box
            component="form"
            id={formId}
            onSubmit={handleSubmit}
            sx={{
              display: 'grid',
              gap: 3,
              gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1.2fr)' },
              pt: 1,
            }}
          >
            <Box sx={{ width: '100%', maxWidth: 360, mx: 'auto' }}>
              <PhotoPicker
                file={file}
                label="Choose photo"
                autoFocus
                disabled={loading}
                onChange={setFile}
                onError={setError}
              />
              {error && (
                <Alert severity="error" sx={{ mt: 1 }}>
                  {error}
                </Alert>
              )}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 2 }}>
              <TextField
                label="Photographer's name"
                fullWidth
                required
                disabled={loading}
                value={photographerName}
                onChange={(e) => setPhotographerName(e.target.value)}
              />

              <TextField
                label="Attribution note"
                fullWidth
                required
                multiline
                rows={3}
                disabled={loading}
                value={attributionNote}
                onChange={(e) => setAttributionNote(e.target.value)}
                placeholder='e.g., "Used with permission of David Johnson; granted via email 2024-11-15."'
                helperText="License, permission source, or origin"
              />

              <Link
                component="button"
                type="button"
                variant="caption"
                onClick={(e) => {
                  e.preventDefault();
                  if (!loading) setShowExamples((s) => !s);
                }}
                sx={{ justifySelf: 'start', mt: -1 }}
              >
                {showExamples ? 'Hide' : 'ⓘ More'} examples
              </Link>
              {showExamples && (
                <Box sx={{ mb: 2, pl: 2, borderLeft: '2px solid', borderColor: 'divider' }}>
                  {EXAMPLE_NOTES.map((ex, i) => (
                    <Typography
                      key={i}
                      variant="caption"
                      component="div"
                      sx={{ mb: 1, color: 'text.secondary' }}
                    >
                      {ex}
                    </Typography>
                  ))}
                </Box>
              )}

              <TextField
                label="Caption (optional)"
                fullWidth
                disabled={loading}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
            </Box>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button className="neutral-action" type="button" onClick={close} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="contained"
            sx={{ minWidth: 164 }}
            disabled={!canSubmit}
            startIcon={loading && <CircularProgress size={16} color="inherit" aria-hidden="true" />}
          >
            <span aria-live="polite">
              {progress === 'saving'
                ? 'Saving photo…'
                : progress === 'displaying'
                  ? 'Loading photo…'
                  : 'Save photo'}
            </span>
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
