import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Divider,
  FormControlLabel,
  IconButton,
  LinearProgress,
  Popover,
  Radio,
  RadioGroup,
  Switch,
  Tooltip,
} from '../design-system/index.ts';
import { Cloud, CloudCheck, CloudOff, RefreshCw, TriangleAlert } from '../design-system/icons.ts';
import { useAuth } from '../context/useAuth.ts';
import { configure, getStatus, selectDownloadMode, sync } from '../offline/sync.ts';

function OfflineControls() {
  const { user, offline, fullCatalog } = useAuth();
  if (!user) return null;
  const enabled = Boolean(offline.preference);
  return (
    <div className="stack gap-6">
      <div className="row center-items spread">
        <h2 className="panel-title">Offline access</h2>
        <Switch
          checked={enabled}
          onChange={(e) => configure(user.id, e.target.checked ? 'data' : null)}
          aria-label="Offline access"
        />
      </div>
      <p className="detail muted">
        {enabled
          ? 'Turning off offline access removes downloads from this device.'
          : 'Save the catalog and your lists on this device for use without a connection.'}
      </p>
      {!enabled && (
        <span className="caption muted">
          Use a trusted device. Signing out clears your lists and notes but keeps catalog downloads.
        </span>
      )}
      {!enabled && ['error', 'storage'].includes(offline.phase) && (
        <p role="alert" className="body-copy">
          Check browser storage permissions and available space, then try again.
        </p>
      )}
      {enabled && fullCatalog && (
        <RadioGroup
          aria-label="Download options"
          value={offline.pendingMode ?? (offline.preference?.photos ? 'photos' : 'data')}
          onChange={(e) => selectDownloadMode(user.id, e.target.value === 'photos' ? 'photos' : 'data')}
        >
          <Radio value="data" label="Data only" />
          <Radio value="photos" label="Data and listing photos" />
        </RadioGroup>
      )}
    </div>
  );
}

export function OfflineSettings() {
  return (
    <div className="panel mb-24">
      <OfflineControls />
    </div>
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
  const status = useRef<HTMLParagraphElement>(null);
  const busy = phase === 'records' || phase === 'photos';
  const canSync = online && !busy && !offline.pendingMode;
  const failed = ['storage', 'error', 'incomplete'].includes(phase);
  const Icon = failed
    ? TriangleAlert
    : !online
      ? CloudOff
      : busy
        ? RefreshCw
        : phase === 'ready'
          ? CloudCheck
          : Cloud;
  const title = (online ? '' : 'Offline · ') + labels[phase];
  return (
    <>
      <Popover
        label="Offline settings"
        trigger={
          <IconButton
            aria-label={title}
            title={title}
            color={failed ? 'warning' : preference ? 'primary' : 'default'}
          >
            <Icon />
          </IconButton>
        }
      >
        <div style={{ padding: 20, width: 352, maxWidth: 'calc(100vw - 32px)', boxSizing: 'border-box' }}>
          <div className="stack gap-12">
            <OfflineControls />
            {preference && (
              <>
                <div className="center-items" style={{ height: 4, display: 'grid' }}>
                  {showingProgress ? (
                    <LinearProgress
                      aria-label="Download progress"
                      variant={summary.phase === 'photos' && total ? 'determinate' : 'indeterminate'}
                      value={total ? (count * 100) / total : 0}
                    />
                  ) : (
                    <Divider />
                  )}
                </div>
                <p role="status" tabIndex={-1} ref={status} className="lead" style={{ fontWeight: 600 }}>
                  {online ? '' : 'Offline · '}
                  {labels[summary.phase]}
                </p>
                <p className="detail">{meta ? 'Catalog and lists saved' : 'Records not ready yet'}</p>
                {fullCatalog && (
                  <p className="detail" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    Listing photos · {photoSummary(summary)}
                  </p>
                )}
                {phase === 'incomplete' && (
                  <p role="alert" className="body-copy">
                    {total - count} {total - count === 1 ? 'photo failed' : 'photos failed'} to download.
                    Retry to save the remaining photos.
                  </p>
                )}
                {meta && (
                  <span className="caption">Records synced {new Date(meta.time).toLocaleString()}</span>
                )}
                {!online && <p className="detail">Reconnect to refresh or make changes.</p>}
                {phase === 'storage' && (
                  <p role="alert" className="body-copy">
                    Free up space and retry. Completed downloads are saved.
                  </p>
                )}
                <Button
                  variant="primary"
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
          </div>
        </div>
      </Popover>
    </>
  );
}
