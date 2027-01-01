import { useState } from 'react';
import { useAuth } from '../context/useAuth.ts';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '../design-system/index.ts';
import { Delete } from '../design-system/icons.ts';

export default function DeletePhoto({
  id,
  preview,
  onDeleted,
}: {
  id: number;
  preview: string | File;
  onDeleted: (id: number) => void;
}) {
  const { catalogFetch, readOnly } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (readOnly) return null;

  function confirm() {
    setError('');
    setOpen(true);
  }
  function cancel() {
    if (!busy) setOpen(false);
  }
  async function remove() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await catalogFetch(`/api/photos/${id}`, { method: 'DELETE' });
      if (!response.ok && response.status !== 404) {
        setError(
          response.status === 403
            ? 'You don’t have permission to delete this photo.'
            : 'Could not delete this photo. Please try again.',
        );
        return;
      }
      setOpen(false);
      onDeleted(id);
    } catch {
      setError('Could not delete this photo. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="small" color="error" startIcon={<Delete />} onClick={confirm} aria-haspopup="dialog">
        Delete photo
      </Button>
      <Dialog open={open} onClose={cancel} maxWidth="xs" fullWidth>
        <DialogTitle>Delete this photo?</DialogTitle>
        <DialogContent>
          <Box
            component="img"
            alt="Photo to delete"
            src={typeof preview === 'string' ? preview : undefined}
            ref={(image: HTMLImageElement | null) => {
              if (!image || typeof preview === 'string') return;
              const url = URL.createObjectURL(preview);
              image.src = url;
              return () => URL.revokeObjectURL(url);
            }}
            sx={{ width: '100%', maxHeight: 240, objectFit: 'contain', borderRadius: 1, mb: 1 }}
          />
          <Typography>
            This removes the photo from the catalog for everyone and permanently deletes its stored image and
            thumbnail unless another photo uses them. The plant and its other photos will stay.
          </Typography>
          {error && (
            <Alert severity="error" sx={{ mt: 1 }}>
              {error}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button autoFocus disabled={busy} onClick={cancel}>
            Cancel
          </Button>
          <Button color="error" variant="contained" disabled={busy} onClick={remove}>
            {busy ? 'Deleting…' : 'Delete photo'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
