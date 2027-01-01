import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  Divider,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Paper,
  Popover,
  Radio,
  RadioGroup,
  Stack,
  Switch,
  Tooltip,
  Typography,
} from '../design-system/index.ts';
import {
  CloudDoneOutlined,
  CloudOffOutlined,
  CloudSyncOutlined,
  CloudOutlined,
  WarningAmber,
} from '../design-system/icons.ts';
import { headerPanel } from '../theme.ts';
import { useAuth } from '../context/useAuth.ts';
import { configure, getStatus, selectDownloadMode, sync } from '../offline/sync.ts';

function OfflineControls() {
  const { user, offline, fullCatalog } = useAuth();
  if (!user) return null;
  const enabled = Boolean(offline.preference);
  return (
    <Stack spacing={0.75}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="h6">Offline access</Typography>
        <Switch
          checked={enabled}
          slotProps={{ input: { 'aria-label': 'Offline access' } }}
          onChange={(e) => configure(user.id, e.target.checked ? 'data' : null)}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {enabled
          ? 'Turning off offline access removes downloads from this device.'
          : 'Save the catalog and your lists on this device for use without a connection.'}
      </Typography>
      {!enabled && (
        <Typography variant="caption" color="text.secondary">
          Use a trusted device. Signing out clears your lists and notes but keeps catalog downloads.
        </Typography>
      )}
      {!enabled && ['error', 'storage'].includes(offline.phase) && (
        <Typography role="alert">
          Check browser storage permissions and available space, then try again.
        </Typography>
      )}
      {enabled && fullCatalog && (
        <RadioGroup
          aria-label="Download options"
          value={offline.pendingMode ?? (offline.preference?.photos ? 'photos' : 'data')}
          onChange={(e) => selectDownloadMode(user.id, e.target.value === 'photos' ? 'photos' : 'data')}
        >
          <FormControlLabel value="data" control={<Radio />} label="Data only" />
          <FormControlLabel value="photos" control={<Radio />} label="Data and listing photos" />
        </RadioGroup>
      )}
    </Stack>
  );
}

export function OfflineSettings() {
  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <OfflineControls />
    </Paper>
  );
}

const labels = {
  records: 'Syncing records',
  photos: 'Saving listing photos',
  paused: 'Sync paused',
  ready: 'Available offline',
  storage: 'Offline storage full',
  error: 'Sync failed',
  incomplete: 'Photo download incomplete',
  idle: 'Offline access off',
};

function photoSummary({ preference, count, total, missing, phase }: ReturnType<typeof getStatus>) {
  if (!preference?.photos) return 'Off';
  const saved = total
    ? `${count} of ${total}`
    : phase === 'photos' || phase === 'records'
      ? 'Preparing…'
      : 'None saved';
  return missing ? `${saved} · ${missing} missing` : saved;
}

// Keep the last settled summary for quick refreshes. Sample longer downloads
// so the counter doesn't repaint for every thumbnail added to the cache.
function useSyncSummary(offline: ReturnType<typeof getStatus>) {
  const busy = offline.phase === 'records' || offline.phase === 'photos';
  const [summary, setSummary] = useState(offline);
  if (!busy && summary !== offline) setSummary(offline);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setSummary(getStatus()), 250);
    return () => clearInterval(timer);
  }, [busy]);
  if (!busy || !offline.meta || summary.meta?.account !== offline.meta.account) return offline;
  return ['ready', 'records', 'photos'].includes(summary.phase) ? summary : offline;
}

export function SyncIndicator() {
  const { offline, fullCatalog } = useAuth();
  const { phase, online, preference } = offline;
  const summary = useSyncSummary(offline);
  const { count, total, meta } = summary;
  const showingProgress = summary.phase === 'records' || summary.phase === 'photos';
  const status = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const busy = phase === 'records' || phase === 'photos';
  const canSync = online && !busy && !offline.pendingMode;
  const failed = ['storage', 'error', 'incomplete'].includes(phase);
  const Icon = failed
    ? WarningAmber
    : !online
      ? CloudOffOutlined
      : busy
        ? CloudSyncOutlined
        : phase === 'ready'
          ? CloudDoneOutlined
          : CloudOutlined;
  const title = (online ? '' : 'Offline · ') + labels[phase];
  return (
    <>
      <Tooltip title={title}>
        <IconButton
          aria-label={title}
          aria-expanded={Boolean(anchor)}
          aria-haspopup="dialog"
          onClick={(e) => setAnchor(e.currentTarget)}
          color={failed ? 'warning' : preference ? 'primary' : 'default'}
        >
          <Icon />
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor?.closest('nav') ?? anchor}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Offline settings',
            'aria-modal': true,
            sx: headerPanel.paper,
          },
        }}
        onClose={() => setAnchor(null)}
        {...headerPanel.position}
      >
        <Box sx={{ p: 2.5, width: 352, maxWidth: 'calc(100vw - 32px)', boxSizing: 'border-box' }}>
          <Stack spacing={1.5}>
            <OfflineControls />
            {preference && (
              <>
                <Box sx={{ height: 4, display: 'grid', alignItems: 'center' }}>
                  {showingProgress ? (
                    <LinearProgress
                      aria-label="Download progress"
                      variant={summary.phase === 'photos' && total ? 'determinate' : 'indeterminate'}
                      value={total ? (count * 100) / total : 0}
                    />
                  ) : (
                    <Divider />
                  )}
                </Box>
                <Typography
                  variant="subtitle1"
                  sx={{ fontWeight: 600 }}
                  role="status"
                  tabIndex={-1}
                  ref={status}
                >
                  {online ? '' : 'Offline · '}
                  {labels[summary.phase]}
                </Typography>
                <Typography variant="body2">
                  {meta ? 'Catalog and lists saved' : 'Records not ready yet'}
                </Typography>
                {fullCatalog && (
                  <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    Listing photos · {photoSummary(summary)}
                  </Typography>
                )}
                {phase === 'incomplete' && (
                  <Typography role="alert">
                    {total - count} {total - count === 1 ? 'photo failed' : 'photos failed'} to download.
                    Retry to save the remaining photos.
                  </Typography>
                )}
                {meta && (
                  <Typography variant="caption">
                    Records synced {new Date(meta.time).toLocaleString()}
                  </Typography>
                )}
                {!online && <Typography variant="body2">Reconnect to refresh or make changes.</Typography>}
                {phase === 'storage' && (
                  <Typography role="alert">
                    Free up space and retry. Completed downloads are saved.
                  </Typography>
                )}
                <Button
                  variant="contained"
                  disabled={!online || showingProgress}
                  aria-disabled={!canSync}
                  onClick={() => {
                    if (!canSync) return;
                    status.current?.focus();
                    sync();
                  }}
                >
                  {failed ? 'Retry' : 'Sync now'}
                </Button>
              </>
            )}
          </Stack>
        </Box>
      </Popover>
    </>
  );
}
