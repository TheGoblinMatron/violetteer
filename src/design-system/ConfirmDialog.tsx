import { useId, useState, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';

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
      fullWidth
      onClose={pending ? undefined : onClose}
    >
      <DialogTitle>{title}</DialogTitle>
      <DialogContent sx={{ overflowWrap: 'anywhere' }}>
        <div id={descriptionId}>{children}</div>
        {status === 'failed' && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {errorMessage}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Button className="neutral-action" autoFocus disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="contained"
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
