import { useState, useEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Photo, PlantDetail } from '../../shared/api.ts';
import { useAuth } from '../context/useAuth.ts';
import { Button } from '../design-system/index.ts';
import { Flower2 } from '../design-system/icons.ts';
import { useThumbnail } from '../offline/useThumbnail.ts';
import DeletePhoto from './DeletePhoto.tsx';
import CommunityPhotoUpload from './CommunityPhotoUpload.tsx';
import ArchivePhotoUpload from './admin/ArchivePhotoUpload.tsx';

export default function PlantGallery({
  plant,
  onChange,
}: {
  plant: PlantDetail;
  onChange: Dispatch<SetStateAction<PlantDetail | null>>;
}) {
  const { isAdmin, readOnly } = useAuth();
  const [selectedPhoto, setSelectedPhoto] = useState<number | null>(null);
  const [removed, setRemoved] = useState(new Set<number>());
  const pending = useRef<{ id: number; finish: (ready: boolean) => void } | null>(null);
  useEffect(() => () => pending.current?.finish(false), []);

  // A late snapshot refresh must not bring back a deleted photo. Only the
  // live gallery rows carry permissions; an offline thumbnail has no ID.
  const photos = plant.photos?.filter((photo) => !removed.has(photo.id)) ?? [];
  const primary = plant.primaryPhoto && !removed.has(plant.primaryPhoto.id) ? plant.primaryPhoto : null;
  const cover =
    photos.find((photo) => photo.id === selectedPhoto) ??
    photos.find((photo) => photo.id === primary?.id) ??
    primary ??
    photos[0];
  const thumbnail = useThumbnail(cover);
  const coverUrl = cover?.imageUrl || thumbnail;

  function addPhoto(photo: Photo) {
    setSelectedPhoto(photo.id);
    onChange((current) =>
      current?.id === plant.id
        ? { ...current, photos: [...(current.photos ?? []).filter((row) => row.id !== photo.id), photo] }
        : current,
    );
  }

  function photoDeleted(id: number) {
    setRemoved((previous) => new Set(previous).add(id));
  }

  // Wait for the rendered image itself. Preloading private, no-store media
  // separately would still leave a second request after the dialog closes.
  function showArchivePhoto(photo: Photo) {
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => finishPreview(photo.id, false), 10000);
      pending.current = {
        id: photo.id,
        finish(ready) {
          clearTimeout(timer);
          pending.current = null;
          resolve(ready);
        },
      };
      addPhoto(photo);
    });
  }

  function finishPreview(id: number, ready: boolean) {
    const waiting = pending.current;
    if (!waiting || waiting.id !== id) return;
    if (!ready)
      onChange((current) =>
        current?.id === plant.id
          ? {
              ...current,
              photos: current.photos?.filter((row) => row.id !== id),
              primaryPhoto: current.primaryPhoto?.id === id ? null : current.primaryPhoto,
            }
          : current,
      );
    waiting.finish(ready);
  }

  return (
    <div className="cultivar-photo">
      {/* Primary photo (or fallback) */}
      {cover && coverUrl ? (
        <div>
          <img
            src={coverUrl}
            key={coverUrl}
            onLoad={() => finishPreview(cover.id, true)}
            onError={() => finishPreview(cover.id, false)}
            alt={plant.name}
            style={{
              width: '100%',
              aspectRatio: '4 / 3',
              backgroundColor: 'var(--inset)',
              objectFit: 'contain',
              borderRadius: 'var(--radius)',
            }}
          />
          <div className="row center-items spread gap-8 wrap">
            {cover.source === 'USER' ? (
              <span className="caption">Community photo</span>
            ) : (
              <span className="caption muted mt-4" style={{ display: 'block' }}>
                {cover.source === 'ARCHIVE' ? 'Archive photo' : 'AVSA photo'}
                {cover.photographerName && ` by ${cover.photographerName}`}
              </span>
            )}
            {cover.canDelete && (
              <DeletePhoto key={cover.id} id={cover.id} preview={coverUrl} onDeleted={photoDeleted} />
            )}
          </div>
        </div>
      ) : readOnly ? (
        <div
          className="row center-items"
          style={{
            width: '100%',
            aspectRatio: '4 / 3',
            justifyContent: 'center',
            backgroundColor: 'var(--placeholder)',
            borderRadius: 'var(--radius)',
          }}
        >
          <Flower2 size={80} style={{ color: 'var(--placeholder-icon)' }} />
        </div>
      ) : null}

      {photos.length > 1 && (
        <div className="row gap-8 mt-8 p-4" style={{ overflowX: 'auto' }}>
          {photos.map((photo, index) => (
            <Button
              type="button"
              key={photo.id}
              aria-label={`View photo ${index + 1}`}
              aria-pressed={photo.id === cover?.id}
              onClick={() => setSelectedPhoto(photo.id)}
              style={{
                minWidth: 60,
                padding: 0,
                border: '2px solid',
                borderColor: photo.id === cover?.id ? 'var(--plum)' : 'transparent',
              }}
            >
              <img
                src={photo.thumbnailUrl || photo.imageUrl}
                alt=""
                style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 4 }}
              />
            </Button>
          ))}
        </div>
      )}
      {!readOnly && (
        <div style={{ marginTop: coverUrl ? 16 : 0 }}>
          {isAdmin ? (
            <ArchivePhotoUpload
              plantId={plant.id}
              compact={!!coverUrl}
              removed={removed}
              onDeleted={photoDeleted}
              onUploaded={showArchivePhoto}
            />
          ) : (
            <CommunityPhotoUpload plantId={plant.id} compact={!!coverUrl} />
          )}
        </div>
      )}
    </div>
  );
}
