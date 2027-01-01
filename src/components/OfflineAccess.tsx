import { useRef, useState } from 'react';
import {
  Box,
  Button,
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
import { Link } from 'react-router-dom';
import { useAuth } from '../context/useAuth.ts';
import { configure, sync } from '../offline/sync.ts';

export function OfflineSettings() {
  const { user, offline, fullCatalog } = useAuth();
  if (!user) return null;
  const enabled = Boolean(offline.preference);
  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography variant="h6">Offline access</Typography>
        <Switch
          checked={enabled}
          slotProps={{ input: { 'aria-label': 'Offline access' } }}
          onChange={(e) => configure(user.id, e.target.checked ? 'data' : null)}
        />
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Save the catalog and your lists on this device. Turning this off removes downloads.
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Use a trusted device. Signing out clears your lists and notes but keeps catalog downloads.
      </Typography>
      {!enabled && ['error', 'storage'].includes(offline.phase) && (
        <Typography role="alert">
          Check browser storage permissions and available space, then try again.
        </Typography>
      )}
      {enabled && (
        <RadioGroup
          aria-label="Download options"
          value={offline.preference?.photos && fullCatalog ? 'photos' : 'data'}
          onChange={(e) => configure(user.id, e.target.value === 'photos' ? 'photos' : 'data')}
        >
          <FormControlLabel value="data" control={<Radio />} label="Data only" />
          {fullCatalog && (
            <FormControlLabel value="photos" control={<Radio />} label="Data and listing photos" />
          )}
        </RadioGroup>
      )}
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

export function SyncIndicator() {
  const { offline, fullCatalog } = useAuth();
  const { phase, online, count, total, preference, meta } = offline;
  const status = useRef<HTMLElement>(null);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const busy = phase === 'records' || phase === 'photos';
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
          onClick={(e) => setAnchor(e.currentTarget)}
          color={failed ? 'warning' : preference ? 'primary' : 'default'}
        >
          <Icon />
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Box sx={{ p: 2.5, width: 310, maxWidth: '85vw' }}>
          <Stack spacing={1.5}>
            <Typography variant="h6" role="status" tabIndex={-1} ref={status}>
              {title}
            </Typography>
            {preference && (
              <>
                <Typography variant="body2">
                  {meta ? 'Catalog and lists saved' : 'Records not ready yet'}
                </Typography>
                {busy && (
                  <LinearProgress
                    aria-label="Download progress"
                    variant={phase === 'photos' && total ? 'determinate' : 'indeterminate'}
                    value={total ? (count * 100) / total : 0}
                  />
                )}
                {preference.photos && fullCatalog && total > 0 && (
                  <Typography variant="body2">
                    Listing photos · {count} of {total}
                  </Typography>
                )}
                {preference.photos && fullCatalog && offline.missing > 0 && (
                  <Typography variant="body2">
                    Catalog photos without offline thumbnails · {offline.missing}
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
                  disabled={!online || busy}
                  onClick={() => {
                    status.current?.focus();
                    sync();
                  }}
                >
                  {failed ? 'Retry' : 'Sync now'}
                </Button>
              </>
            )}
            <Button component={Link} to="/settings" onClick={() => setAnchor(null)}>
              Offline settings
            </Button>
          </Stack>
        </Box>
      </Popover>
    </>
  );
}
