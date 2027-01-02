import { Alert } from '../design-system/index.ts';

export default function RetryNotice({ seconds, children }: { seconds: number; children: string }) {
  return (
    <Alert severity="warning" className="mb-8">
      {children} Try again in{' '}
      <span role="timer" aria-live="off" style={{ fontVariantNumeric: 'tabular-nums' }}>
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </span>
      .
    </Alert>
  );
}
