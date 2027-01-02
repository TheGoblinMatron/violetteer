import { useState } from 'react';
import type { Photo } from '../../shared/api.ts';
import { useThumbnail } from '../offline/useThumbnail.ts';

export default function PlantPhoto({ photo, compact = false }: { photo?: Photo | null; compact?: boolean }) {
  const src = useThumbnail(photo);
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const available = src && failedSource !== src;

  return (
    <span
      className={compact ? 'plant-photo plant-photo-compact' : 'plant-photo'}
      aria-hidden={compact || undefined}
    >
      {available ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailedSource(src)} />
      ) : (
        <span className="missing-photo">No photo</span>
      )}
    </span>
  );
}
