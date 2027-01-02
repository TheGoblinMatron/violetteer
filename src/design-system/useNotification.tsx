import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert } from './actions.tsx';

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

  useEffect(() => {
    if (!notice || notice.severity === 'error') return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!notice) return { notify, bar: null };
  if (notice.page !== page) {
    setNotice(null);
    return { notify, bar: null };
  }
  const error = notice.severity === 'error';
  const dismiss = () => setNotice(null);
  const bar = (
    <div className="notice" key={notice.id}>
      <Alert
        severity={notice.severity}
        role={error ? 'alert' : 'status'}
        onClose={dismiss}
        closeText="Dismiss notification"
      >
        {notice.message}
      </Alert>
    </div>
  );
  return { notify, bar };
}
