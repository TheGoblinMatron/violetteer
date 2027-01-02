import { createContext, useCallback, useContext, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';

type Severity = 'success' | 'error';
type Notify = (message: string | null, severity?: Severity) => void;

export const NotificationContext = createContext<Notify | null>(null);

export function useNotification() {
  const notify = useContext(NotificationContext);
  if (!notify) throw new Error('Notifications require a Layout');
  return notify;
}

// Layout owns one bar per session. A new action replaces the previous result,
// including repeated copies of the same text, and starts a fresh timer.
export function useNotificationBar(page: string) {
  const sequence = useRef(0);
  const [notice, setNotice] = useState<{
    id: number;
    page: string;
    message: string;
    severity: Severity;
  } | null>(null);
  const notify = useCallback<Notify>(
    (message, severity = 'success') => {
      setNotice(message ? { id: ++sequence.current, page, message, severity } : null);
    },
    [page],
  );

  if (!notice) return { notify, bar: null };
  if (notice.page !== page) {
    setNotice(null);
    return { notify, bar: null };
  }
  const error = notice.severity === 'error';
  const dismiss = () => setNotice(null);
  const bar = (
    <Snackbar
      key={notice.id}
      open
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      style={{
        position: 'absolute',
        top: 'calc(100% + 12px)',
        left: 16,
        right: 16,
        transform: 'none',
        pointerEvents: 'none',
      }}
      autoHideDuration={error ? null : 5000}
      onClose={(_, reason) => {
        if (reason !== 'clickaway') dismiss();
      }}
    >
      <Alert
        severity={notice.severity}
        role={error ? 'alert' : 'status'}
        onClose={dismiss}
        closeText="Dismiss notification"
        sx={{
          pointerEvents: 'auto',
          boxSizing: 'border-box',
          maxWidth: 'min(32rem, 100%)',
          overflowWrap: 'anywhere',
          alignItems: 'center',
          borderRadius: 3,
          boxShadow: 3,
          bgcolor: error ? 'var(--error-surface)' : 'var(--success-surface)',
          color: error ? 'error.main' : 'success.main',
          fontWeight: 600,
          '& .MuiAlert-icon': { color: 'inherit', opacity: 1 },
        }}
      >
        {notice.message}
      </Alert>
    </Snackbar>
  );
  return { notify, bar };
}
