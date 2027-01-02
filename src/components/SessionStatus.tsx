import { useEffect, useState, useRef } from 'react';
import { Alert, Box, Button, EmptyState, Typography } from '../design-system/index.ts';
import { useAuth } from '../context/useAuth.ts';
import { useNotification } from '../design-system/useNotification.tsx';

function RetrySession() {
  const { connection, retrying, refreshSession, offline } = useAuth();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!connection || !offline.online) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [connection, offline.online]);
  const seconds = connection && Math.ceil((connection.retryAt - now) / 1000);
  const limited = connection && connection.blockedUntil > now;
  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center' }}>
      <Typography variant="body2">
        {!offline.online
          ? 'Waiting for a connection.'
          : retrying
            ? 'Reconnecting…'
            : seconds && seconds > 0
              ? `Retrying in ${seconds}s`
              : ''}
      </Typography>
      <Button
        disabled={retrying || Boolean(limited)}
        onClick={() => refreshSession()}
        variant="outlined"
        size="small"
      >
        Retry now
      </Button>
    </Box>
  );
}

export function SessionUnavailable({ forbidden }: { forbidden: boolean }) {
  return (
    <Box component="main" sx={{ minHeight: '90dvh', display: 'grid', placeItems: 'center', px: 3 }}>
      <EmptyState
        illustration="/violet.svg"
        title={forbidden ? 'Access denied' : 'We can’t reach Violetteer'}
        description={
          forbidden
            ? 'Your account doesn’t have access to this site.'
            : 'We’ll check your connection again automatically. You can leave this page open.'
        }
        action={<RetrySession />}
      />
    </Box>
  );
}

export function SessionWarning() {
  const { connection, offline } = useAuth();
  const notify = useNotification();
  const warned = useRef(false);
  const show = !!connection && (connection.count > 1 || connection.blockedUntil > 0 || !offline.online);
  useEffect(() => {
    if (show) warned.current = true;
    else if (!connection && warned.current) {
      warned.current = false;
      notify('Connection restored.');
    }
  }, [connection, show, notify]);
  if (!show) return null;
  return (
    <Alert
      severity="warning"
      role="status"
      sx={{
        borderRadius: 0,
        justifyContent: 'center',
        '& .MuiAlert-message': { display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' },
      }}
    >
      Connection interrupted. Changes are paused.
      <RetrySession />
    </Alert>
  );
}
