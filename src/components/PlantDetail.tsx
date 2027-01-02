import { namesFor } from '../../shared/cultivarNames.ts';
import PlantGallery from './PlantGallery.tsx';
import type { PlantDetail as Detail } from '../../shared/api.ts';
import type { Plants } from './props.ts';
import PersonalPlantPanel, { type PersonalPlantProps } from './PersonalPlantPanel.tsx';
import CultivarNames from './CultivarNames.tsx';
/**
 * PlantDetail.tsx - Ravelry-inspired plant detail page
 *
 * 3-column layout:
 * - Left: Photo gallery
 * - Center: Plant name, hybridizer, specifications table
 * - Right: Personal plant controls and community stats
 *
 * Responsive: stacks to single column on mobile
 */
import { useState, useEffect, useRef } from 'react';
import { ConfirmDialog, Button, IconButton, Chip } from '../design-system/index.ts';
import { ArrowLeft, Heart, Library, Pencil, Trash2 } from '../design-system/icons.ts';
import { useParams, useNavigate, useLocation } from 'react-router';
import { useAuth } from '../context/useAuth.ts';
import { blossomChip } from '../theme.ts';
export default function PlantDetail({
  onDeletePlant,
  ...personal
}: PersonalPlantProps & { onDeletePlant: Plants['deletePlant'] }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const deleteButton = useRef<HTMLButtonElement>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [plantDetails, setPlantDetails] = useState<Detail | null>(null);
  const { isAdmin, fullCatalog, catalogFetch, readOnly, usingSnapshot } = useAuth();
  const [failure, setFailure] = useState<{ id: string; status: number } | null>(null);

  // Only use the current detail response. An old autocomplete result must
  // never substitute for an unavailable or newly restricted cultivar.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      let displayed = false;
      const url = `/api/plants/${encodeURIComponent(id)}`;
      try {
        const response = await catalogFetch(url, { signal });
        if (!response.ok) {
          if (!signal.aborted) setFailure({ id, status: response.status });
          return;
        }
        const data = await response.json();
        if (signal.aborted) return;
        setFailure(null);
        setPlantDetails(data);
        displayed = true;
        // The snapshot has only the listing photo. Load galleries on demand
        // without blocking the saved detail or storing full-size images.
        if (readOnly || (fullCatalog && !usingSnapshot)) return;
        const extra = await catalogFetch(fullCatalog ? url : url + '/photos', { signal }, true);
        if (extra.ok) {
          const result = await extra.json();
          if (!signal.aborted) setPlantDetails(fullCatalog ? result : { ...data, photos: result });
        } else if (extra.status === 404 && !signal.aborted) {
          setFailure({ id, status: 404 });
        }
      } catch {
        if (!displayed && !signal.aborted) setFailure({ id, status: 500 });
      }
    }
    load();
    return () => controller.abort();
  }, [catalogFetch, fullCatalog, id, readOnly, usingSnapshot]);

  const plant = plantDetails?.id === Number(id) ? plantDetails : null;

  // Check if plant has additional info (excluding alias/engTrans which are shown elsewhere)
  const hasAdditionalInfo = plant?.lineage || plant?.altReg || plant?.vintage;

  if (failure?.id === id) {
    return (
      <div className="py-32">
        <h1 className="section-title muted">
          {failure.status === 404 ? 'Cultivar not found' : 'Could not load this cultivar.'}
        </h1>
        <Button onClick={() => navigate('/')} icon={<ArrowLeft />} className="neutral-action mt-16">
          Back to Catalog
        </Button>
      </div>
    );
  }

  if (!plant) return <div role="status">Loading cultivar…</div>;

  return (
    <>
      {isAdmin && !readOnly && deleteId === plant.id && (
        <ConfirmDialog
          title="Delete catalog plant?"
          confirmLabel="Delete"
          destructive
          errorMessage="Could not delete the catalog plant. Please try again."
          onClose={() => setDeleteId(null)}
          onConfirm={async () => {
            const deleted = await onDeletePlant(plant.id);
            if (deleted && deleteButton.current) navigate('/');
            return deleted;
          }}
        >
          Delete <strong>{namesFor(plant).listing}</strong> from the catalog for everyone? This cannot be
          undone.
        </ConfirmDialog>
      )}
      <div>
        {/* Header with back button and actions */}
        <div className="row spread center-items mb-16">
          <Button className="neutral-action" onClick={() => navigate('/')} size="small" icon={<ArrowLeft />}>
            Back to Catalog
          </Button>
          <div className="row gap-4">
            {isAdmin && (
              <IconButton
                size="small"
                disabled={readOnly}
                onClick={() => navigate(`/plant/${plant.id}/edit`, { state: { from: location.pathname } })}
                title="Edit"
              >
                <Pencil size={18} />
              </IconButton>
            )}
            {isAdmin && (
              <IconButton
                size="small"
                color="error"
                disabled={readOnly}
                ref={deleteButton}
                onClick={() => setDeleteId(plant.id)}
                title="Delete plant"
              >
                <Trash2 size={18} />
              </IconButton>
            )}
          </div>
        </div>

        <div className="cultivar-detail">
          <CultivarNames plant={plant} />
          <PlantGallery key={plant.id} plant={plant} onChange={setPlantDetails} />
          <div className="cultivar-facts">
            <div className="panel mb-24" style={{ padding: 20 }}>
              {fullCatalog && <p className="label">Catalog description</p>}
              {plant.description && (
                <p className="body-copy mt-16" style={{ lineHeight: 1.6, wordWrap: 'break-word' }}>
                  {plant.description}
                </p>
              )}
              {!fullCatalog && (
                <p className="detail muted mt-8">
                  Full descriptions and official photos require active catalog access.
                </p>
              )}
            </div>

            {/* Additional Information (lineage, altReg, vintage only) */}
            {hasAdditionalInfo && (
              <div className="panel">
                <h2 className="panel-title gutter">Additional Information</h2>
                {plant.lineage && (
                  <p className="detail mb-4">
                    <strong>Lineage:</strong> {plant.lineage}
                  </p>
                )}
                {plant.altReg && (
                  <p className="detail mb-4">
                    <strong>Alt. Registration:</strong> {plant.altReg}
                  </p>
                )}
                {plant.vintage && (
                  <p className="detail">
                    <strong>Vintage:</strong> {plant.vintage}
                  </p>
                )}
              </div>
            )}

            {/* Tags Section - grouped by category */}
            {plant.plantTags &&
              plant.plantTags.length > 0 &&
              (() => {
                // Group tags by category
                const tagsByCategory = plant.plantTags.reduce<
                  Record<string, NonNullable<Detail['plantTags']>>
                >((acc, plantTag) => {
                  const category = plantTag.tag.category;
                  if (!acc[category]) acc[category] = [];
                  acc[category].push(plantTag);
                  return acc;
                }, {});

                // Human-readable category labels
                const categoryLabels: Record<string, string> = {
                  color: 'Blossom Color',
                  leaf_color: 'Leaf Color',
                  bloom_type: 'Bloom Type',
                  foliage: 'Foliage',
                  habit: 'Growth Habit',
                  size: 'Size',
                };

                return (
                  <div className="panel mt-24">
                    <h2 className="panel-title gutter">Tags</h2>
                    {Object.entries(tagsByCategory).map(([category, plantTags]) => (
                      <div key={category} className="mb-12">
                        <span className="caption muted mb-4" style={{ display: 'block' }}>
                          {categoryLabels[category] || category}
                        </span>
                        <div className="row wrap gap-6">
                          {plantTags.map((plantTag) => {
                            const tag = plantTag.tag;
                            return (
                              <Chip
                                key={plantTag.id}
                                label={tag.displayName}
                                size="small"
                                style={{ ...blossomChip(tag.color), fontWeight: 500 }}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
          </div>

          <div className="cultivar-community">
            <PersonalPlantPanel key={plant.id} plant={plant} {...personal} />
            {fullCatalog && (
              <div className="panel mb-24">
                <h2 className="panel-title gutter">Community</h2>

                <div className="row center-items gap-8">
                  <Library size={20} style={{ color: 'var(--success)' }} />
                  <p className="panel-title" style={{ lineHeight: 1 }}>
                    {plant.collectionCount || 0}
                  </p>
                  <p className="detail muted">{plant.collectionCount === 1 ? 'Collection' : 'Collections'}</p>
                </div>

                <div className="row center-items gap-8 mt-12">
                  <Heart fill="currentColor" size={20} style={{ color: 'var(--error)' }} />
                  <p className="panel-title" style={{ lineHeight: 1 }}>
                    {plant.wishlistCount ?? '—'}
                  </p>
                  <p className="detail muted">Wishlisted</p>
                </div>

                {plant.extinctionStatus === 'likely_extinct' && (
                  <Chip label="Likely Extinct" color="warning" size="small" className="mt-12" />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
