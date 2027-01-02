import RetryNotice from './RetryNotice.tsx';
import { useEffect, useRef, useState } from 'react';
import type { Blocker } from 'react-router-dom';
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

interface Props {
  dirty: boolean;
  saving: boolean;
  disabled?: boolean;
  error?: string;
  retrySeconds?: number;
  onCancel: () => void;
  blocker: Blocker;
  saveLabel?: string;
}

export default function StickyFormActions({
  dirty,
  saving,
  disabled,
  error,
  retrySeconds,
  onCancel,
  blocker,
  saveLabel = 'Save Changes',
}: Props) {
  // Once a save is in flight, leaving cannot undo it. Keep the form open
  // until its own success or error handling has finished.
  useEffect(() => {
    if (saving && blocker.state === 'blocked') blocker.reset();
  }, [saving, blocker]);

  const footer = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [floating, setFloating] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setFloating(!entry.isIntersecting));
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, []);

  // Browsers can tab to an input underneath a sticky element without scrolling.
  useEffect(() => {
    const bar = footer.current!;
    const form = bar.closest('form');
    function revealField({ target }: FocusEvent) {
      if (!(target instanceof HTMLElement) || bar.contains(target)) return;
      const overlap = target.getBoundingClientRect().bottom + 12 - bar.getBoundingClientRect().top;
      if (overlap > 0) window.scrollBy(0, overlap);
    }
    form?.addEventListener('focusin', revealField);
    return () => form?.removeEventListener('focusin', revealField);
  }, []);

  return (
    <>
      <Box
        ref={footer}
        sx={{
          position: 'sticky',
          bottom: 0,
          zIndex: 2,
          mt: 3,
          bgcolor: 'background.paper',
          borderTop: 1,
          borderColor: 'divider',
          borderBottomLeftRadius: floating ? 0 : 'inherit',
          borderBottomRightRadius: floating ? 0 : 'inherit',
          boxShadow: floating ? '0 -4px 12px rgba(0,0,0,0.08)' : 'none',
          px: { xs: 2, sm: 3 },
          pt: 1.5,
          pb: 'max(12px, env(safe-area-inset-bottom))',
        }}
      >
        {retrySeconds ? (
          <RetryNotice seconds={retrySeconds}>Too many changes.</RetryNotice>
        ) : (
          error && (
            <Alert severity="error" sx={{ mb: 1, maxHeight: '25dvh', overflow: 'auto' }}>
              {error}
            </Alert>
          )
        )}
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography role="status" variant="body2" color="text.secondary">
            {dirty && !saving ? 'Unsaved changes' : ''}
          </Typography>
          <Box sx={{ display: 'flex', ml: 'auto', gap: 1 }}>
            <Button className="neutral-action" type="button" onClick={onCancel} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={!dirty || saving || disabled} variant="contained">
              {saving ? 'Saving…' : saveLabel}
            </Button>
          </Box>
        </Box>
      </Box>
      <div ref={end} />
      {!saving && blocker.state === 'blocked' && (
        <Dialog open onClose={blocker.reset} maxWidth="xs">
          <DialogTitle>Discard unsaved changes?</DialogTitle>
          <DialogContent>Your edits will be lost if you leave this page.</DialogContent>
          <DialogActions>
            <Button className="neutral-action" autoFocus onClick={blocker.reset}>
              Keep editing
            </Button>
            <Button variant="contained" color="error" onClick={blocker.proceed}>
              Discard changes
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
