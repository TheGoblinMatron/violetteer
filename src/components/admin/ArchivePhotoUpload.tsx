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
  InlineButton,
  Alert,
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
        <p role="status" className="detail mb-8">
          Archive photo saved.{' '}
          {saved.preview &&
            (fullCatalog
              ? 'The gallery could not load the saved photo. Showing your local preview.'
              : 'This is your local preview. Viewing archive photos in the catalog requires full access.')}
        </p>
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
      <Dialog open={open} onClose={close} maxWidth="md">
        <DialogTitle>Add archive photo</DialogTitle>
        <DialogContent>
          <form id={formId} onSubmit={handleSubmit} className="photo-grid">
            <div style={{ width: '100%', maxWidth: 360, marginInline: 'auto' }}>
              <PhotoPicker
                file={file}
                label="Choose photo"
                autoFocus
                disabled={loading}
                onChange={setFile}
                onError={setError}
              />
              {error && (
                <Alert severity="error" className="mt-8">
                  {error}
                </Alert>
              )}
            </div>
            <div className="photo-fields gap-16">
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

              <InlineButton
                disabled={loading}
                aria-expanded={showExamples}
                onClick={() => setShowExamples((s) => !s)}
                style={{ justifySelf: 'start', marginTop: -8 }}
              >
                {showExamples ? 'Hide' : 'ⓘ More'} examples
              </InlineButton>
              {showExamples && (
                <div
                  className="mb-16"
                  style={{ paddingLeft: 16, borderLeft: '2px solid', borderColor: 'var(--rule)' }}
                >
                  {EXAMPLE_NOTES.map((ex, i) => (
                    <div key={i} className="caption mb-8 muted">
                      {ex}
                    </div>
                  ))}
                </div>
              )}

              <TextField
                label="Caption (optional)"
                fullWidth
                disabled={loading}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
              />
            </div>
          </form>
        </DialogContent>
        <DialogActions style={{ paddingInline: 24, paddingBottom: 16 }}>
          <Button className="neutral-action" type="button" onClick={close} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            disabled={!canSubmit}
            loading={loading}
            style={{ minWidth: 164 }}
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
