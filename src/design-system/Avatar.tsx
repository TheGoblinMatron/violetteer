import { useState } from 'react';
import { CircularProgress } from './actions.tsx';

type AvatarProps = {
  name?: string | null;
  src?: string | null;
  size: 'small' | 'medium' | 'large';
  loading?: boolean;
  className?: string;
};

export function Avatar({ name, src, size, loading, className = '' }: AvatarProps) {
  const [failed, setFailed] = useState<string>();
  const initials = name
    ?.trim()
    .split(/\s+/)
    .slice(0, size === 'small' ? 1 : 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase();
  return (
    <span className={'avatar ' + className} data-size={size}>
      {loading ? (
        <CircularProgress size={32} />
      ) : src && src !== failed ? (
        <img src={src} alt="" onError={() => setFailed(src)} />
      ) : (
        initials || '?'
      )}
    </span>
  );
}
