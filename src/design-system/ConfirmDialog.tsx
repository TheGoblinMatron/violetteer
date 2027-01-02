import { useId, useState, type ReactNode } from 'react';
import { Alert, Button } from './actions.tsx';
import { Dialog, DialogTitle, DialogContent, DialogActions } from './overlays.tsx';

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  errorMessage: string;
  onClose: () => void;
  onConfirm: () => Promise<boolean>;
}

export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  destructive,
  errorMessage,
  onClose,
  onConfirm,
}: ConfirmDialogProps) {
  const descriptionId = useId();
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');
  const pending = status === 'pending';

  const handleConfirm = async () => {
    if (pending) return;
    setStatus('pending');
    const succeeded = await onConfirm().catch(() => false);
    if (succeeded) onClose();
    else setStatus('failed');
  };

  return (
    <Dialog
      open
      role="alertdialog"
      aria-describedby={descriptionId}
      maxWidth="xs"
      onClose={pending ? undefined : onClose}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent className="wrap-text">
        <div id={descriptionId}>{children}</div>
        {status === 'failed' && (
          <Alert severity="error" className="mt-16">
            {errorMessage}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button className="neutral-action" autoFocus disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="primary"
          color={destructive ? 'error' : 'primary'}
          loading={pending}
          onClick={handleConfirm}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
