import { useState } from 'react';
import { useAuth } from '../context/useAuth.ts';
import { Box, Button, ConfirmDialog, Typography } from '../design-system/index.ts';
import { Delete } from '../design-system/icons.ts';

export default function DeletePhoto({
  id,
  preview,
  onDeleted,
}: {
  id: number;
  preview: string | File | null;
  onDeleted: (id: number) => void;
}) {
  const { catalogFetch, readOnly } = useAuth();
  const [open, setOpen] = useState(false);
  const [denied, setDenied] = useState(false);
  if (readOnly) return null;

  async function remove() {
    const response = await catalogFetch(`/api/photos/${id}`, { method: 'DELETE' });
    setDenied(response.status === 403);
    if (!response.ok && response.status !== 404) return false;
    onDeleted(id);
    return true;
  }

  return (
    <>
      <Button
        size="small"
        color="error"
        startIcon={<Delete />}
        onClick={() => {
          setDenied(false);
          setOpen(true);
        }}
        aria-haspopup="dialog"
      >
        Delete photo
      </Button>
      {open && (
        <ConfirmDialog
          title="Delete this photo?"
          confirmLabel="Delete photo"
          destructive
          onClose={() => setOpen(false)}
          onConfirm={remove}
          errorMessage={
            denied
              ? 'You don’t have permission to delete this photo.'
              : 'Could not delete this photo. Please try again.'
          }
        >
          {preview !== null && (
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
          )}
          <Typography>
            This removes the photo from the catalog for everyone and permanently deletes its stored image and
            thumbnail unless another photo uses them. The plant and its other photos will stay.
          </Typography>
        </ConfirmDialog>
      )}
    </>
  );
}
